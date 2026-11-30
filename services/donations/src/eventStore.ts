/**
 * Deduplication of webhook events by event ID, in process memory.
 *
 * The service keeps no database. The handlers only write log entries and have no external effect,
 * so a duplicate that slips through (e.g. after a restart or on another replica) causes at most a
 * duplicate log line. This store keeps those lines and the parallel-delivery case in check.
 */

export type ClaimResult = { status: 'claimed'; token: string } | { status: 'busy' } | { status: 'done' };

export interface WebhookEventStore {
  claim(eventId: string, eventType: string): Promise<ClaimResult>;
  complete(eventId: string, token: string): Promise<void>;
  release(eventId: string, token: string): Promise<void>;
}

interface Entry {
  token: string;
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
      const token = `claim-${counter}`;
      entries.set(eventId, { token, done: false, expiresAt: now() + lockMs });
      prune();
      return { status: 'claimed', token };
    },
    async complete(eventId, token) {
      const entry = entries.get(eventId);
      if (entry?.token !== token) return;
      entries.delete(eventId);
      entries.set(eventId, { token, done: true, expiresAt: now() + retainMs });
    },
    async release(eventId, token) {
      if (entries.get(eventId)?.token === token) entries.delete(eventId);
    },
  };
  return store;
};
