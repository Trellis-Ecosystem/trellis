'use strict';

const { test, describe, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');

const { EventStore } = require('../store');

function makeEvent(overrides = {}) {
  return {
    id: '1-1',
    contractId: 'CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD2KM',
    ledger: 1,
    txHash: 'a'.repeat(64),
    topic: ['transfer'],
    value: { amount: '100' },
    ...overrides,
  };
}

describe('EventStore', () => {
  let store;

  beforeEach(() => {
    store = new EventStore(':memory:');
  });

  afterEach(() => {
    if (store && typeof store.close === 'function') {
      store.close();
    }
  });

  test('insertMany stores new events and returns them', () => {
    const events = [
      makeEvent({ id: '1-1', ledger: 1 }),
      makeEvent({ id: '2-1', ledger: 2 }),
    ];

    const inserted = store.insertMany(events);

    assert.equal(inserted.length, 2);
    assert.deepEqual(
      inserted.map((e) => e.id).sort(),
      ['1-1', '2-1'],
    );
  });

  test('insertMany ignores duplicate events', () => {
    const event = makeEvent({ id: '1-1', ledger: 1 });

    const first = store.insertMany([event]);
    assert.equal(first.length, 1);

    const second = store.insertMany([event]);
    assert.equal(second.length, 0);

    const all = store.eventsForAgreement(event.contractId);
    assert.equal(all.length, 1);
  });

  test('insertMany ignores duplicates within the same batch', () => {
    const event = makeEvent({ id: '1-1', ledger: 1 });

    const inserted = store.insertMany([event, { ...event }]);
    assert.equal(inserted.length, 1);

    const all = store.eventsForAgreement(event.contractId);
    assert.equal(all.length, 1);
  });

  test('insertMany keeps only the new events when mixed with duplicates', () => {
    const existing = makeEvent({ id: '1-1', ledger: 1 });
    store.insertMany([existing]);

    const fresh = makeEvent({ id: '2-1', ledger: 2 });
    const inserted = store.insertMany([existing, fresh]);

    assert.equal(inserted.length, 1);
    assert.equal(inserted[0].id, '2-1');

    const all = store.eventsForAgreement(existing.contractId);
    assert.equal(all.length, 2);
  });

  test('eventsForAgreement returns results newest first (ledger DESC, id DESC)', () => {
    const contractId = 'CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD2KM';
    store.insertMany([
      makeEvent({ id: '1-1', contractId, ledger: 1 }),
      makeEvent({ id: '3-1', contractId, ledger: 3 }),
      makeEvent({ id: '2-2', contractId, ledger: 2 }),
      makeEvent({ id: '2-1', contractId, ledger: 2 }),
      makeEvent({ id: '3-2', contractId, ledger: 3 }),
    ]);

    const events = store.eventsForAgreement(contractId);

    assert.deepEqual(
      events.map((e) => e.id),
      ['3-2', '3-1', '2-2', '2-1', '1-1'],
    );
  });

  test('eventsForAgreement only returns events for the requested agreement', () => {
    const contractA = 'CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD2KM';
    const contractB = 'CBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';

    store.insertMany([
      makeEvent({ id: '1-1', contractId: contractA, ledger: 1 }),
      makeEvent({ id: '2-1', contractId: contractB, ledger: 2 }),
    ]);

    const events = store.eventsForAgreement(contractA);
    assert.equal(events.length, 1);
    assert.equal(events[0].id, '1-1');
  });

  test('eventsForAgreement supports beforeLedger pagination', () => {
    const contractId = 'CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD2KM';
    store.insertMany([
      makeEvent({ id: '1-1', contractId, ledger: 1 }),
      makeEvent({ id: '2-1', contractId, ledger: 2 }),
      makeEvent({ id: '3-1', contractId, ledger: 3 }),
      makeEvent({ id: '4-1', contractId, ledger: 4 }),
    ]);

    const page = store.eventsForAgreement(contractId, { beforeLedger: 3 });

    assert.deepEqual(
      page.map((e) => e.id),
      ['2-1', '1-1'],
    );
  });

  test('eventsForAgreement respects limit together with beforeLedger', () => {
    const contractId = 'CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD2KM';
    store.insertMany([
      makeEvent({ id: '1-1', contractId, ledger: 1 }),
      makeEvent({ id: '2-1', contractId, ledger: 2 }),
      makeEvent({ id: '3-1', contractId, ledger: 3 }),
      makeEvent({ id: '4-1', contractId, ledger: 4 }),
    ]);

    const page = store.eventsForAgreement(contractId, {
      beforeLedger: 4,
      limit: 2,
    });

    assert.deepEqual(
      page.map((e) => e.id),
      ['3-1', '2-1'],
    );
  });

  test('eventsForAgreement returns an empty array for an unknown agreement', () => {
    const events = store.eventsForAgreement(
      'CZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZ',
    );
    assert.deepEqual(events, []);
  });
});