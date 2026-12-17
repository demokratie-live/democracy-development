import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { graphql } from 'graphql';
import { buildSchema } from '../index';

const REMOVE = `mutation {
  removeProcedureVoteResults(procedureId: "330036") {
    procedureId
    customData { voteResults { yes no abstination } voteResultsRemovedAt }
  }
}`;

type Doc = {
  procedureId: string;
  history: unknown[];
  customData: Record<string, unknown>;
};

const ENTERED = {
  yes: 479,
  no: 149,
  abstination: 0,
  decisionText: 'Wer stimmt für die Überweisung? …',
  votingDocument: 'mainDocument',
  votingRecommendation: true,
  partyVotes: [{ party: 'Union', main: 'YES', deviants: { yes: 0, no: 0, abstination: 0 } }],
};

// one procedure in memory; applies the operators the resolver sends
const setup = (
  headers: Record<string, string>,
  customData: Record<string, unknown> = { voteResults: structuredClone(ENTERED) },
  polls: { webId: string; procedureId: string | null }[] = [],
) => {
  const doc: Doc = { procedureId: '330036', history: [], customData };
  const ProcedureModel = {
    doc,
    findOne: vi.fn(async () => structuredClone(doc)),
    updateOne: vi.fn(
      async (
        _filter: object,
        update: {
          $unset: Record<string, 1>;
          $set: Record<string, unknown>;
          $push: Record<string, unknown>;
        },
      ) => {
        if ('customData.voteResults' in update.$unset) delete doc.customData.voteResults;
        doc.customData.voteResultsRemovedAt = update.$set['customData.voteResultsRemovedAt'];
        const removed = (doc.customData.removedVoteResults as unknown[]) ?? [];
        doc.customData.removedVoteResults = [
          ...removed,
          update.$push['customData.removedVoteResults'],
        ];
        return { matchedCount: 1, modifiedCount: 1 };
      },
    ),
  };
  const NamedPollModel = {
    findOne: vi.fn(
      async ({ procedureId }: { procedureId: string }) =>
        polls.find((p) => p.procedureId === procedureId) ?? null,
    ),
  };
  return {
    contextValue: { req: { headers }, ProcedureModel, NamedPollModel },
    ProcedureModel,
    doc,
  };
};
const run = (contextValue: object) =>
  graphql({ schema: buildSchema(), source: REMOVE, contextValue });

const AUTH = { 'bio-auth-token': 'test-token' };

describe('removeProcedureVoteResults', () => {
  const originalEnvToken = process.env.BIO_EDIT_TOKEN;
  beforeAll(() => {
    process.env.BIO_EDIT_TOKEN = 'test-token';
  });
  afterAll(() => {
    process.env.BIO_EDIT_TOKEN = originalEnvToken;
  });

  it('rejects without token', async () => {
    const { contextValue, ProcedureModel } = setup({});
    const result = await run(contextValue);
    expect(result.errors?.[0]?.message).toBe('You do not have enough permissions!');
    expect(ProcedureModel.updateOne).not.toHaveBeenCalled();
  });

  it('removes the result, marks the removal and keeps a copy', async () => {
    const { contextValue, doc } = setup(AUTH);
    const result = await run(contextValue);
    expect(result.errors).toBeUndefined();
    const data = result.data?.removeProcedureVoteResults as {
      customData: { voteResults: unknown; voteResultsRemovedAt: unknown };
    };
    expect(data.customData.voteResults).toBeNull();
    expect(data.customData.voteResultsRemovedAt).toBeTruthy();
    expect(doc.customData.voteResults).toBeUndefined();
    expect(doc.customData.removedVoteResults).toEqual([
      { ...ENTERED, removedAt: doc.customData.voteResultsRemovedAt },
    ]);
  });

  it('refuses a procedure without result', async () => {
    const { contextValue, ProcedureModel } = setup(AUTH, { voteResults: { partyVotes: [] } });
    const result = await run(contextValue);
    expect(result.errors?.[0]?.message).toBe('Vorgang 330036 hat kein Ergebnis');
    expect(ProcedureModel.updateOne).not.toHaveBeenCalled();
  });

  it('refuses a result from a named poll assigned by hand', async () => {
    const { contextValue, ProcedureModel } = setup(AUTH, {
      voteResults: structuredClone(ENTERED),
      namedPoll: { webId: '912' },
    });
    const result = await run(contextValue);
    expect(result.errors?.[0]?.message).toMatch(/namentlichen Abstimmung 912/);
    expect(ProcedureModel.updateOne).not.toHaveBeenCalled();
  });

  it('refuses a result from a named poll the import matched', async () => {
    const { contextValue, ProcedureModel } = setup(AUTH, undefined, [
      { webId: '913', procedureId: '330036' },
    ]);
    const result = await run(contextValue);
    expect(result.errors?.[0]?.message).toMatch(/namentlichen Abstimmung 913/);
    expect(ProcedureModel.updateOne).not.toHaveBeenCalled();
  });

  it('reports an unknown procedure', async () => {
    const { contextValue, ProcedureModel } = setup(AUTH);
    ProcedureModel.findOne.mockResolvedValueOnce(null as never);
    const result = await run(contextValue);
    expect(result.errors?.[0]?.message).toBe('Vorgang 330036 nicht gefunden');
  });
});
