import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { graphql } from 'graphql';
import { buildSchema } from '../index';

const CLEAR = `mutation { clearProcedureVoteDate(procedureId: "340627") { procedureId voteDate customData { clearedVoteDate } } }`;
const RESTORE = `mutation { restoreProcedureVoteDate(procedureId: "340627") { procedureId voteDate customData { clearedVoteDate } } }`;

type Stored = {
  procedureId: string;
  history: unknown[];
  voteDate?: Date | null;
  customData: Record<string, unknown>;
};

const createContext = (headers: Record<string, string>, stored: Partial<Stored> = {}) => {
  let procedure: Stored = {
    procedureId: '340627',
    history: [],
    customData: { voteResults: {} },
    ...stored,
  };
  const ProcedureModel = {
    findOne: vi.fn(async () => procedure),
    updateOne: vi.fn(
      async (
        _filter: unknown,
        update: { $set?: Record<string, unknown>; $unset?: Record<string, 1> },
      ) => {
        const next = { ...procedure, customData: { ...procedure.customData } };
        Object.keys(update.$unset ?? {}).forEach((path) => {
          if (path === 'voteDate') next.voteDate = null;
          if (path === 'customData.clearedVoteDate') delete next.customData.clearedVoteDate;
        });
        Object.entries(update.$set ?? {}).forEach(([path, value]) => {
          if (path === 'voteDate') next.voteDate = value as Date;
          if (path === 'customData.clearedVoteDate') next.customData.clearedVoteDate = value;
        });
        procedure = next;
        return {};
      },
    ),
  };
  return { contextValue: { req: { headers }, ProcedureModel }, ProcedureModel };
};

const AUTH = { 'bio-auth-token': 'test-token' };
const NOV_6 = new Date('2026-11-06T00:00:00.000Z');

describe('vote date removed by hand', () => {
  const originalEnvToken = process.env.BIO_EDIT_TOKEN;
  beforeAll(() => {
    process.env.BIO_EDIT_TOKEN = 'test-token';
  });
  afterAll(() => {
    process.env.BIO_EDIT_TOKEN = originalEnvToken;
  });

  it('rejects without token', async () => {
    const { contextValue, ProcedureModel } = createContext({}, { voteDate: NOV_6 });
    const result = await graphql({ schema: buildSchema(), source: CLEAR, contextValue });
    expect(result.errors?.[0]?.message).toBe('You do not have enough permissions!');
    expect(ProcedureModel.updateOne).not.toHaveBeenCalled();
  });

  it('removes the vote date and remembers it as blocked', async () => {
    const { contextValue, ProcedureModel } = createContext(AUTH, { voteDate: NOV_6 });
    const result = await graphql({ schema: buildSchema(), source: CLEAR, contextValue });

    expect(result.errors).toBeUndefined();
    expect(ProcedureModel.updateOne).toHaveBeenCalledWith(
      { procedureId: '340627' },
      { $unset: { voteDate: 1 }, $set: { 'customData.clearedVoteDate': NOV_6 } },
    );
    expect(result.data?.clearProcedureVoteDate).toMatchObject({ voteDate: null });
  });

  it('keeps the later of two removed dates', async () => {
    const later = new Date('2026-11-26T00:00:00.000Z');
    const { contextValue, ProcedureModel } = createContext(AUTH, {
      voteDate: NOV_6,
      customData: { clearedVoteDate: later },
    });
    await graphql({ schema: buildSchema(), source: CLEAR, contextValue });
    expect(ProcedureModel.updateOne.mock.calls[0][1]).toEqual({
      $unset: { voteDate: 1 },
      $set: { 'customData.clearedVoteDate': later },
    });
  });

  it('refuses a procedure without vote date', async () => {
    const { contextValue, ProcedureModel } = createContext(AUTH, { voteDate: null });
    const result = await graphql({ schema: buildSchema(), source: CLEAR, contextValue });
    expect(result.errors?.[0]?.message).toBe('Vorgang 340627 hat kein Abstimmungsdatum');
    expect(ProcedureModel.updateOne).not.toHaveBeenCalled();
  });

  it('restores the removed date when no other is set', async () => {
    const { contextValue, ProcedureModel } = createContext(AUTH, {
      voteDate: null,
      customData: { clearedVoteDate: NOV_6 },
    });
    const result = await graphql({ schema: buildSchema(), source: RESTORE, contextValue });
    expect(result.errors).toBeUndefined();
    expect(ProcedureModel.updateOne).toHaveBeenCalledWith(
      { procedureId: '340627' },
      { $unset: { 'customData.clearedVoteDate': 1 }, $set: { voteDate: NOV_6 } },
    );
  });

  it('keeps a later date the import set in the meantime', async () => {
    const later = new Date('2026-11-26T00:00:00.000Z');
    const { contextValue, ProcedureModel } = createContext(AUTH, {
      voteDate: later,
      customData: { clearedVoteDate: NOV_6 },
    });
    await graphql({ schema: buildSchema(), source: RESTORE, contextValue });
    expect(ProcedureModel.updateOne.mock.calls[0][1]).toEqual({
      $unset: { 'customData.clearedVoteDate': 1 },
    });
  });

  it('refuses to restore when nothing was removed', async () => {
    const { contextValue } = createContext(AUTH, { voteDate: NOV_6 });
    const result = await graphql({ schema: buildSchema(), source: RESTORE, contextValue });
    expect(result.errors?.[0]?.message).toBe('Vorgang 340627 hat kein gelöschtes Abstimmungsdatum');
  });
});
