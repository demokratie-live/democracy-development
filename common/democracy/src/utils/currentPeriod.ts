import { ProcedureModel } from "../models";

/** The newest legislative period that has procedures, instead of a number fixed in code. */
export const getCurrentPeriod = async (): Promise<number | undefined> => {
  const latest = await ProcedureModel.findOne({}, { period: 1 }).sort({ period: -1 });
  return latest?.period;
};
