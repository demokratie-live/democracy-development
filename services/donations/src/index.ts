import { buildApp } from './app';
import { DonationConfigError, keyMode, loadDonationConfig } from './config';
import { createMemoryEventStore } from './eventStore';
import { createAccountAlertHandlers } from './handlers/accountAlerts';
import { createMonthlyHandlers } from './handlers/monthly';
import { createOneTimeHandlers } from './handlers/oneTime';
import { donationLog } from './log';
import { createStripeClient } from './stripe';

/** Time between failing readiness and closing the server, so the ingress stops routing first. */
const SHUTDOWN_DELAY_MS = 5_000;

const main = async () => {
  let config;
  try {
    config = loadDonationConfig(process.env);
  } catch (error) {
    if (error instanceof DonationConfigError) {
      for (const problem of error.problems) donationLog.error(`Konfiguration ungültig: ${problem}`);
      donationLog.error('Spendendienst startet nicht – Konfiguration ungültig', { code: 'invalid_config' });
      process.exit(1);
    }
    throw error;
  }

  const stripe = config.stripe.secretKey ? createStripeClient(config.stripe.secretKey) : null;
  const { app, setReady } = await buildApp({
    config,
    stripe,
    eventStore: createMemoryEventStore(),
    webhookHandlers: stripe
      ? {
          ...createOneTimeHandlers(),
          ...createMonthlyHandlers({ stripe, organization: config.organization }),
          ...createAccountAlertHandlers({ stripe }),
        }
      : {},
  });

  const port = Number(process.env.PORT ?? 3000);
  await app.listen({ port, host: '0.0.0.0' });
  donationLog.info(config.enabled ? 'Spendendienst aktiv' : 'Spendendienst deaktiviert (DONATIONS_ENABLED=false)', {
    code: `port ${port}, stripe ${keyMode(config.stripe.secretKey) ?? 'none'}`,
  });

  let stopping = false;
  const shutdown = (signal: string) => {
    if (stopping) return;
    stopping = true;
    setReady(false);
    donationLog.info('Spendendienst fährt herunter', { code: signal });
    setTimeout(() => {
      app.close().then(
        () => process.exit(0),
        () => process.exit(1),
      );
    }, SHUTDOWN_DELAY_MS).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
};

main().catch((error: unknown) => {
  donationLog.error('Spendendienst konnte nicht starten', {
    code: (error as { code?: string })?.code ?? (error as Error)?.name ?? 'unknown',
  });
  process.exit(1);
});
