import type { AddressInfo } from 'node:net';
import { vi } from 'vitest';
import { buildApp, PREFIX, type AppDeps } from '../app';
import { loadDonationConfig } from '../config';
import { createMemoryEventStore } from '../eventStore';
import { createStripeClient } from '../stripe';

export const TEST_WEBHOOK_SECRET = 'whsec_test_secret';

export const testEnv = {
  DONATIONS_ENABLED: 'true',
  STRIPE_SECRET_KEY: 'rk_test_dummy',
  STRIPE_PUBLISHABLE_KEY: 'pk_test_dummy',
  STRIPE_WEBHOOK_SECRET: TEST_WEBHOOK_SECRET,
  STRIPE_PAYMENT_METHOD_CONFIGURATION_ID: 'pmc_test',
};

export const buildDeps = (overrides: Partial<AppDeps> = {}, env: Record<string, string> = testEnv): AppDeps => {
  const config = loadDonationConfig(env);
  return {
    config,
    stripe: config.stripe.secretKey ? createStripeClient(config.stripe.secretKey) : null,
    eventStore: createMemoryEventStore(),
    webhookHandlers: {},
    ...overrides,
  };
};

/** Starts the service on a free port. */
export const startServer = async (deps: AppDeps) => {
  const { app, setReady } = await buildApp(deps);
  await app.listen({ port: 0, host: '127.0.0.1' });
  const { port } = app.server.address() as AddressInfo;
  return {
    origin: `http://127.0.0.1:${port}`,
    url: `http://127.0.0.1:${port}${PREFIX}`,
    setReady,
    close: () => app.close(),
  };
};

/** Captures everything the service writes to stdout and stderr. */
export const captureOutput = () => {
  const lines: string[] = [];
  const collect = (chunk: unknown) => {
    lines.push(String(chunk));
    return true;
  };
  const out = vi.spyOn(process.stdout, 'write').mockImplementation(collect as typeof process.stdout.write);
  const err = vi.spyOn(process.stderr, 'write').mockImplementation(collect as typeof process.stderr.write);
  return {
    text: () => lines.join(''),
    restore: () => {
      out.mockRestore();
      err.mockRestore();
    },
  };
};

/** `Response.json()` is `unknown` in the Node types; tests read contract responses untyped. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const readJson = async (response: Response): Promise<any> => response.json();
