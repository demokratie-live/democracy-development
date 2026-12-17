import { APNS, CRON_SEND_QUED_PUSHS_LIMIT, FCM, PUSH_MAX_AGE_HOURS } from './config';
import {
  setCronStart,
  setCronSuccess,
  PushNotificationModel,
  DeviceModel,
  mongoConnect,
} from '@democracy-deutschland/democracy-common';
import admin from 'firebase-admin';
import apn from '@parse/node-apn';
import { apnsPayload, fcmMessage, QueuedPush } from './payload';
import { Provider } from './errors';
import { Queued, sendQueued } from './send';

class SendError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

const fcmApp =
  FCM.clientEmail && FCM.privateKey && FCM.projectId
    ? admin.initializeApp({
        credential: admin.credential.cert({
          clientEmail: FCM.clientEmail,
          privateKey: FCM.privateKey,
          projectId: FCM.projectId,
        }),
      })
    : null;

const apnsProvider =
  APNS.key && APNS.keyId && APNS.teamId && APNS.topic
    ? new apn.Provider({
        token: { key: APNS.key, keyId: APNS.keyId, teamId: APNS.teamId },
        production: APNS.production,
      })
    : null;

const sendApns = async (push: QueuedPush) => {
  if (!apnsProvider || !APNS.topic) throw new SendError('apns/not-configured');
  const note = new apn.Notification();
  note.rawPayload = apnsPayload(push);
  note.topic = APNS.topic;
  note.pushType = 'alert';
  note.priority = 10;
  note.expiry = Math.floor(Date.now() / 1000) + 12 * 3600;
  const { failed } = await apnsProvider.send(note, push.token);
  if (failed.length > 0) {
    const [failure] = failed;
    throw new SendError(failure.response?.reason ?? (failure.status ? `apns/${failure.status}` : 'apns/network'));
  }
};

const sendFcm = async (push: QueuedPush) => {
  if (!fcmApp) throw new SendError('fcm/not-configured');
  await admin.messaging(fcmApp).send(fcmMessage(push));
};

const send = (provider: Provider, push: QueuedPush) => (provider === 'apns' ? sendApns(push) : sendFcm(push));

const start = async () => {
  const CRON_NAME = 'sendQueuedPushs';
  const startDate = new Date();
  await setCronStart({ name: CRON_NAME, startDate });

  // Never send a backlog: anything not sent within PUSH_MAX_AGE_HOURS is dropped.
  const cutoff = new Date(Date.now() - PUSH_MAX_AGE_HOURS * 3600 * 1000);
  const stale = await PushNotificationModel.deleteMany({ sent: false, time: { $lt: cutoff } });

  const stats = await sendQueued({
    due: async () => {
      const docs = await PushNotificationModel.find({ sent: false, time: { $gte: cutoff, $lte: new Date() } })
        .sort({ time: 1 })
        .limit(CRON_SEND_QUED_PUSHS_LIMIT);
      return docs.map(
        (doc): Queued => ({
          id: String(doc._id),
          category: doc.category,
          title: doc.title,
          message: doc.message,
          procedureIds: doc.procedureIds,
          token: doc.token,
          os: doc.os,
        }),
      );
    },
    send,
    markSent: async (id, failure) => {
      await PushNotificationModel.updateOne({ _id: id }, { $set: { sent: true, ...(failure && { failure }) } });
    },
    removeTokens: async (tokens) => {
      await DeviceModel.updateMany(
        { 'pushTokens.token': { $in: tokens } },
        { $pull: { pushTokens: { token: { $in: tokens } } } },
      );
      await PushNotificationModel.deleteMany({ token: { $in: tokens } });
    },
    removeLegacy: async (entries) => {
      for (const { token, os } of entries) {
        await DeviceModel.updateMany(
          { pushTokens: { $elemMatch: { token, os } } },
          { $pull: { pushTokens: { token, os } } },
        );
        await PushNotificationModel.deleteMany({ token, os });
      }
    },
  });

  // Counts and error codes only: no tokens, no titles.
  console.info(
    `[PUSH] sent ${stats.sent}, dropped stale ${stale.deletedCount ?? 0}, removed tokens ${stats.removedTokens}, failed`,
    stats.failed,
  );

  await setCronSuccess({ name: CRON_NAME, successStartDate: startDate });
};

(async () => {
  try {
    await mongoConnect();
    await start();
    await apnsProvider?.shutdown();
    process.exit(0);
  } catch (error) {
    console.error('[PUSH] run failed:', error instanceof Error ? error.name : 'unknown');
    process.exit(1);
  }
})();
