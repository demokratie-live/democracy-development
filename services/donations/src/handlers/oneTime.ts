import type Stripe from 'stripe';
import { donationLog } from '../log';
import type { WebhookHandlers } from '../webhook';

/**
 * Webhook handlers for one-time donations. Stripe sends the receipt itself (`receipt_email` on the
 * PaymentIntent), so these handlers only log, with Stripe IDs only.
 */
export const createOneTimeHandlers = (): WebhookHandlers => ({
  'payment_intent.succeeded': async (event) => {
    const intent = event.data.object as Stripe.PaymentIntent;
    if (intent.metadata?.interval !== 'one_time') return;
    donationLog.info(
      intent.receipt_email ? 'Einzelspende eingegangen' : 'Einzelspende eingegangen, ohne E-Mail – keine Quittung',
      { stripeId: intent.id, eventId: event.id },
    );
  },

  'payment_intent.payment_failed': async (event) => {
    const intent = event.data.object as Stripe.PaymentIntent;
    if (intent.metadata?.interval !== 'one_time') return;
    // Card and wallet errors are shown directly in the payment sheet. Only direct debits fail days
    // later, without the donor noticing.
    const method = intent.last_payment_error?.payment_method ?? null;
    if (method?.type !== 'sepa_debit') return;
    donationLog.warn('Lastschrift einer Einzelspende gescheitert', {
      stripeId: intent.id,
      eventId: event.id,
      code: intent.last_payment_error?.code ?? 'sepa_debit_failed',
    });
  },
});
