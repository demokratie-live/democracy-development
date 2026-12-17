import {
  DeviceModel,
  ProcedureModel,
  Device,
  PushNotificationModel,
  PUSH_TYPE,
  PUSH_CATEGORY,
} from "../models";

export const queuePushs = async ({
  type,
  category,
  title,
  message,
  procedureIds,
  tokens,
  time = new Date(),
}: {
  type: string;
  category: string;
  title: string;
  message: string;
  procedureIds: string[];
  tokens: Device["pushTokens"];
  time?: Date;
}) => {
  // One push per token, even if a token is listed twice
  const unique = tokens.filter(({ token }, index) => tokens.findIndex((t) => t.token === token) === index);
  const docs = unique.map(({ token, os }) => {
    return {
      type,
      category,
      title,
      message,
      procedureIds,
      token,
      os,
      time,
    };
  });

  await PushNotificationModel.insertMany(docs);

  return true;
};

export const queuePushsOutcome = async (procedureId: string) => {
  /*
  Offizielles Ergebnis zur Abstimmung
  Lorem Ipsum Titel
  (Glocke, nicht limitiert, alle)

  One title for everyone: the push passes through Apple and Google, and a separate title for
  "Deiner Abstimmung" would tell them who voted.
  */

  // find procedure
  const procedure = await ProcedureModel.findOne({ procedureId });

  // Check if we found the procedure
  if (!procedure) {
    console.error(`[PUSH] Unknown Procedure ${procedureId}`);
    return;
  }
  // Find Devices
  const devices = await DeviceModel.find({
    "notificationSettings.enabled": true,
    "notificationSettings.outcomePushs": true,
    "notificationSettings.procedures": procedure._id,
    pushTokens: { $gt: [] },
  });

  for (const device of devices) {
    await queuePushs({
      type: PUSH_TYPE.PROCEDURE,
      category: PUSH_CATEGORY.OUTCOME,
      title: "Offizielles Ergebnis zur Abstimmung",
      message: procedure.title,
      procedureIds: [procedureId],
      tokens: device.pushTokens,
    });
  }
};
