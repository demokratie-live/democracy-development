import type Stripe from 'stripe';
import { DONATION_SOURCE } from '../constants';
import { donationLog } from '../log';
import type { WebhookHandlers } from '../webhook';
import { idOf } from './shared';

/**
 * Webhook handlers for monthly donations.
 *
 * Stripe creates the payments of a subscription itself, without `receipt_email` and without our
 * metadata. After each paid invoice the service adds both:
 *
 * - `receipt_email` on the charge: Stripe then sends the receipt (live mode only).
 * - `source` and `interval` on charge and PaymentIntent, so that exports and the dashboard tell app
 *   donations from DonorBox.
 *
 * Both steps can be repeated safely: a charge that already has a receipt address is skipped. So any
 * failure is passed on and Stripe delivers the event again.
 */

/** Invoices carry a snapshot of the subscription metadata. */
const isMonthlyDonation = (invoice: Stripe.Invoice): boolean => {
  const metadata = invoice.parent?.subscription_details?.metadata;
  return metadata?.source === DONATION_SOURCE && metadata.interval === 'monthly';
};

export const createMonthlyHandlers = ({
  stripe,
  organization,
}: {
  stripe: Stripe;
  organization: string;
}): WebhookHandlers => ({
  'invoice.paid': async (event) => {
    const invoice = event.data.object as Stripe.Invoice;
    if (!isMonthlyDonation(invoice) || !invoice.id) return;

    const payments = await stripe.invoicePayments.list({ invoice: invoice.id, status: 'paid', limit: 10 });
    const intentIds = payments.data.map((entry) =>
      idOf(entry.payment?.payment_intent as string | { id: string } | null | undefined),
    );
    const intentId = intentIds.find((id) => id !== null);
    if (!intentId) {
      // E.g. marked as paid by hand in the dashboard: there is no charge Stripe could send a receipt for.
      donationLog.warn('Dauerspende ohne Zahlung bezahlt – keine Quittung', {
        stripeId: invoice.id,
        eventId: event.id,
      });
      return;
    }

    const metadata = {
      source: DONATION_SOURCE,
      interval: 'monthly',
      subscription: idOf(invoice.parent?.subscription_details?.subscription) ?? '',
    };
    const intent = await stripe.paymentIntents.retrieve(intentId, { expand: ['latest_charge'] });
    const charge = intent.latest_charge as Stripe.Charge | null;
    if (!charge) throw new Error('paid invoice without charge');

    const email = invoice.customer_email;
    if (!charge.receipt_email) {
      await stripe.charges.update(
        charge.id,
        {
          ...(email ? { receipt_email: email } : {}),
          description: `Monatliche Spende an ${organization}`,
          metadata,
        },
        { idempotencyKey: `receipt:${charge.id}` },
      );
    }
    await stripe.paymentIntents.update(intentId, { metadata });
    donationLog.info(email ? 'Dauerspende eingegangen' : 'Dauerspende eingegangen, ohne E-Mail – keine Quittung', {
      stripeId: invoice.id,
      eventId: event.id,
    });
  },

  // Stripe Billing retries failed charges itself; the app shows the state when the donor opens it.
  'invoice.payment_failed': async (event) => {
    const invoice = event.data.object as Stripe.Invoice;
    if (!isMonthlyDonation(invoice)) return;
    donationLog.warn('Abbuchung einer Dauerspende fehlgeschlagen', { stripeId: invoice.id, eventId: event.id });
  },

  'customer.subscription.deleted': async (event) => {
    const subscription = event.data.object as Stripe.Subscription;
    donationLog.info('Dauerspende beendet', {
      stripeId: subscription.id,
      eventId: event.id,
      code: subscription.cancellation_details?.reason ?? 'unknown',
    });
  },
});
