import { PlenaryMinutesItem } from './types';

export const toUpdate = (item: PlenaryMinutesItem, finalXml?: string) => {
  const { xml, ...rest } = item;
  // the final XML from open data wins; the DIP URL is only a placeholder
  // until it is published and must not overwrite it
  return finalXml ? { $set: { ...rest, xml: finalXml } } : { $set: rest, $setOnInsert: { xml } };
};
