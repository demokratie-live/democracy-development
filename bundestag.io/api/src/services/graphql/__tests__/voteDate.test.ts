import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { graphql } from 'graphql';
import { buildSchema } from '../index';

const FIELDS = 'procedureId voteDate customData { clearedVoteDates }';
const CLEAR = `mutation { clearProcedureVoteDate(procedureId: "340627") { ${FIELDS} } }`;
const RESTORE = `mutation { restoreProcedureVoteDate(procedureId: "340627") { ${FIELDS} } }`;

type Procedure = {
  procedureId: string;
  history: unknown[];
  voteDate?: Date | null;
  customData: { voteResults?: object; clearedVoteDates?: Date[] };
};

const same = (a: unknown, b: unknown) =>
  a instanceof Date && b instanceof Date
    ? a.getTime() === b.getTime()
    : (a ?? null) === (b ?? null);

// one procedure in memory; evaluates the filters and operators the resolver sends
const setup = (headers: Record<string, string>, start: Partial<Procedure> = {}) => {
  const doc: Procedure = {
    procedureId: '340627',
    history: [],
    customData: { voteResults: {} },
    ...start,
  };
  const ProcedureModel = {
    doc,
    findOne: vi.fn(async () => structuredClone(doc)),
    updateOne: vi.fn(
      async (
        filter: Record<string, unknown>,
        update: {
          $set?: Record<string, Date>;
          $unset?: object;
          $addToSet?: object;
          $pull?: object;
        },
      ) => {
        const matches = Object.entries(filter).every(([key, value]) =>
          same(doc[key as keyof Procedure], value),
        );
        if (!matches) return { matchedCount: 0, modifiedCount: 0 };
        if (update.$unset && 'voteDate' in update.$unset) doc.voteDate = null;
        if (update.$set?.voteDate) doc.voteDate = update.$set.voteDate;
        const list = doc.customData.clearedVoteDates ?? [];
        const added = update.$addToSet?.['customData.clearedVoteDates'];
        if (added && !list.some((d) => same(d, added))) list.push(added);
        const pulled = update.$pull?.['customData.clearedVoteDates'];
        doc.customData.clearedVoteDates = pulled ? list.filter((d) => !same(d, pulled)) : list;
        return { matchedCount: 1, modifiedCount: 1 };
      },
    ),
  };
  return { contextValue: { req: { headers }, ProcedureModel }, ProcedureModel, doc };
};
const run = (source: string, contextValue: object) =>
  graphql({ schema: buildSchema(), source, contextValue });

const AUTH = { 'bio-auth-token': 'test-token' };
const NOV_6 = new Date('2026-11-06T00:00:00.000Z');
const NOV_26 = new Date('2026-11-26T00:00:00.000Z');

describe('vote date removed by hand', () => {
  const originalEnvToken = process.env.BIO_EDIT_TOKEN;
  beforeAll(() => {
    process.env.BIO_EDIT_TOKEN = 'test-token';
  });
  afterAll(() => {
    process.env.BIO_EDIT_TOKEN = originalEnvToken;
  });

  it('rejects without token', async () => {
    const { contextValue, ProcedureModel } = setup({}, { voteDate: NOV_6 });
    const result = await run(CLEAR, contextValue);
    expect(result.errors?.[0]?.message).toBe('You do not have enough permissions!');
    expect(ProcedureModel.updateOne).not.toHaveBeenCalled();
  });

  it('removes the vote date and remembers it as blocked', async () => {
    const { contextValue, doc } = setup(AUTH, { voteDate: NOV_6 });
    const result = await run(CLEAR, contextValue);
    expect(result.errors).toBeUndefined();
    expect(doc.voteDate).toBeNull();
    expect(doc.customData.clearedVoteDates).toEqual([NOV_6]);
  });

  it('removed, later date set, removed again, undone: the first wrong date stays blocked', async () => {
    const { contextValue, doc } = setup(AUTH, { voteDate: NOV_6 });
    await run(CLEAR, contextValue);
    doc.voteDate = NOV_26; // the import sets a later date
    await run(CLEAR, contextValue);
    expect(doc.customData.clearedVoteDates).toEqual([NOV_6, NOV_26]);

    const result = await run(RESTORE, contextValue);
    expect(result.errors).toBeUndefined();
    expect(doc.voteDate).toEqual(NOV_26);
    expect(doc.customData.clearedVoteDates).toEqual([NOV_6]);
  });

  it('refuses to undo while the procedure has a vote date', async () => {
    const { contextValue, doc } = setup(AUTH, {
      voteDate: NOV_26,
      customData: { clearedVoteDates: [NOV_6] },
    });
    const result = await run(RESTORE, contextValue);
    expect(result.errors?.[0]?.message).toMatch(/hat inzwischen ein Abstimmungsdatum/);
    expect(doc.voteDate).toEqual(NOV_26);
    expect(doc.customData.clearedVoteDates).toEqual([NOV_6]);
  });

  it('does not remove a date the import set after the page was loaded', async () => {
    const { contextValue, ProcedureModel, doc } = setup(AUTH, { voteDate: NOV_26 });
    // the resolver still reads the old date
    ProcedureModel.findOne.mockResolvedValueOnce({ ...structuredClone(doc), voteDate: NOV_6 });
    const result = await run(CLEAR, contextValue);
    expect(result.errors?.[0]?.message).toBe(
      'Das Abstimmungsdatum hat sich inzwischen geändert. Bitte neu laden.',
    );
    expect(doc.voteDate).toEqual(NOV_26);
  });

  it('refuses a procedure without vote date', async () => {
    const { contextValue, ProcedureModel } = setup(AUTH, { voteDate: null });
    const result = await run(CLEAR, contextValue);
    expect(result.errors?.[0]?.message).toBe('Vorgang 340627 hat kein Abstimmungsdatum');
    expect(ProcedureModel.updateOne).not.toHaveBeenCalled();
  });

  it('refuses to undo when nothing was removed', async () => {
    const { contextValue } = setup(AUTH, { voteDate: null });
    const result = await run(RESTORE, contextValue);
    expect(result.errors?.[0]?.message).toBe('Vorgang 340627 hat kein gelöschtes Abstimmungsdatum');
  });
});
