/**
 * Logging for the donations service.
 *
 * Only technical identifiers are allowed, enforced by a narrow type: no IP addresses, no user
 * agents, no e-mail addresses, no names, no request bodies. Output is one JSON object per line on
 * stdout (stderr for errors).
 */
export interface SafeMeta {
  /** Stripe object ID, e.g. pi_…, sub_…, in_…, dp_… */
  stripeId?: string;
  /** Stripe event ID evt_… */
  eventId?: string;
  eventType?: string;
  /** Error or status code, e.g. a DonationErrorCode or Stripe error code */
  code?: string;
}

type Level = 'info' | 'warn' | 'error';

const write = (level: Level, message: string, meta: SafeMeta = {}) => {
  const line = JSON.stringify({ time: new Date().toISOString(), level, msg: message, ...meta });
  (level === 'error' ? process.stderr : process.stdout).write(`${line}\n`);
};

export const donationLog = {
  info: (message: string, meta?: SafeMeta) => write('info', message, meta),
  warn: (message: string, meta?: SafeMeta) => write('warn', message, meta),
  error: (message: string, meta?: SafeMeta) => write('error', message, meta),
};
