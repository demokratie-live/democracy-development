import crypto from 'node:crypto';
import net from 'node:net';

/**
 * Rate-limit key for payment endpoints.
 *
 * The counter key is SHA-256(salt + IP). The IP itself is neither stored nor logged. Without
 * `DONATION_RATE_LIMIT_SALT` a random salt is generated per day, so keys of different days cannot be
 * linked. Counters live in process memory only.
 */

let salt = { day: '', value: '' };

const dailySalt = (now: Date): string => {
  const fixed = process.env.DONATION_RATE_LIMIT_SALT?.trim();
  const day = now.toISOString().slice(0, 10);
  if (fixed) return `${fixed}:${day}`;
  if (salt.day !== day) {
    salt = { day, value: crypto.randomBytes(32).toString('hex') };
  }
  return salt.value;
};

export const hashClientKey = (normalizedIp: string, now = new Date()): string =>
  crypto.createHash('sha256').update(dailySalt(now)).update(normalizedIp).digest('hex');

const expandIpv6 = (ip: string): number[] | null => {
  if (ip.includes('.')) return null;
  const halves = ip.split('::');
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(':') : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const fill = halves.length === 2 ? 8 - left.length - right.length : 0;
  if (fill < 0) return null;
  const groups = [...left, ...Array<string>(fill).fill('0'), ...right];
  return groups.length === 8 ? groups.map((group) => parseInt(group, 16)) : null;
};

/**
 * Normalizes the client IP before hashing: IPv4-mapped IPv6 becomes IPv4, IPv6 is reduced to its
 * /56 network (one subscriber line usually owns a whole prefix).
 */
export const normalizeClientIp = (ip: string | undefined): string => {
  if (!ip) return 'unknown';
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (mapped) return mapped[1];
  if (net.isIPv4(ip)) return ip;
  if (!net.isIPv6(ip)) return 'unknown';
  const groups = expandIpv6(ip.split('%')[0]);
  if (!groups) return ip;
  // /56 = first three groups plus the high byte of the fourth.
  const prefix = [groups[0], groups[1], groups[2], groups[3] & 0xff00].map((group) => group.toString(16));
  return `${prefix.join(':')}::/56`;
};

/**
 * 30 payment attempts per 10 minutes and client: enough for retries in the payment sheet and for
 * many donors behind one shared mobile IPv4 (carrier NAT). The main protection against card testing
 * remains Stripe Radar.
 */
export const PAYMENT_RATE_LIMIT = { windowMs: 10 * 60 * 1000, limit: 30 };

/** Managing a monthly donation: generous for normal use, but no endless loop against the Stripe API. */
export const MANAGE_RATE_LIMIT = { windowMs: 10 * 60 * 1000, limit: 60 };
