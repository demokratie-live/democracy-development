/**
 * Deduplication of webhook events by event ID, in process memory.
 *
 * The service keeps no database. The handlers write log entries and complete the payment of a monthly
 * donation (receipt address, metadata), which can be repeated without effect. A duplicate that slips
 * through (e.g. after a restart or on another replica) therefore causes at most a duplicate log line.
 * This store keeps those lines and the parallel-delivery case in check.
 */

export type ClaimResult = { status: 'claimed'; claimId: string } | { status: 'busy' } | { status: 'done' };

export interface WebhookEventStore {
  claim(eventId: string, eventType: string): Promise<ClaimResult>;
  complete(eventId: string, claimId: string): Promise<void>;
  release(eventId: string, claimId: string): Promise<void>;
}

interface Entry {
  claimId: string;
  done: boolean;
  expiresAt: number;
}

export interface MemoryEventStoreOptions {
  /** How long a claim blocks parallel deliveries before it expires. */
  lockMs?: number;
  /** How long processed events are remembered (Stripe retries for up to three days). */
  retainMs?: number;
  /** Upper bound of remembered events; the oldest are dropped first. */
  maxEntries?: number;
  now?: () => number;
}

export const createMemoryEventStore = ({
  lockMs = 10 * 60 * 1000,
  retainMs = 3 * 24 * 60 * 60 * 1000,
  maxEntries = 20_000,
  now = Date.now,
}: MemoryEventStoreOptions = {}) => {
  // Map keeps insertion order, so the first entries are the oldest.
  const entries = new Map<string, Entry>();
  let counter = 0;

  const prune = () => {
    const current = now();
    for (const [id, entry] of entries) {
      if (entry.expiresAt <= current) entries.delete(id);
    }
    while (entries.size > maxEntries) {
      const oldest = entries.keys().next().value;
      if (oldest === undefined) break;
      entries.delete(oldest);
    }
  };

  const store: WebhookEventStore & { entries: Map<string, Entry> } = {
    entries,
    async claim(eventId) {
      prune();
      const existing = entries.get(eventId);
      if (existing?.done) return { status: 'done' };
      if (existing) return { status: 'busy' };
      counter += 1;
      const claimId = `claim-${counter}`;
      entries.set(eventId, { claimId, done: false, expiresAt: now() + lockMs });
      prune();
      return { status: 'claimed', claimId };
    },
    async complete(eventId, claimId) {
      const entry = entries.get(eventId);
      if (entry?.claimId !== claimId) return;
      entries.delete(eventId);
      entries.set(eventId, { claimId, done: true, expiresAt: now() + retainMs });
    },
    async release(eventId, claimId) {
      if (entries.get(eventId)?.claimId === claimId) entries.delete(eventId);
    },
  };
  return store;
};
