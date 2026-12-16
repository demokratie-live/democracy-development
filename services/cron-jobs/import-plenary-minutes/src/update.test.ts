import { describe, expect, it } from 'vitest';

import { toUpdate } from './update';

const item = {
  period: 21,
  meeting: 89,
  date: new Date('2026-07-09T00:00:00Z'),
  xml: 'https://dserver.bundestag.de/btp/21/21089.xml',
};

describe('toUpdate', () => {
  it('sets the final XML from open data', () => {
    expect(toUpdate(item, 'https://www.bundestag.de/resource/blob/1194568/21089.xml')).toEqual({
      $set: { period: 21, meeting: 89, date: item.date, xml: 'https://www.bundestag.de/resource/blob/1194568/21089.xml' },
    });
  });

  it('uses the DIP URL only for new minutes', () => {
    expect(toUpdate(item)).toEqual({
      $set: { period: 21, meeting: 89, date: item.date },
      $setOnInsert: { xml: 'https://dserver.bundestag.de/btp/21/21089.xml' },
    });
  });
});
