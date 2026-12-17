export type Provider = 'apns' | 'fcm';

/**
 * How a failed send affects the token:
 * - `gone`: the provider says the token is no longer valid. Remove it.
 * - `suspect`: the token looks wrong for this app, but a wrong key, topic or gateway gives the same
 *   answer for every token. Remove it only if the same provider accepted another push in this run.
 * - `keep`: anything else (network, quota, configuration). The token stays.
 */
type TokenVerdict = 'gone' | 'suspect' | 'keep';

const APNS_GONE = new Set(['Unregistered']);
const APNS_SUSPECT = new Set(['BadDeviceToken', 'DeviceTokenNotForTopic']);
const FCM_GONE = new Set(['messaging/registration-token-not-registered']);
const FCM_SUSPECT = new Set(['messaging/invalid-registration-token']);

export const tokenVerdict = (provider: Provider, code: string): TokenVerdict => {
  const [gone, suspect] = provider === 'apns' ? [APNS_GONE, APNS_SUSPECT] : [FCM_GONE, FCM_SUSPECT];
  if (gone.has(code)) return 'gone';
  if (suspect.has(code)) return 'suspect';
  return 'keep';
};

/** A short code for logs and the queue entry: never the token, never the whole error object. */
export const errorCode = (error: unknown): string => {
  if (error && typeof error === 'object') {
    const { code, reason } = error as { code?: unknown; reason?: unknown };
    if (typeof code === 'string') return code;
    if (typeof reason === 'string') return reason;
  }
  return 'unknown';
};
