import Stripe from 'stripe';

/**
 * Pinned Stripe API version. Webhook endpoints must be created with exactly this version; events in
 * another version are rejected. Updating it is a deliberate change with tests.
 */
export const STRIPE_API_VERSION = '2026-10-28.endive' as const;

export const createStripeClient = (secretKey: string): Stripe =>
  new Stripe(secretKey, {
    apiVersion: STRIPE_API_VERSION,
    maxNetworkRetries: 2,
    timeout: 20_000,
    telemetry: false,
    appInfo: { name: 'democracy-donations', url: 'https://github.com/demokratie-live/democracy-development' },
  });
