import type { FastifyReply, FastifyRequest } from 'fastify';
import type { DonationConfig } from '../config';

/**
 * `GET /donations/v1/config`. Contains public values only, never the secret key or the webhook
 * secret. `portalLoginUrl` is `null` until the login link of the customer portal is configured.
 */
const publicDonationConfig = (config: DonationConfig) => ({
  enabled: config.enabled,
  monthlyEnabled: config.monthlyEnabled,
  publishableKey: config.enabled ? config.stripe.publishableKey : null,
  merchantDisplayName: config.merchantDisplayName,
  merchantCountryCode: config.merchantCountryCode,
  defaultInterval: config.defaultInterval,
  minAmountCents: config.minAmountCents,
  maxAmountCents: config.maxAmountCents,
  presets: config.presets,
  fees: config.fees,
  portalLoginUrl: config.stripe.portalLoginUrl,
  bankTransfer: config.bankTransfer,
  legal: config.legal,
});

export const configRoute = (config: DonationConfig) => {
  const body = publicDonationConfig(config);
  return async (_request: FastifyRequest, reply: FastifyReply) => {
    reply.header('Cache-Control', 'public, max-age=300');
    return reply.send(body);
  };
};
