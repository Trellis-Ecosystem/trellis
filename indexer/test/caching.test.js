import test from 'node:test';
import assert from 'node:assert/strict';

import { createIndexerServer } from '../src/server.js';
import { EventStore } from '../src/store.js';

const AGREEMENT = 'a'.repeat(64);
const OTHER = 'b'.repeat(64);

function event(id, ledger, overrides = {}) {
  return {
    id,
    ledger,
    contractId: 'CTEST',
    eventType: 'trls_crte',
    agreementId: AGREEMENT,
    topic: [],
    valueXdr: 'AAAA',
    ...overrides,
  };
}

async function start(t) {
  const store = new EventStore(':memory:');
  store.insertMany([event('e1', 10), event('e2', 11), event('e3', 12, { agreementId: OTHER })]);
  const server = createIndexerServer({ store });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => {
    server.closeAllConnections();
    return new Promise((resolve) => server.close(resolve));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const get = (path, etag) =>
    fetch(`${base}${path}`, { headers: etag ? { 'if-none-match': etag } : {} });
  return { store, base, get };
}

const EVENTS = `/events?agreementId=${AGREEMENT}`;

test('/events returns one agreement, newest first, with paging', async (t) => {
  const { get } = await start(t);
  const ids = async (path) => (await (await get(path)).json()).events.map((e) => e.id);

  assert.deepEqual(await ids(EVENTS), ['e2', 'e1']);
  assert.deepEqual(await ids(`${EVENTS}&limit=1`), ['e2']);
  assert.deepEqual(await ids(`${EVENTS}&limit=-1`), ['e2', 'e1']);
  assert.deepEqual(await ids(`${EVENTS}&beforeLedger=11`), ['e1']);
});

test('/stats returns the stored counts', async (t) => {
  const { get } = await start(t);
  assert.deepEqual(await (await get('/stats')).json(), {
    agreements: 3,
    milestonesLocked: 0,
    latestIndexedLedger: 12,
  });
});

for (const path of [EVENTS, '/stats']) {
  const name = path.split('?')[0];

  test(`${name} answers a repeated request with an empty 304`, async (t) => {
    const { get } = await start(t);
    const first = await get(path);
    const etag = first.headers.get('etag');
    assert.equal(first.status, 200);
    assert.match(etag, /^W\/"12-3/);
    assert.equal(first.headers.get('cache-control'), 'public, max-age=5');

    const second = await get(path, etag);
    assert.equal(second.status, 304);
    assert.equal(await second.text(), '');
    assert.equal(second.headers.get('etag'), etag);
    assert.equal(second.headers.get('cache-control'), 'public, max-age=5');
  });

  test(`${name} sends fresh data once a new ledger is indexed`, async (t) => {
    const { store, get } = await start(t);
    const etag = (await get(path)).headers.get('etag');
    store.insertMany([event('e4', 13)]);

    const res = await get(path, etag);
    assert.equal(res.status, 200);
    assert.notEqual(res.headers.get('etag'), etag);
  });

  test(`${name} sends fresh data when more events arrive for the same ledger`, async (t) => {
    const { store, get } = await start(t);
    const etag = (await get(path)).headers.get('etag');
    store.insertMany([event('e4', 12)]);

    assert.equal((await get(path, etag)).status, 200);
  });

  test(`${name} keeps its tag when an overlapping page is ingested again`, async (t) => {
    const { store, get } = await start(t);
    const etag = (await get(path)).headers.get('etag');
    store.insertMany([event('e1', 10), event('e2', 11)]);

    assert.equal((await get(path, etag)).status, 304);
  });

  test(`${name} understands lists, strong tags and * in If-None-Match`, async (t) => {
    const { get } = await start(t);
    const etag = (await get(path)).headers.get('etag');

    assert.equal((await get(path, `"other", ${etag}`)).status, 304);
    assert.equal((await get(path, etag.replace('W/', ''))).status, 304);
    assert.equal((await get(path, '*')).status, 304);
    assert.equal((await get(path, '"other"')).status, 200);
  });
}

test('a 304 does not run the main query', async (t) => {
  const { store, get } = await start(t);
  const eventsTag = (await get(EVENTS)).headers.get('etag');
  const statsTag = (await get('/stats')).headers.get('etag');
  const fail = () => assert.fail('query should not run');
  store.eventsForAgreement = fail;
  store.stats = fail;

  assert.equal((await get(EVENTS, eventsTag)).status, 304);
  assert.equal((await get('/stats', statsTag)).status, 304);
});

test('each /events query has its own tag', async (t) => {
  const { get } = await start(t);
  const paths = [
    EVENTS,
    `${EVENTS}&limit=1`,
    `${EVENTS}&beforeLedger=11`,
    `/events?agreementId=${OTHER}`,
  ];
  const tags = await Promise.all(paths.map(async (p) => (await get(p)).headers.get('etag')));
  assert.equal(new Set(tags).size, paths.length);
});

test('an empty store is cacheable and refreshes on the first event', async (t) => {
  const store = new EventStore(':memory:');
  const server = createIndexerServer({ store });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const url = `http://127.0.0.1:${server.address().port}/stats`;
  const etag = (await fetch(url)).headers.get('etag');

  assert.equal((await fetch(url, { headers: { 'if-none-match': etag } })).status, 304);
  store.insertMany([event('e1', 10)]);
  assert.equal((await fetch(url, { headers: { 'if-none-match': etag } })).status, 200);
});

test('errors are not cacheable', async (t) => {
  const { get } = await start(t);
  const res = await get('/events?agreementId=nope');
  assert.equal(res.status, 400);
  assert.equal(res.headers.get('cache-control'), null);
  assert.equal(res.headers.get('etag'), null);
});

test('browsers may send If-None-Match and read ETag across origins', async (t) => {
  const { base, get } = await start(t);
  const preflight = await fetch(`${base}/stats`, { method: 'OPTIONS' });
  assert.match(preflight.headers.get('access-control-allow-headers'), /if-none-match/);
  assert.match((await get('/stats')).headers.get('access-control-expose-headers'), /etag/);
});
