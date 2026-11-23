import type Stripe from 'stripe';
import { DONATION_SOURCE } from '../constants';
import { donationLog } from '../log';
import type { WebhookHandlers } from '../webhook';
import { idOf } from './shared';

/**
 * Notices for the treasurer: refunds, disputes and SEPA mandates that ended. webhook.ts does not
 * filter these events by source, they concern the whole account (DonorBox too). They are logged as
 * warnings with origin "app" or "andere" and Stripe IDs only. Stripe's own e-mail notifications
 * remain the actual alarm.
 */

type Origin = 'app' | 'andere' | 'unbekannt';

const metadataSource = (value: unknown): string | undefined =>
  (value as { metadata?: Record<string, string> | null } | null)?.metadata?.source;

export const createAccountAlertHandlers = ({ stripe }: { stripe: Stripe }): WebhookHandlers => {
  /**
   * One-time donations carry `source` on the PaymentIntent (and the resulting charge), customers
   * created by the app carry it too. Charges are never fetched: the restricted key has no charge access.
   */
  const originOf = async (
    tagged: { metadata?: Record<string, string> | null } | null,
    customerRef: string | { id: string } | null | undefined,
  ): Promise<Origin> => {
    if (tagged?.metadata?.source === DONATION_SOURCE) return 'app';
    const customerId = idOf(customerRef ?? null);
    if (!customerId) return 'andere';
    try {
      const customer = await stripe.customers.retrieve(customerId);
      return metadataSource(customer) === DONATION_SOURCE ? 'app' : 'andere';
    } catch {
      // The notice matters more than its origin, do not fail on the lookup.
      return 'unbekannt';
    }
  };

  return {
    'charge.refunded': async (event) => {
      const charge = event.data.object as Stripe.Charge;
      const origin = await originOf(charge, charge.customer as string | { id: string } | null);
      donationLog.warn(`Zahlung erstattet (${origin})`, { stripeId: charge.id, eventId: event.id, code: origin });
    },

    'charge.dispute.created': async (event) => {
      const dispute = event.data.object as Stripe.Dispute;
      const intentId = idOf(dispute.payment_intent as string | { id: string } | null);
      const intent = intentId ? await stripe.paymentIntents.retrieve(intentId).catch(() => null) : null;
      const origin = intent ? await originOf(intent, intent.customer as string | { id: string } | null) : 'unbekannt';
      donationLog.warn(`Rückbuchung/Widerspruch eingegangen (${origin}) – im Stripe-Dashboard prüfen`, {
        stripeId: dispute.id,
        eventId: event.id,
        code: `${origin}/${dispute.reason}`,
      });
    },

    'mandate.updated': async (event) => {
      const mandate = event.data.object as Stripe.Mandate;
      // Only the end of a reusable mandate matters (later direct debits would fail). A single-use
      // mandate turns inactive once it was used, that is no notice.
      if (mandate.status !== 'inactive' || mandate.type === 'single_use') return;
      const methodId = idOf(mandate.payment_method as string | { id: string });
      const method = methodId ? await stripe.paymentMethods.retrieve(methodId).catch(() => null) : null;
      const origin = await originOf(null, method?.customer as string | { id: string } | null | undefined);
      donationLog.warn(`SEPA-Mandat nicht mehr gültig (${origin})`, {
        stripeId: mandate.id,
        eventId: event.id,
        code: origin,
      });
    },
  };
};
