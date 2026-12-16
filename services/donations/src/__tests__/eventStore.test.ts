import { describe, it, expect } from 'vitest';
import { createMemoryEventStore } from '../eventStore';

describe('createMemoryEventStore', () => {
  it('meldet ein erledigtes Event als doppelt, bis die Aufbewahrungsfrist abläuft', async () => {
    let now = 0;
    const store = createMemoryEventStore({ retainMs: 1000, now: () => now });
    const claim = await store.claim('evt_1', 'payment_intent.succeeded');
    expect(claim.status).toBe('claimed');
    await store.complete('evt_1', (claim as { claimId: string }).claimId);
    expect((await store.claim('evt_1', 'payment_intent.succeeded')).status).toBe('done');

    now = 1001;
    expect((await store.claim('evt_1', 'payment_intent.succeeded')).status).toBe('claimed');
  });

  it('gibt eine hängende Sperre nach Ablauf frei', async () => {
    let now = 0;
    const store = createMemoryEventStore({ lockMs: 100, now: () => now });
    await store.claim('evt_1', 'x');
    expect((await store.claim('evt_1', 'x')).status).toBe('busy');
    now = 101;
    expect((await store.claim('evt_1', 'x')).status).toBe('claimed');
  });

  it('ignoriert complete und release mit fremder Claim-ID', async () => {
    const store = createMemoryEventStore();
    await store.claim('evt_1', 'x');
    await store.complete('evt_1', 'falsch');
    await store.release('evt_1', 'falsch');
    expect((await store.claim('evt_1', 'x')).status).toBe('busy');
  });

  it('hält die Zahl der gemerkten Events begrenzt', async () => {
    const store = createMemoryEventStore({ maxEntries: 3 });
    for (const id of ['a', 'b', 'c', 'd', 'e']) await store.claim(id, 'x');
    expect([...store.entries.keys()]).toEqual(['c', 'd', 'e']);
  });
});
