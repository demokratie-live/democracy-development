/** What the app needs to open the right screen. Nothing else leaves the server besides title and text. */
type PushData = { category: string; procedureId?: string };

export type QueuedPush = {
  category: string;
  title: string;
  message: string;
  procedureIds: string[];
  token: string;
  os: string;
};

/** Android channel the app creates before it asks for permission. */
const ANDROID_CHANNEL_ID = 'default';

export const pushData = ({ category, procedureIds }: Pick<QueuedPush, 'category' | 'procedureIds'>): PushData =>
  // A bulk push (conference week) lists many procedures; the app opens the week instead.
  procedureIds.length === 1 ? { category, procedureId: procedureIds[0] } : { category };

/**
 * FCM message for Android. expo-notifications reads the app data from the `body` key as a JSON
 * string, both in the foreground and when the user taps a notification the system displayed.
 */
export const fcmMessage = (push: QueuedPush) => ({
  token: push.token,
  notification: { title: push.title, body: push.message },
  data: { body: JSON.stringify(pushData(push)) },
  android: {
    priority: 'high' as const,
    notification: { channelId: ANDROID_CHANNEL_ID },
  },
});

/**
 * APNs payload for iOS. expo-notifications passes `userInfo.body` of a remote notification to the
 * app as `content.data`, so the app data goes under `body`.
 */
export const apnsPayload = (push: QueuedPush) => ({
  aps: { alert: { title: push.title, body: push.message }, sound: 'default' },
  body: pushData(push),
});
