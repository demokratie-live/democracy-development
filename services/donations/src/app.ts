import rateLimit from '@fastify/rate-limit';
import Fastify, { type FastifyError, type FastifyInstance, type FastifyReply } from 'fastify';
import type Stripe from 'stripe';
import type { DonationConfig } from './config';
import { DonationError } from './errors';
import type { WebhookEventStore } from './eventStore';
import { donationLog } from './log';
import { hashClientKey, MANAGE_RATE_LIMIT, normalizeClientIp, PAYMENT_RATE_LIMIT } from './rateLimit';
import { configRoute } from './routes/config';
import { createManageRoutes, PORTAL_RETURN_PATH, portalReturnRoute } from './routes/manage';
import { monthlyRoute } from './routes/monthly';
import { oneTimeRoute } from './routes/oneTime';
import { createWebhookHandler, type WebhookHandlers } from './webhook';

export const PREFIX = '/donations/v1';
const JSON_BODY_LIMIT = 10 * 1024;
const WEBHOOK_BODY_LIMIT = 1024 * 1024;

export interface AppDeps {
  config: DonationConfig;
  stripe: Stripe | null;
  eventStore: WebhookEventStore;
  webhookHandlers: WebhookHandlers;
  rateLimit?: { windowMs: number; limit: number };
}

export interface DonationsApp {
  app: FastifyInstance;
  /** Readiness: set to false on shutdown so the ingress stops routing before the server closes. */
  setReady: (ready: boolean) => void;
}

const sendError = (reply: FastifyReply, error: DonationError) => reply.code(error.status).send(error.toBody());

export const buildApp = async (deps: AppDeps): Promise<DonationsApp> => {
  const { config, stripe } = deps;
  const limits = deps.rateLimit ?? PAYMENT_RATE_LIMIT;
  let ready = true;

  const app = Fastify({
    // No framework logging (also no request logs): it would write client IPs and URLs.
    // The service logs via donationLog.
    logger: false,
    // Exactly one proxy (the ingress) is trusted, so request.ip is the client address it saw.
    // Same as a hop count of 1: only the direct peer (hop 0) is trusted.
    trustProxy: (_address: string, hop: number) => hop < 1,
    bodyLimit: JSON_BODY_LIMIT,
    return503OnClosing: true,
    // No automatic HEAD routes: they would bypass the per-route rate limits and still call Stripe.
    exposeHeadRoutes: false,
  });

  await app.register(rateLimit, {
    global: false,
    keyGenerator: (request) => hashClientKey(normalizeClientIp(request.ip)),
    errorResponseBuilder: () => new DonationError('rate_limited'),
  });

  app.setErrorHandler((error: FastifyError, _request, reply) => {
    if (error instanceof DonationError) return sendError(reply, error);
    // Invalid JSON, body too large, wrong content type and similar client errors.
    if (error.statusCode && error.statusCode >= 400 && error.statusCode < 500) {
      return sendError(reply, new DonationError('invalid_request'));
    }
    donationLog.error('Unerwarteter Fehler', { code: error.code ?? error.name ?? 'unknown' });
    return sendError(reply, new DonationError('internal_error'));
  });

  app.setNotFoundHandler((_request, reply) =>
    reply.code(404).send({ error: { code: 'invalid_request', message: 'Unbekannter Endpunkt.' } }),
  );

  app.get('/healthz', async () => ({ status: 'ok' }));
  app.get('/readyz', async (_request, reply) =>
    ready ? reply.send({ status: 'ready' }) : reply.code(503).send({ status: 'shutting_down' }),
  );

  await app.register(
    async (scope) => {
      // The webhook needs the unmodified body for the signature check, so it gets its own parser.
      // It is deliberately not behind the kill switch: late SEPA results and treasurer notices
      // must still arrive while donations are switched off.
      if (stripe && config.stripe.webhookSecret) {
        const handler = createWebhookHandler({
          stripe,
          webhookSecret: config.stripe.webhookSecret,
          eventStore: deps.eventStore,
          handlers: deps.webhookHandlers,
        });
        await scope.register(async (webhook) => {
          webhook.removeAllContentTypeParsers();
          webhook.addContentTypeParser('*', { parseAs: 'buffer', bodyLimit: WEBHOOK_BODY_LIMIT }, (_req, body, done) =>
            done(null, body),
          );
          webhook.post('/stripe-webhook', { bodyLimit: WEBHOOK_BODY_LIMIT }, handler);
        });
      }

      scope.get('/config', configRoute(config));

      // Payment endpoints: rate limit first (onRequest), then the kill switch.
      // When donations are enabled there is always a Stripe client (checked at start).
      const requireEnabled = (enabled: boolean) => async () => {
        if (!enabled) throw new DonationError('donations_disabled');
      };
      const unavailable = async () => {
        throw new DonationError('donations_disabled');
      };
      const payment = { rateLimit: { max: limits.limit, timeWindow: limits.windowMs } };
      scope.post(
        '/one-time',
        { config: payment, preHandler: requireEnabled(config.enabled) },
        stripe ? oneTimeRoute({ config, stripe }) : unavailable,
      );
      scope.post(
        '/monthly',
        { config: payment, preHandler: requireEnabled(config.enabled && config.monthlyEnabled) },
        stripe ? monthlyRoute({ config, stripe }) : unavailable,
      );

      // Managing needs the donor key and is not behind the kill switch: cancelling must always work.
      const manage = stripe
        ? createManageRoutes({ config, stripe, portalReturnPath: `${PREFIX}${PORTAL_RETURN_PATH}` })
        : null;
      const managing = {
        config: { rateLimit: { max: MANAGE_RATE_LIMIT.limit, timeWindow: MANAGE_RATE_LIMIT.windowMs } },
      };
      scope.get('/monthly', managing, manage?.get ?? unavailable);
      scope.patch('/monthly', managing, manage?.update ?? unavailable);
      scope.delete('/monthly', managing, manage?.cancel ?? unavailable);
      scope.post('/monthly/portal-session', managing, manage?.portalSession ?? unavailable);
      scope.get(PORTAL_RETURN_PATH, managing, portalReturnRoute);
    },
    { prefix: PREFIX },
  );

  return {
    app,
    setReady: (value) => {
      ready = value;
    },
  };
};
