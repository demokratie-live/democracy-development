import { describe, expect, it, vi } from 'vitest';
import { providerFor, Queued, sendQueued } from '../src/send';
import { errorCode, tokenVerdict } from '../src/errors';
import { apnsPayload, fcmMessage, pushData } from '../src/payload';

const push = (id: string, token: string, os = 'ios', procedureIds = ['123']): Queued => ({
  id,
  category: 'outcome',
  title: 'Offizielles Ergebnis zur Abstimmung',
  message: 'Gesetz zu X',
  procedureIds,
  token,
  os,
});

const fail = (code: string) => Object.assign(new Error(code), { code });

const run = (queue: Queued[], send: (provider: string, p: Queued) => Promise<void>) => {
  const marked: Array<[string, string | undefined]> = [];
  const removed: string[][] = [];
  const removedLegacy: Array<Array<{ token: string; os: string }>> = [];
  const stats = sendQueued({
    due: async () => queue,
    send: send as never,
    markSent: async (id, failure) => {
      marked.push([id, failure]);
    },
    removeTokens: async (tokens) => {
      removed.push(tokens);
    },
    removeLegacy: async (entries) => {
      removedLegacy.push(entries);
    },
  });
  return stats.then((s) => ({ stats: s, marked, removed, removedLegacy }));
};

describe('payload', () => {
  it('carries only category and procedure id as app data', () => {
    expect(pushData({ category: 'outcome', procedureIds: ['1'] })).toEqual({ category: 'outcome', procedureId: '1' });
    expect(pushData({ category: 'conferenceWeek', procedureIds: ['1', '2'] })).toEqual({ category: 'conferenceWeek' });
  });

  it('puts the app data where expo-notifications reads it', () => {
    const p = push('1', 'a');
    expect(JSON.parse(fcmMessage(p).data.body)).toEqual({ category: 'outcome', procedureId: '123' });
    expect(fcmMessage(p).android.notification.channelId).toBe('default');
    expect(apnsPayload(p)).toEqual({
      aps: { alert: { title: p.title, body: p.message }, sound: 'default' },
      body: { category: 'outcome', procedureId: '123' },
    });
  });
});

describe('errors', () => {
  it('classifies provider answers', () => {
    expect(tokenVerdict('apns', 'Unregistered')).toBe('gone');
    expect(tokenVerdict('apns', 'BadDeviceToken')).toBe('suspect');
    expect(tokenVerdict('apns', 'TooManyRequests')).toBe('keep');
    expect(tokenVerdict('fcm', 'messaging/registration-token-not-registered')).toBe('gone');
    expect(tokenVerdict('fcm', 'messaging/invalid-registration-token')).toBe('suspect');
    expect(tokenVerdict('fcm', 'messaging/mismatched-credential')).toBe('keep');
  });

  it('reduces errors to a code', () => {
    expect(errorCode(fail('x/y'))).toBe('x/y');
    expect(errorCode({ reason: 'Unregistered' })).toBe('Unregistered');
    expect(errorCode('token abc')).toBe('unknown');
  });

  it('routes ios tokens to APNs, android tokens to FCM and nothing else', () => {
    expect(providerFor('ios')).toBe('apns');
    expect(providerFor('android')).toBe('fcm');
    expect(providerFor('fcm')).toBeNull();
  });
});

describe('sendQueued', () => {
  it('never sends tokens stored by old installations and removes only those entries', async () => {
    const send = vi.fn(async () => undefined);
    // The same iOS token, once stored by an old installation as `fcm`, once registered again as `ios`
    const { stats, marked, removed, removedLegacy } = await run(
      [push('1', 'same', 'fcm'), push('2', 'same', 'ios'), push('3', 'new', 'android')],
      send,
    );
    expect(send).toHaveBeenCalledTimes(2);
    expect(send).toHaveBeenCalledWith('apns', expect.objectContaining({ token: 'same', os: 'ios' }));
    expect(send).toHaveBeenCalledWith('fcm', expect.objectContaining({ token: 'new' }));
    expect(stats).toEqual({ sent: 2, failed: { 'legacy-token': 1 }, removedTokens: 1 });
    expect(marked).toEqual([
      ['1', 'legacy-token'],
      ['2', undefined],
      ['3', undefined],
    ]);
    expect(removed).toEqual([]);
    expect(removedLegacy).toEqual([[{ token: 'same', os: 'fcm' }]]);
  });

  it('marks every push as handled and removes tokens the provider reports as gone', async () => {
    const send = vi.fn(async (_provider: string, p: Queued) => {
      if (p.token === 'dead') throw fail('Unregistered');
    });
    const { stats, marked, removed } = await run([push('1', 'ok'), push('2', 'dead'), push('3', 'dead')], send);
    expect(stats).toEqual({ sent: 1, failed: { Unregistered: 1 }, removedTokens: 1 });
    expect(marked).toEqual([
      ['1', undefined],
      ['2', 'Unregistered'],
      ['3', 'token-removed'],
    ]);
    expect(send).toHaveBeenCalledTimes(2);
    expect(removed).toEqual([['dead']]);
  });

  it('keeps "bad token" tokens when the provider accepted nothing in this run (likely a configuration error)', async () => {
    const send = vi.fn(async () => {
      throw fail('BadDeviceToken');
    });
    const { stats, removed } = await run([push('1', 'a'), push('2', 'b')], send);
    expect(stats.removedTokens).toBe(0);
    expect(removed).toEqual([]);
  });

  it('removes "bad token" tokens once the same provider accepted another push', async () => {
    const send = vi.fn(async (_provider: string, p: Queued) => {
      if (p.token === 'bad') throw fail('BadDeviceToken');
    });
    const { removed } = await run([push('1', 'bad'), push('2', 'good')], send);
    expect(removed).toEqual([['bad']]);
  });

  it('does not count an accepted push of the other provider', async () => {
    const send = vi.fn(async (provider: string) => {
      if (provider === 'apns') throw fail('BadDeviceToken');
    });
    const { removed } = await run([push('1', 'ios-token', 'ios'), push('2', 'android-token', 'android')], send);
    expect(removed).toEqual([]);
  });

  it('keeps tokens on configuration and network errors', async () => {
    const send = vi.fn(async () => {
      throw fail('apns/not-configured');
    });
    const { stats, removed } = await run([push('1', 'a')], send);
    expect(stats.failed).toEqual({ 'apns/not-configured': 1 });
    expect(removed).toEqual([]);
  });
});
