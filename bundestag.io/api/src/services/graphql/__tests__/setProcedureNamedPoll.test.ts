import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { graphql } from 'graphql';
import { buildSchema } from '../index';

const SET = (webId: string | null) => `
  mutation {
    setProcedureNamedPoll(procedureId: "322910", webId: ${
      webId === null ? 'null' : JSON.stringify(webId)
    }) {
      procedureId
      namedVote
      customData { namedPoll { webId } }
    }
  }
`;

type Stored = { procedureId: string; history: unknown[]; customData: Record<string, unknown> };

const createContext = (
  headers: Record<string, string>,
  { stored, owner }: { stored?: Stored; owner?: Stored | null } = {},
) => {
  let procedure: Stored = stored ?? {
    procedureId: '322910',
    history: [],
    customData: { voteResults: {} },
  };
  const ProcedureModel = {
    // the conflict check asks for another procedure holding the poll
    findOne: vi.fn(async (query: Record<string, unknown>) =>
      'customData.namedPoll.webId' in query ? owner ?? null : procedure,
    ),
    updateOne: vi.fn(
      async (_filter: unknown, update: { $set?: Record<string, unknown>; $unset?: object }) => {
        const namedPoll = update.$set?.['customData.namedPoll'];
        procedure = {
          ...procedure,
          customData: { ...procedure.customData, namedPoll: update.$unset ? undefined : namedPoll },
        };
        return {};
      },
    ),
  };
  const NamedPollModel = {
    updateOne: vi.fn(async () => ({})),
    updateMany: vi.fn(async () => ({})),
  };
  return {
    contextValue: { req: { headers }, ProcedureModel, NamedPollModel },
    ProcedureModel,
    NamedPollModel,
  };
};

const AUTH = { 'bio-auth-token': 'test-token' };

describe('setProcedureNamedPoll', () => {
  const originalEnvToken = process.env.BIO_EDIT_TOKEN;
  beforeAll(() => {
    process.env.BIO_EDIT_TOKEN = 'test-token';
  });
  afterAll(() => {
    process.env.BIO_EDIT_TOKEN = originalEnvToken;
  });

  it('rejects without token', async () => {
    const { contextValue, ProcedureModel } = createContext({});
    const result = await graphql({ schema: buildSchema(), source: SET('993'), contextValue });
    expect(result.errors?.[0]?.message).toBe('You do not have enough permissions!');
    expect(ProcedureModel.updateOne).not.toHaveBeenCalled();
  });

  it('assigns the poll, makes the procedure a named vote and moves the poll link', async () => {
    const { contextValue, ProcedureModel, NamedPollModel } = createContext(AUTH);
    const result = await graphql({
      schema: buildSchema(),
      source: SET('https://www.bundestag.de/parlament/plenum/abstimmung/abstimmung?id=993'),
      contextValue,
    });

    expect(result.errors).toBeUndefined();
    expect(result.data?.setProcedureNamedPoll).toEqual({
      procedureId: '322910',
      namedVote: true,
      customData: { namedPoll: { webId: '993' } },
    });
    expect(ProcedureModel.updateOne).toHaveBeenCalledWith(
      { procedureId: '322910' },
      { $set: { 'customData.namedPoll': { webId: '993', setAt: expect.any(Date) } } },
    );
    expect(NamedPollModel.updateMany).toHaveBeenCalledWith(
      { procedureId: '322910', webId: { $ne: '993' } },
      { $set: { procedureId: null } },
    );
    expect(NamedPollModel.updateOne).toHaveBeenCalledWith(
      { webId: '993' },
      { $set: { procedureId: '322910' } },
    );
  });

  it('refuses a poll that belongs to another procedure', async () => {
    const { contextValue, ProcedureModel } = createContext(AUTH, {
      owner: { procedureId: '111', history: [], customData: {} },
    });
    const result = await graphql({ schema: buildSchema(), source: SET('993'), contextValue });
    expect(result.errors?.[0]?.message).toBe('Abstimmung 993 ist schon Vorgang 111 zugeordnet');
    expect(ProcedureModel.updateOne).not.toHaveBeenCalled();
  });

  it('refuses input that is no poll id', async () => {
    const { contextValue, ProcedureModel } = createContext(AUTH);
    const result = await graphql({ schema: buildSchema(), source: SET('21/652'), contextValue });
    expect(result.errors?.[0]?.message).toMatch(/keine ID einer namentlichen Abstimmung/);
    expect(ProcedureModel.updateOne).not.toHaveBeenCalled();
  });

  it('removes the assignment and releases the poll', async () => {
    const { contextValue, ProcedureModel, NamedPollModel } = createContext(AUTH, {
      stored: {
        procedureId: '322910',
        history: [],
        customData: { voteResults: {}, namedPoll: { webId: '993', setAt: new Date() } },
      },
    });
    const result = await graphql({ schema: buildSchema(), source: SET(null), contextValue });

    expect(result.errors).toBeUndefined();
    expect(result.data?.setProcedureNamedPoll).toEqual({
      procedureId: '322910',
      namedVote: false,
      customData: { namedPoll: null },
    });
    expect(ProcedureModel.updateOne).toHaveBeenCalledWith(
      { procedureId: '322910' },
      { $unset: { 'customData.namedPoll': 1 } },
    );
    expect(NamedPollModel.updateOne).toHaveBeenCalledWith(
      { webId: '993', procedureId: '322910' },
      { $set: { procedureId: null } },
    );
  });
});
