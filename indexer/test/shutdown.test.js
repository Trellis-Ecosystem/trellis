import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import { spawn } from 'node:child_process'
import { Ingester } from '../src/ingest.js'
import { EventStore } from '../src/store.js'
import { createIndexerServer } from '../src/server.js'
import { createShutdown } from '../src/shutdown.js'

async function listen(server) {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return `http://127.0.0.1:${server.address().port}`
}

function setup(t, rpcUrl = 'http://unused.invalid') {
  const store = new EventStore(':memory:')
  t.after(() => { if (store.db.isOpen) store.db.close() })
  const errors = []
  const ingester = new Ingester({ store, rpcUrl, contractId: 'test-contract', pollIntervalMs: 10, log: { error: (...args) => errors.push(args), warn() {} } })
  t.after(() => { void ingester.stop() })
  return { store, ingester, errors }
}

test('stop aborts an in-flight HTTP RPC and drains before SQLite closes', { timeout: 5000 }, async t => {
  let requestSeen
  const requested = new Promise(resolve => { requestSeen = resolve })
  let requestClosed
  const disconnected = new Promise(resolve => { requestClosed = resolve })
  const rpc = http.createServer((req, res) => {
    req.resume()
    req.once('end', requestSeen)
    res.once('close', requestClosed)
  })
  const rpcUrl = await listen(rpc)
  t.after(() => { rpc.closeAllConnections(); rpc.close() })
  const { store, ingester, errors } = setup(t, rpcUrl)
  ingester.start()
  await requested
  await ingester.stop()
  await disconnected
  store.db.close()
  await ingester.pollOnce()
  ingester.start()
  await delay(25)
  assert.equal(ingester.timer, null)
  assert.deepEqual(errors, [])
  assert.equal(ingester.lastError, null)
})

for (const stage of ['initial health', 'events', 'retention health']) {
  test(`late ${stage} response cannot write or start another RPC after stop`, async t => {
    const { store, ingester, errors } = setup(t)
    if (stage !== 'initial health') store.setMeta('cursor', 'old-cursor')
    let release
    let reached
    const waiting = new Promise(resolve => { reached = resolve })
    const body = new Promise(resolve => { release = resolve })
    let requests = 0
    let signal
    t.mock.method(globalThis, 'fetch', async (_url, options) => {
      requests++
      signal = options.signal
      if (stage === 'retention health' && requests === 1) {
        return { ok: true, json: async () => ({ error: { code: -32600, message: 'expired cursor' } }) }
      }
      reached()
      return { ok: true, json: () => body }
    })
    const writes = []
    t.mock.method(store, 'insertMany', () => { writes.push('events'); return [] })
    t.mock.method(store, 'setMeta', () => { writes.push('metadata') })
    const poll = ingester.pollOnce()
    await waiting
    let stopped = false
    const stop = ingester.stop().then(() => { stopped = true })
    assert.equal(signal.aborted, true)
    await Promise.resolve()
    assert.equal(stopped, false, 'stop must drain even a transport ignoring cancellation')
    release({ result: { oldestLedger: 1, events: [{ id: 'late', ledger: 2 }], cursor: 'late' } })
    await Promise.all([poll, stop])
    assert.deepEqual(writes, [])
    assert.deepEqual(errors, [])
    assert.equal(requests, stage === 'retention health' ? 2 : 1)
  })
}

test('stop during an event callback prevents cursor writes and pagination', async t => {
  const { store, ingester, errors } = setup(t)
  store.setMeta('start_ledger', '1')
  let requests = 0
  t.mock.method(globalThis, 'fetch', async () => {
    requests++
    return { ok: true, json: async () => ({ result: { events: Array.from({ length: 100 }, (_, id) => ({ id: String(id), ledger: 2 })), cursor: 'next' } }) }
  })
  ingester.once('events', () => { void ingester.stop() })
  await ingester.pollOnce()
  assert.equal(store.db.prepare('SELECT count(*) AS count FROM events').get().count, 100)
  assert.equal(store.getMeta('cursor'), null)
  assert.equal(requests, 1)
  assert.deepEqual(errors, [])
})

test('shutdown is idempotent, disconnects SSE and waits for poll completion before closing SQLite', { timeout: 5000 }, async t => {
  const { store, ingester } = setup(t)
  let finish
  let reached
  const waiting = new Promise(resolve => { reached = resolve })
  t.mock.method(globalThis, 'fetch', async () => {
    reached()
    return { ok: true, json: () => new Promise(resolve => { finish = resolve }) }
  })
  ingester.start()
  await waiting
  const server = createIndexerServer({ store, ingester })
  const url = await listen(server)
  t.after(() => { server.closeAllConnections(); server.close() })
  const response = await new Promise(resolve => http.get(`${url}/stream/stats`, resolve))
  response.resume()
  response.on('error', error => { assert.equal(error.code, 'ECONNRESET') })
  const streamClosed = new Promise(resolve => response.once('close', resolve))
  const close = t.mock.method(store.db, 'close')
  const shutdown = createShutdown({ store, ingester, server })
  const first = shutdown()
  assert.equal(shutdown(), first)
  await streamClosed
  assert.equal(close.mock.callCount(), 0)
  finish({ result: { oldestLedger: 1 } })
  await first
  assert.equal(close.mock.callCount(), 1)
  assert.equal(store.db.isOpen, false)
  assert.equal(server.listening, false)
})

test('SIGTERM shuts down the real entrypoint while an RPC is pending', { timeout: 10000 }, async t => {
  let reached
  const waiting = new Promise(resolve => { reached = resolve })
  const rpc = http.createServer(req => { req.resume(); req.once('end', reached) })
  const rpcUrl = await listen(rpc)
  t.after(() => { rpc.closeAllConnections(); rpc.close() })
  const reservation = http.createServer()
  await listen(reservation)
  const port = reservation.address().port
  await new Promise(resolve => reservation.close(resolve))
  // Windows cannot deliver POSIX signals to children. Exercise the same handler
  // there via IPC; Linux CI sends the actual SIGTERM.
  const entry = new URL('../src/index.js', import.meta.url).href
  const child = spawn(process.execPath, ['--input-type=module', '-e', `await import(${JSON.stringify(entry)}); process.on('message', () => { process.disconnect(); process.emit('SIGTERM'); });`], {
    env: { ...process.env, RPC_URL: rpcUrl, CONTRACT_ID: 'test-contract', DB_PATH: ':memory:', PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  })
  t.after(() => { if (child.exitCode === null) child.kill() })
  let output = ''
  child.stderr.on('data', data => { output += data })
  const exit = once(child, 'exit')
  await waiting
  if (process.platform === 'win32') child.send('terminate')
  else { child.disconnect(); child.kill('SIGTERM') }
  const [code, signal] = await exit
  assert.equal(code, 0, output)
  assert.equal(signal, null, output)
  assert.doesNotMatch(output, /poll failed|shutdown failed|database.*closed/i)
})

test('shutdown before listening still closes SQLite and prevents later polling', async t => {
  const { store, ingester } = setup(t)
  const server = createIndexerServer({ store, ingester })
  const shutdown = createShutdown({ store, ingester, server })
  await shutdown()
  await shutdown()
  ingester.start()
  await ingester.pollOnce()
  assert.equal(store.db.isOpen, false)
  assert.equal(ingester.timer, null)
})

test('duplicate starts share a poll and successful ingestion still persists events and cursor', async t => {
  const { store, ingester } = setup(t)
  store.setMeta('start_ledger', '1')
  let requests = 0
  t.mock.method(globalThis, 'fetch', async () => {
    requests++
    return { ok: true, json: async () => ({ result: { events: [{ id: 'one', ledger: 2 }], cursor: 'next' } }) }
  })
  ingester.start()
  ingester.start()
  await ingester.pollOnce()
  await ingester.stop()
  assert.equal(requests, 1)
  assert.equal(store.getMeta('cursor'), 'next')
  assert.equal(store.db.prepare('SELECT count(*) AS count FROM events').get().count, 1)
})
