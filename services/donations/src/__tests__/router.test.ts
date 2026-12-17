import { afterEach, describe, it, expect } from 'vitest';
import { hashClientKey, normalizeClientIp } from '../rateLimit';
import { buildDeps, startServer, testEnv, readJson } from './helpers';

let close: (() => Promise<void>) | undefined;

afterEach(async () => {
  await close?.();
  close = undefined;
});

const postJson = (url: string, body: string, headers: Record<string, string> = {}) =>
  fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body });

describe('Spendendienst', () => {
  it('antwortet bei deaktiviertem Dienst auf Einzelspenden mit 503 donations_disabled', async () => {
    const server = await startServer(buildDeps({}, { ...testEnv, DONATIONS_ENABLED: 'false' }));
    close = server.close;

    const response = await postJson(`${server.url}/one-time`, '{}');
    expect(response.status).toBe(503);
    const body = await readJson(response);
    expect(body.error.code).toBe('donations_disabled');
    expect(body.error.message).toContain('Überweisung');
  });

  it('beantwortet HEAD nicht, damit kein Aufruf ohne Body Stripe erreicht', async () => {
    const server = await startServer(buildDeps());
    close = server.close;
    expect((await fetch(`${server.url}/config`, { method: 'HEAD' })).status).toBe(404);
    expect((await fetch(`${server.url}/monthly`, { method: 'HEAD' })).status).toBe(404);
  });

  it('läuft ohne jede Konfiguration im ausgeschalteten Zustand', async () => {
    const server = await startServer(buildDeps({}, {}));
    close = server.close;

    expect((await readJson(await fetch(`${server.url}/config`))).enabled).toBe(false);
    expect((await postJson(`${server.url}/one-time`, '{}')).status).toBe(503);
    // Without a webhook secret there is no webhook endpoint.
    expect((await postJson(`${server.url}/stripe-webhook`, '{}')).status).toBe(404);
  });

  it('begrenzt Zahlungsversuche auf 30 je 10 Minuten', async () => {
    const server = await startServer(buildDeps());
    close = server.close;

    const statuses: number[] = [];
    for (let i = 0; i < 30; i += 1) {
      statuses.push((await postJson(`${server.url}/one-time`, '{}')).status);
    }
    expect(statuses.every((status) => status !== 429)).toBe(true);
    const limited = await postJson(`${server.url}/one-time`, '{}');
    expect(limited.status).toBe(429);
    expect((await readJson(limited)).error.code).toBe('rate_limited');
  });

  it('zählt das Rate-Limit je Client hinter genau einem Proxy (X-Forwarded-For)', async () => {
    const server = await startServer(buildDeps({ rateLimit: { windowMs: 60_000, limit: 2 } }));
    close = server.close;
    const from = (ip: string) => postJson(`${server.url}/one-time`, '{}', { 'x-forwarded-for': ip });

    expect((await from('203.0.113.1')).status).toBe(400);
    expect((await from('203.0.113.1')).status).toBe(400);
    expect((await from('203.0.113.1')).status).toBe(429);
    // Another client behind the same ingress has its own counter.
    expect((await from('203.0.113.2')).status).toBe(400);
    // A spoofed entry before the real client is ignored: only the last hop counts.
    expect((await from('198.51.100.9, 203.0.113.1')).status).toBe(429);
  });

  it('beantwortet ungültiges JSON und zu große Bodies mit 400 invalid_request', async () => {
    const server = await startServer(buildDeps());
    close = server.close;

    const broken = await postJson(`${server.url}/one-time`, '{kaputt');
    expect(broken.status).toBe(400);
    expect((await readJson(broken)).error.code).toBe('invalid_request');

    const huge = await postJson(`${server.url}/one-time`, JSON.stringify({ pad: 'x'.repeat(20_000) }));
    expect(huge.status).toBe(400);
    expect((await readJson(huge)).error.code).toBe('invalid_request');
  });

  it('lehnt bei abgeschalteten Dauerspenden nur das Anlegen ab, Einzelspenden und Verwalten bleiben', async () => {
    const server = await startServer(buildDeps({}, { ...testEnv, DONATION_MONTHLY_ENABLED: 'false' }));
    close = server.close;

    expect((await postJson(`${server.url}/monthly`, '{}')).status).toBe(503);
    expect((await postJson(`${server.url}/one-time`, '{}')).status).toBe(400);
    // 401: reachable, only the donor key is missing.
    expect((await fetch(`${server.url}/monthly`, { method: 'DELETE' })).status).toBe(401);
  });

  it('begrenzt auch Verwaltungsaufrufe', async () => {
    const server = await startServer(buildDeps());
    close = server.close;

    const statuses: number[] = [];
    for (let i = 0; i < 61; i += 1) statuses.push((await fetch(`${server.url}/monthly`)).status);
    expect(statuses.slice(0, 60).every((status) => status === 401)).toBe(true);
    expect(statuses[60]).toBe(429);
  });

  it('beantwortet unbekannte Pfade mit 404', async () => {
    const server = await startServer(buildDeps());
    close = server.close;

    for (const [method, path] of [
      ['GET', '/gibt-es-nicht'],
      ['PUT', '/monthly'],
      ['GET', '/monthly/portal-session'],
    ]) {
      const response = await fetch(`${server.url}${path}`, { method });
      expect(response.status, `${method} ${path}`).toBe(404);
      expect((await readJson(response)).error.code).toBe('invalid_request');
    }
  });

  it('meldet Liveness und Readiness ohne Präfix, Readiness fällt beim Herunterfahren', async () => {
    const server = await startServer(buildDeps());
    close = server.close;

    expect((await fetch(`${server.origin}/healthz`)).status).toBe(200);
    expect((await fetch(`${server.origin}/readyz`)).status).toBe(200);
    server.setReady(false);
    expect((await fetch(`${server.origin}/readyz`)).status).toBe(503);
    expect((await fetch(`${server.origin}/healthz`)).status).toBe(200);
  });
});

describe('hashClientKey', () => {
  it('speichert keine IP im Klartext und rotiert den Salt täglich', () => {
    const today = new Date('2026-11-19T10:00:00Z');
    const tomorrow = new Date('2026-11-20T10:00:00Z');
    const key = hashClientKey('203.0.113.7', today);

    expect(key).toMatch(/^[0-9a-f]{64}$/);
    expect(key).not.toContain('203.0.113.7');
    expect(hashClientKey('203.0.113.7', today)).toBe(key);
    expect(hashClientKey('203.0.113.8', today)).not.toBe(key);
    expect(hashClientKey('203.0.113.7', tomorrow)).not.toBe(key);
  });
});

describe('normalizeClientIp', () => {
  it.each([
    ['203.0.113.7', '203.0.113.7'],
    ['::ffff:203.0.113.7', '203.0.113.7'],
    ['2001:db8:1234:5678::1', '2001:db8:1234:5600::/56'],
    ['2001:db8:1234:56ff:aaaa:bbbb:cccc:dddd', '2001:db8:1234:5600::/56'],
    ['::1', '0:0:0:0::/56'],
    [undefined, 'unknown'],
    ['kein-ip', 'unknown'],
  ])('%s → %s', (input, expected) => {
    expect(normalizeClientIp(input)).toBe(expected);
  });
});
