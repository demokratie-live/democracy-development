import { describe, it, expect } from 'vitest';
import {
  extractProcedureIdsFromSession,
  groupProcedureIdsByDate,
  inVoteDateOrder,
  onlyAfterClearedVoteDates,
} from './update-vote-dates';
import type { IConferenceWeekDetail, ISession } from '@democracy-deutschland/bundestagio-common';

describe('extractProcedureIdsFromSession', () => {
  it('should extract unique procedure IDs from vote topics', () => {
    const session = {
      tops: [
        {
          topic: [
            {
              isVote: true,
              procedureIds: ['proc-1', 'proc-2'],
            },
            {
              isVote: true,
              procedureIds: ['proc-3'],
            },
          ],
        },
      ],
    } as unknown as ISession;

    const result = extractProcedureIdsFromSession(session);

    expect(result).toEqual(['proc-1', 'proc-2', 'proc-3']);
  });

  it('should remove duplicate procedure IDs', () => {
    const session = {
      tops: [
        {
          topic: [
            {
              isVote: true,
              procedureIds: ['proc-1', 'proc-2'],
            },
          ],
        },
        {
          topic: [
            {
              isVote: true,
              procedureIds: ['proc-2', 'proc-3'],
            },
          ],
        },
      ],
    } as unknown as ISession;
    const result = extractProcedureIdsFromSession(session);

    expect(result).toEqual(['proc-1', 'proc-2', 'proc-3']);
  });

  it('should ignore topics that are not marked as votes', () => {
    const session = {
      tops: [
        {
          topic: [
            {
              isVote: false,
              procedureIds: ['proc-1'],
            },
            {
              isVote: true,
              procedureIds: ['proc-2'],
            },
          ],
        },
      ],
    } as unknown as ISession;
    const result = extractProcedureIdsFromSession(session);

    expect(result).toEqual(['proc-2']);
  });

  it('should ignore topics without procedureIds', () => {
    const session = {
      tops: [
        {
          topic: [
            {
              isVote: true,
              procedureIds: undefined,
            },
            {
              isVote: true,
              procedureIds: ['proc-1'],
            },
          ],
        },
      ],
    } as unknown as ISession;
    const result = extractProcedureIdsFromSession(session);

    expect(result).toEqual(['proc-1']);
  });

  it('should handle empty session with no tops', () => {
    const session = {
      tops: [],
    } as unknown as ISession;
    const result = extractProcedureIdsFromSession(session);

    expect(result).toEqual([]);
  });

  it('should handle session with undefined tops', () => {
    const session = {} as unknown as ISession;

    const result = extractProcedureIdsFromSession(session);

    expect(result).toEqual([]);
  });

  it('should handle tops with empty topic arrays', () => {
    const session = {
      tops: [
        {
          topic: [],
        },
      ],
    } as unknown as ISession;
    const result = extractProcedureIdsFromSession(session);

    expect(result).toEqual([]);
  });

  it('should handle non-array procedureIds gracefully', () => {
    const session = {
      tops: [
        {
          topic: [
            {
              isVote: true,
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              procedureIds: 'not-an-array' as any,
            },
            {
              isVote: true,
              procedureIds: ['proc-1'],
            },
          ],
        },
      ],
    } as unknown as ISession;
    const result = extractProcedureIdsFromSession(session);

    expect(result).toEqual(['proc-1']);
  });
});

describe('groupProcedureIdsByDate', () => {
  it('should group procedure IDs by date', () => {
    const weeks = [
      {
        thisWeek: 42,
        thisYear: 2024,
        sessions: [
          {
            date: '2024-10-15',
            session: 'Session 1',
            tops: [
              {
                topic: [
                  {
                    isVote: true,
                    procedureIds: ['proc-1', 'proc-2'],
                  },
                ],
              },
            ],
          },
          {
            date: '2024-10-16',
            session: 'Session 2',
            tops: [
              {
                topic: [
                  {
                    isVote: true,
                    procedureIds: ['proc-3'],
                  },
                ],
              },
            ],
          },
        ],
      },
    ] as unknown as IConferenceWeekDetail[];
    const result = groupProcedureIdsByDate(weeks);

    expect(result.size).toBe(2);
    expect(result.get('2024-10-15')).toEqual({
      date: new Date('2024-10-15'),
      procedureIds: ['proc-1', 'proc-2'],
      weekInfo: '42/2024',
      sessionInfo: 'Session 1',
    });
    expect(result.get('2024-10-16')).toEqual({
      date: new Date('2024-10-16'),
      procedureIds: ['proc-3'],
      weekInfo: '42/2024',
      sessionInfo: 'Session 2',
    });
  });

  it('should merge procedure IDs from sessions with the same date', () => {
    const weeks = [
      {
        thisWeek: 42,
        thisYear: 2024,
        sessions: [
          {
            date: '2024-10-15',
            session: 'Session 1',
            tops: [
              {
                topic: [
                  {
                    isVote: true,
                    procedureIds: ['proc-1'],
                  },
                ],
              },
            ],
          },
          {
            date: '2024-10-15',
            session: 'Session 2',
            tops: [
              {
                topic: [
                  {
                    isVote: true,
                    procedureIds: ['proc-2'],
                  },
                ],
              },
            ],
          },
        ],
      },
    ] as unknown as IConferenceWeekDetail[];
    const result = groupProcedureIdsByDate(weeks);

    expect(result.size).toBe(1);
    expect(result.get('2024-10-15')?.procedureIds).toEqual(['proc-1', 'proc-2']);
  });

  it('should remove duplicates when merging same-date sessions', () => {
    const weeks = [
      {
        thisWeek: 42,
        thisYear: 2024,
        sessions: [
          {
            date: '2024-10-15',
            session: 'Session 1',
            tops: [
              {
                topic: [
                  {
                    isVote: true,
                    procedureIds: ['proc-1', 'proc-2'],
                  },
                ],
              },
            ],
          },
          {
            date: '2024-10-15',
            session: 'Session 2',
            tops: [
              {
                topic: [
                  {
                    isVote: true,
                    procedureIds: ['proc-2', 'proc-3'],
                  },
                ],
              },
            ],
          },
        ],
      },
    ] as unknown as IConferenceWeekDetail[];
    const result = groupProcedureIdsByDate(weeks);

    expect(result.size).toBe(1);
    expect(result.get('2024-10-15')?.procedureIds).toEqual(['proc-1', 'proc-2', 'proc-3']);
  });

  it('should skip sessions without dates', () => {
    const weeks = [
      {
        thisWeek: 42,
        thisYear: 2024,
        sessions: [
          {
            date: undefined,
            session: 'Session 1',
            tops: [
              {
                topic: [
                  {
                    isVote: true,
                    procedureIds: ['proc-1'],
                  },
                ],
              },
            ],
          },
          {
            date: '2024-10-15',
            session: 'Session 2',
            tops: [
              {
                topic: [
                  {
                    isVote: true,
                    procedureIds: ['proc-2'],
                  },
                ],
              },
            ],
          },
        ],
      },
    ] as unknown as IConferenceWeekDetail[];
    const result = groupProcedureIdsByDate(weeks);

    expect(result.size).toBe(1);
    expect(result.get('2024-10-15')?.procedureIds).toEqual(['proc-2']);
  });

  it('should skip sessions with no procedure IDs', () => {
    const weeks = [
      {
        thisWeek: 42,
        thisYear: 2024,
        sessions: [
          {
            date: '2024-10-15',
            session: 'Session 1',
            tops: [
              {
                topic: [
                  {
                    isVote: false,
                    procedureIds: ['proc-1'],
                  },
                ],
              },
            ],
          },
        ],
      },
    ] as unknown as IConferenceWeekDetail[];
    const result = groupProcedureIdsByDate(weeks);

    expect(result.size).toBe(0);
  });

  it('should handle empty weeks array', () => {
    const weeks = [] as unknown as IConferenceWeekDetail[];

    const result = groupProcedureIdsByDate(weeks);

    expect(result.size).toBe(0);
  });

  it('should handle weeks with empty sessions', () => {
    const weeks = [
      {
        thisWeek: 42,
        thisYear: 2024,
        sessions: [],
      },
    ] as unknown as IConferenceWeekDetail[];
    const result = groupProcedureIdsByDate(weeks);

    expect(result.size).toBe(0);
  });

  it('should handle missing session info gracefully', () => {
    const weeks = [
      {
        thisWeek: 42,
        thisYear: 2024,
        sessions: [
          {
            date: '2024-10-15',
            session: undefined,
            tops: [
              {
                topic: [
                  {
                    isVote: true,
                    procedureIds: ['proc-1'],
                  },
                ],
              },
            ],
          },
        ],
      },
    ] as unknown as IConferenceWeekDetail[];
    const result = groupProcedureIdsByDate(weeks);

    expect(result.size).toBe(1);
    expect(result.get('2024-10-15')?.sessionInfo).toBe('unknown');
  });

  it('should group procedures from multiple weeks with same date', () => {
    const weeks = [
      {
        thisWeek: 42,
        thisYear: 2024,
        sessions: [
          {
            date: '2024-10-15',
            session: 'Session 1',
            tops: [
              {
                topic: [
                  {
                    isVote: true,
                    procedureIds: ['proc-1'],
                  },
                ],
              },
            ],
          },
        ],
      },
      {
        thisWeek: 43,
        thisYear: 2024,
        sessions: [
          {
            date: '2024-10-15',
            session: 'Session A',
            tops: [
              {
                topic: [
                  {
                    isVote: true,
                    procedureIds: ['proc-2'],
                  },
                ],
              },
            ],
          },
        ],
      },
    ] as unknown as IConferenceWeekDetail[];
    const result = groupProcedureIdsByDate(weeks);

    expect(result.size).toBe(1);
    expect(result.get('2024-10-15')?.procedureIds).toEqual(['proc-1', 'proc-2']);
  });
});

describe('onlyAfterClearedVoteDates', () => {
  // the filter is a MongoDB query; this evaluates `$not: { $gt }` the way MongoDB does for an array field
  const passes = (cleared: Date[] | null | undefined, voteDate: Date) => {
    const rule = onlyAfterClearedVoteDates(voteDate)['customData.clearedVoteDates'].$not.$gt;
    return !(cleared ?? []).some((date) => date.getTime() > rule.getTime());
  };

  it('sets the vote date when none was removed by hand', () => {
    expect(passes(undefined, new Date('2026-11-06'))).toBe(true);
    expect(passes(null, new Date('2026-11-06'))).toBe(true);
    expect(passes([], new Date('2026-11-06'))).toBe(true);
  });

  it('never sets a removed date or an earlier one again', () => {
    const cleared = [new Date('2026-11-06T00:00:00.000Z')];
    expect(passes(cleared, new Date('2026-11-06T00:00:00.000Z'))).toBe(false);
    expect(passes(cleared, new Date('2026-11-05T00:00:00.000Z'))).toBe(false);
    // the same day written with a time zone offset
    expect(passes([new Date('2026-11-05T23:00:00.000Z')], new Date('2026-11-06T00:00:00.000Z'))).toBe(false);
  });

  it('sets a date only after every removed one', () => {
    const cleared = [new Date('2026-11-06T00:00:00.000Z'), new Date('2026-11-26T00:00:00.000Z')];
    expect(passes(cleared, new Date('2026-11-12T00:00:00.000Z'))).toBe(false);
    expect(passes(cleared, new Date('2026-11-27T00:00:00.000Z'))).toBe(true);
  });
});

describe('inVoteDateOrder', () => {
  it('writes the latest date last, so it wins for a procedure in several sessions', () => {
    const groups = new Map([
      ['2026-11-26', 'week 48'],
      ['2026-11-06', 'week 45'],
      ['2026-11-12', 'week 46'],
    ]);
    expect(inVoteDateOrder(groups).map(([key]) => key)).toEqual(['2026-11-06', '2026-11-12', '2026-11-26']);
  });
});

describe('onlyAfterClearedVoteDates against the real Procedure schema', () => {
  // mongoose drops filter paths the schema does not know (strictQuery); then the filter would match everything
  it('keeps its condition when mongoose casts it', async () => {
    const { ProcedureModel } = await import('@democracy-deutschland/bundestagio-common');
    const filter = onlyAfterClearedVoteDates(new Date('2026-11-27T00:00:00.000Z'));
    const casted = ProcedureModel.find(filter).cast(ProcedureModel);
    expect(casted).toEqual({
      'customData.clearedVoteDates': { $not: { $gt: new Date('2026-11-26T00:00:00.000Z') } },
    });
  });
});
