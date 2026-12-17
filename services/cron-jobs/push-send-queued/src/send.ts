import { errorCode, Provider, tokenVerdict } from './errors';
import { QueuedPush } from './payload';

export type Queued = QueuedPush & { id: string };

type SendDeps = {
  /** Due pushes, oldest first, at most `limit`. */
  due: () => Promise<Queued[]>;
  send: (provider: Provider, push: QueuedPush) => Promise<void>;
  markSent: (id: string, failure?: string) => Promise<void>;
  /** Removes the tokens from all devices and drops every queue entry for them. */
  removeTokens: (tokens: string[]) => Promise<void>;
};

type SendStats = { sent: number; failed: Record<string, number>; removedTokens: number };

/** Old installations stored `fcm`; only tokens the app registered as `ios` are APNs tokens. */
export const providerFor = (os: string): Provider => (os === 'ios' ? 'apns' : 'fcm');

export const sendQueued = async ({ due, send, markSent, removeTokens }: SendDeps): Promise<SendStats> => {
  const stats: SendStats = { sent: 0, failed: {}, removedTokens: 0 };
  const accepted: Record<Provider, boolean> = { apns: false, fcm: false };
  const gone = new Set<string>();
  const suspect = new Map<string, Provider>();

  for (const push of await due()) {
    // A token that failed for good earlier in this run gets no further attempts.
    if (gone.has(push.token)) {
      await markSent(push.id, 'token-removed');
      continue;
    }
    const provider = providerFor(push.os);
    try {
      await send(provider, push);
      accepted[provider] = true;
      stats.sent++;
      await markSent(push.id);
    } catch (error) {
      const code = errorCode(error);
      stats.failed[code] = (stats.failed[code] ?? 0) + 1;
      const verdict = tokenVerdict(provider, code);
      if (verdict === 'gone') gone.add(push.token);
      if (verdict === 'suspect') suspect.set(push.token, provider);
      // Not retried: a later run would only repeat the same answer.
      await markSent(push.id, code);
    }
  }

  // A key, topic or gateway mismatch rejects every token alike. Only when the provider accepted
  // another push in this run is a "bad token" answer about the token itself.
  for (const [token, provider] of suspect) {
    if (accepted[provider]) gone.add(token);
  }
  if (gone.size > 0) {
    await removeTokens([...gone]);
    stats.removedTokens = gone.size;
  }
  return stats;
};
