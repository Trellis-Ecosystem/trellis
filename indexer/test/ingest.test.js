'use strict';

const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const { EventEmitter } = require('node:events');

const { EventStore } = require('../src/store');
const { Ingest } = require('../src/ingest');

/**
 * Minimal fake JSON-RPC server built on node:http.
 * `handler(method, params)` returns either a result value or throws an
 * object `{ code, message }` to produce a JSON-RPC error response.
 */
function createFakeRpc(handler) {
  const requests = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
    });
    req.on('end', () => {
      let payload;
      try {
        payload = JSON.parse(body);
      } catch (err) {
        res.writeHead(400, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }));
        return;
      }

      const { id, method, params } = payload;
      requests.push({ method, params });

      let response;
      try {
        const result = handler(method, params);
        response = { jsonrpc: '2.0', id, result };
      } catch (err) {
        response = {
          jsonrpc: '2.0',
          id,
          error: { code: err.code ?? -32000, message: err.message ?? String(err) },
        };
      }

      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(response));
    });
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({
        url: `http://127.0.0.1:${port}`,
        requests,
        close: () => new Promise((r) => server.close(r)),
      });
    });
  });
}

function makeEvent(ledger, index = 0) {
  return {
    ledger,
    index,
    txHash: `hash-${ledger}-${index}`,
    contractId: 'CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSC4',
    topic: ['transfer'],
    value: { amount: String(ledger) },
    closedAt: new Date(1700000000000 + ledger * 1000).toISOString(),
  };
}

function waitForEvent(emitter, name, timeoutMs = 2000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      emitter.removeListener(name, onEvent);
      reject(new Error(`Timed out waiting for event "${name}"`));
    }, timeoutMs);
    function onEvent(payload) {
      clearTimeout(timer);
      resolve(payload);
    }
    emitter.once(name, onEvent);
  });
}

async function waitFor(predicate, timeoutMs = 2000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await predicate()) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error('Timed out waiting for condition');
}

test('ingest: multi-page ingestion stores all events and advances the cursor', async () => {
  const pageSize = 2;
  const events = [makeEvent(10), makeEvent(11), makeEvent(12)];

  const rpc = await createFakeRpc((method, params) => {
    if (method === 'getEvents') {
      const startLedger = params.startLedger;
      const limit = params.limit ?? pageSize;
      const matching = events.filter((e) => e.ledger >= startLedger);
      return {
        events: matching.slice(0, limit),
        latestLedger: 12,
      };
    }
    if (method === 'getHealth') {
      return { oldestLedger: 1, latestLedger: 12 };
    }
    throw { code: -32601, message: `Unknown method ${method}` };
  });

  const store = new EventStore(':memory:');
  const ingest = new Ingest({
    rpcUrl: rpc.url,
    store,
    pageSize,
    pollIntervalMs: 50,
  });

  try {
    await ingest.start();

    await waitFor(() => store.count() === events.length);

    const stored = store.list({ limit: 100 });
    assert.strictEqual(stored.length, 3);
    // Newest first
    assert.deepStrictEqual(
      stored.map((e) => e.ledger),
      [12, 11, 10],
    );

    // Cursor advanced past the last ingested ledger.
    assert.strictEqual(ingest.cursor, 12);

    // Two getEvents calls: one full page (2 events) then a short page (1 event).
    const getEventsCalls = rpc.requests.filter((r) => r.method === 'getEvents');
    assert.ok(getEventsCalls.length >= 2, 'expected at least two getEvents calls');
    assert.strictEqual(getEventsCalls[0].params.startLedger, 1);
    assert.strictEqual(getEventsCalls[1].params.startLedger, 12);
  } finally {
    await ingest.stop();
    store.close();
    await rpc.close();
  }
});

test('ingest: RPC errors set lastError and do not crash', async () => {
  const rpc = await createFakeRpc((method) => {
    if (method === 'getEvents') {
      throw { code: -32000, message: 'boom' };
    }
    if (method === 'getHealth') {
      return { oldestLedger: 1, latestLedger: 5 };
    }
    throw { code: -32601, message: `Unknown method ${method}` };
  });

  const store = new EventStore(':memory:');
  const ingest = new Ingest({
    rpcUrl: rpc.url,
    store,
    pageSize: 10,
    pollIntervalMs: 50,
  });

  try {
    await ingest.start();

    await waitFor(() => ingest.lastError !== null);

    assert.ok(ingest.lastError, 'expected lastError to be set');
    assert.match(String(ingest.lastError.message ?? ingest.lastError), /boom/);
    assert.strictEqual(store.count(), 0);
  } finally {
    await ingest.stop();
    store.close();
    await rpc.close();
  }
});

test('ingest: cursor outside retention window emits gap and resumes from oldestLedger', async () => {
  const oldestLedger = 100;
  const events = [makeEvent(100), makeEvent(101)];

  const rpc = await createFakeRpc((method, params) => {
    if (method === 'getEvents') {
      if (params.startLedger < oldestLedger) {
        throw { code: -32600, message: 'startLedger is outside the retention window' };
      }
      const matching = events.filter((e) => e.ledger >= params.startLedger);
      return {
        events: matching.slice(0, params.limit ?? 10),
        latestLedger: 101,
      };
    }
    if (method === 'getHealth') {
      return { oldestLedger, latestLedger: 101 };
    }
    throw { code: -32601, message: `Unknown method ${method}` };
  });

  const store = new EventStore(':memory:');
  const ingest = new Ingest({
    rpcUrl: rpc.url,
    store,
    pageSize: 10,
    pollIntervalMs: 50,
    initialCursor: 1,
  });

  const gapPromise = waitForEvent(ingest, 'gap');

  try {
    await ingest.start();

    const gap = await gapPromise;
    assert.strictEqual(gap.from, 1);
    assert.strictEqual(gap.to, oldestLedger);

    await waitFor(() => store.count() === events.length);

    const stored = store.list({ limit: 100 });
    assert.deepStrictEqual(
      stored.map((e) => e.ledger),
      [101, 100],
    );

    // Ingestion resumed from oldestLedger.
    const getEventsCalls = rpc.requests.filter((r) => r.method === 'getEvents');
    assert.ok(
      getEventsCalls.some((r) => r.params.startLedger === oldestLedger),
      'expected a getEvents call starting at oldestLedger',
    );
  } finally {
    await ingest.stop();
    store.close();
    await rpc.close();
  }
});