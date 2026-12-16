import type { FastifyReply, FastifyRequest } from 'fastify';
import type Stripe from 'stripe';
import { DONATION_SOURCE } from './constants';
import { DonationError } from './errors';
import type { WebhookEventStore } from './eventStore';
import { donationLog } from './log';
import { STRIPE_API_VERSION } from './stripe';

/**
 * `POST /donations/v1/stripe-webhook`.
 *
 * Flow: verify signature → check API version → only own objects (metadata.source) and events with
 * a handler → deduplicate by event ID → handler. If a handler fails, the event is released and
 * answered with 500, so Stripe retries the delivery.
 */

export type WebhookHandler = (event: Stripe.Event) => Promise<void>;
export type WebhookHandlers = Partial<Record<Stripe.Event['type'], WebhookHandler>>;

/**
 * Account-wide events (refunds, disputes, mandates) concern the association regardless of whether
 * the payment came from the app or e.g. DonorBox; they are only logged as notices for the treasurer
 * and therefore not filtered by source.
 */
const ACCOUNT_LEVEL_EVENTS = new Set<string>(['charge.refunded', 'charge.dispute.created', 'mandate.updated']);

type MaybeTagged = {
  metadata?: Record<string, string> | null;
  /** Invoices carry a snapshot of the subscription metadata here. */
  parent?: { subscription_details?: { metadata?: Record<string, string> | null } | null } | null;
};

const isDonationAppEvent = (event: Stripe.Event): boolean => {
  if (ACCOUNT_LEVEL_EVENTS.has(event.type)) return true;
  const object = event.data.object as MaybeTagged;
  const metadata = event.type.startsWith('invoice.') ? object.parent?.subscription_details?.metadata : object.metadata;
  return metadata?.source === DONATION_SOURCE;
};

interface WebhookDeps {
  stripe: Stripe;
  webhookSecret: string;
  eventStore: WebhookEventStore;
  handlers: WebhookHandlers;
}

const sendError = (reply: FastifyReply, error: DonationError) => reply.code(error.status).send(error.toBody());

export const createWebhookHandler =
  ({ stripe, webhookSecret, eventStore, handlers }: WebhookDeps) =>
  async (request: FastifyRequest, reply: FastifyReply) => {
    let event: Stripe.Event;
    try {
      const signature = request.headers['stripe-signature'];
      if (!Buffer.isBuffer(request.body) || typeof signature !== 'string') {
        throw new Error('missing payload or signature');
      }
      event = stripe.webhooks.constructEvent(request.body, signature, webhookSecret) as Stripe.Event;
    } catch {
      // info instead of warn: unsigned requests from outside must not raise alerts. A wrong secret
      // still shows up, because Stripe reports failing deliveries.
      donationLog.info('Webhook mit ungültiger Signatur abgelehnt', { code: 'invalid_signature' });
      return sendError(reply, new DonationError('invalid_signature'));
    }

    const meta = { eventId: event.id, eventType: event.type };

    // The shape of event objects depends on the endpoint's API version. Reject a different version
    // loudly instead of processing it wrongly. Stripe retries keep the original version, so events
    // rejected this way are lost: create the endpoint with the right version before enabling it.
    if (event.api_version && event.api_version !== STRIPE_API_VERSION) {
      donationLog.error('Webhook mit falscher Stripe-API-Version abgelehnt – Endpoint umstellen', {
        ...meta,
        code: `api_version ${event.api_version} != ${STRIPE_API_VERSION}`,
      });
      return sendError(reply, new DonationError('invalid_request'));
    }

    const handler = handlers[event.type];
    if (!handler || !isDonationAppEvent(event)) {
      return reply.send({ received: true, ignored: true });
    }

    const claim = await eventStore.claim(event.id, event.type);
    if (claim.status === 'done') {
      return reply.send({ received: true, duplicate: true });
    }
    if (claim.status === 'busy') {
      // Being processed in parallel: no 2xx, so Stripe delivers again later. If the running
      // processing fails, the event is not lost.
      return reply.code(409).send({ received: false, inProgress: true });
    }

    try {
      await handler(event);
    } catch (error) {
      await eventStore.release(event.id, claim.claimId).catch(() => undefined);
      donationLog.error('Webhook-Verarbeitung fehlgeschlagen', {
        ...meta,
        code: (error as { code?: string })?.code ?? 'handler_error',
      });
      return sendError(reply, new DonationError('internal_error'));
    }

    await eventStore.complete(event.id, claim.claimId).catch((error: unknown) => {
      donationLog.error('Webhook verarbeitet, aber nicht als erledigt markiert', {
        ...meta,
        code: (error as { code?: string })?.code ?? 'complete_error',
      });
    });
    donationLog.info('Webhook verarbeitet', meta);
    return reply.send({ received: true });
  };
