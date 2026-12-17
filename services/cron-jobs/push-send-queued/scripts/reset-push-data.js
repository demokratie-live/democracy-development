/**
 * One-time reset before push goes live again (see ../README.md, "Neustart").
 *
 * Push used to be opt-out and has not been sent since March 2025. This removes everything from that
 * time, so that only devices whose users switch push on in the new app version get pushes:
 * - every stored push token (old FCM tokens, iOS tokens stored as "fcm"),
 * - the whole push queue (unsent backlog included),
 * - all notification switches and followed procedures (the bell), back to "off".
 *
 * Dry run (reads only):  mongosh "$DB_URL" --quiet --file scripts/reset-push-data.js
 * Apply:                 APPLY=1 mongosh "$DB_URL" --quiet --file scripts/reset-push-data.js
 */
/* global db, print, process */
const apply = process.env.APPLY === '1';

const anySwitchOn = {
  $or: [
    { 'notificationSettings.enabled': true },
    { 'notificationSettings.conferenceWeekPushs': true },
    { 'notificationSettings.voteConferenceWeekPushs': true },
    { 'notificationSettings.voteTOP100Pushs': true },
    { 'notificationSettings.outcomePushs': true },
    { 'notificationSettings.procedures.0': { $exists: true } },
  ],
};

print(`devices with push tokens:         ${db.devices.countDocuments({ 'pushTokens.0': { $exists: true } })}`);
print(`devices with a switch or a bell:  ${db.devices.countDocuments(anySwitchOn)}`);
print(`push queue entries:               ${db.pushnotifications.countDocuments({})}`);

if (!apply) {
  print('Dry run, nothing changed. Run again with APPLY=1.');
} else {
  const queue = db.pushnotifications.deleteMany({});
  const devices = db.devices.updateMany(
    { $or: [{ 'pushTokens.0': { $exists: true } }, anySwitchOn.$or].flat() },
    {
      $set: {
        pushTokens: [],
        'notificationSettings.enabled': false,
        'notificationSettings.newVote': false,
        'notificationSettings.newPreperation': false,
        'notificationSettings.conferenceWeekPushs': false,
        'notificationSettings.voteConferenceWeekPushs': false,
        'notificationSettings.voteTOP100Pushs': false,
        'notificationSettings.outcomePushs': false,
        'notificationSettings.procedures': [],
      },
    },
  );
  print(`deleted queue entries: ${queue.deletedCount}, reset devices: ${devices.modifiedCount}`);
}
