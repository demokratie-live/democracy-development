const env = process.env;

export const CRON_SEND_QUED_PUSHS_LIMIT = env.CRON_SEND_QUED_PUSHS_LIMIT
  ? parseInt(env.CRON_SEND_QUED_PUSHS_LIMIT, 10)
  : 1000;

/** Pushes older than this are dropped instead of sent (e.g. a backlog after downtime). */
export const PUSH_MAX_AGE_HOURS = env.PUSH_MAX_AGE_HOURS ? parseInt(env.PUSH_MAX_AGE_HOURS, 10) : 24;

/** iOS tokens go to Apple directly (token auth with a .p8 key). Without these, iOS pushes fail without touching tokens. */
export const APNS = {
  key: env.APPLE_APN_KEY?.replace(/\\n/gm, '\n'),
  keyId: env.APPLE_APN_KEY_ID,
  teamId: env.APPLE_TEAMID,
  /** Bundle ID of the app variant this environment serves. */
  topic: env.APN_TOPIC,
  /** TestFlight and App Store builds use the production gateway; only development builds use the sandbox. */
  production: env.APNS_PRODUCTION !== 'false',
};

export const FCM = {
  clientEmail: env.SERVICE_ACCOUNT_CLIENT_EMAIL,
  privateKey: env.SERVICE_ACCOUNT_PRIVATE_KEY?.replace(/\\n/gm, '\n'),
  projectId: env.SERVICE_ACCOUNT_PROJECT_ID,
};
