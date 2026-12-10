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
      customData { namedPoll { webId } voteResults { yes } }
    }
  }
`;

type Doc = Record<string, unknown> & { procedureId?: string | null; webId?: string };

// a small in-memory collection that evaluates the queries the resolver sends
const get = (doc: Doc, path: string) =>
  path
    .split('.')
    .reduce<unknown>((value, key) => (value as Record<string, unknown> | undefined)?.[key], doc);
const matches = (doc: Doc, query: Record<string, unknown>) =>
  Object.entries(query).every(([path, cond]) => {
    const value = get(doc, path) ?? null;
    if (cond && typeof cond === 'object' && '$ne' in cond)
      return value !== (cond as { $ne: unknown }).$ne;
    return value === cond;
  });
const setPath = (doc: Doc, path: string, value: unknown) => {
  const keys = path.split('.');
  let target = doc as Record<string, unknown>;
  keys.slice(0, -1).forEach((key) => {
    target[key] = { ...((target[key] as object) ?? {}) };
    target = target[key] as Record<string, unknown>;
  });
  if (value === undefined) delete target[keys.at(-1)!];
  else target[keys.at(-1)!] = value;
};
const collection = (docs: Doc[]) => ({
  docs,
  findOne: vi.fn(
    async (query: Record<string, unknown>) => docs.find((d) => matches(d, query)) ?? null,
  ),
  updateOne: vi.fn(
    async (query: Record<string, unknown>, update: { $set?: object; $unset?: object }) => {
      const doc = docs.find((d) => matches(d, query));
      if (!doc) return {};
      Object.entries(update.$set ?? {}).forEach(([path, value]) => setPath(doc, path, value));
      Object.keys(update.$unset ?? {}).forEach((path) => setPath(doc, path, undefined));
      return {};
    },
  ),
  // the old mongoose API the vote result mutations still use
  get update() {
    return this.updateOne;
  },
  updateMany: vi.fn(async (query: Record<string, unknown>, update: { $set?: object }) => {
    docs
      .filter((d) => matches(d, query))
      .forEach((doc) =>
        Object.entries(update.$set ?? {}).forEach(([path, value]) => setPath(doc, path, value)),
      );
    return {};
  }),
});

const setup = (
  headers: Record<string, string>,
  { procedures = [] as Doc[], polls = [] as Doc[] } = {},
) => {
  const ProcedureModel = collection([
    { procedureId: '322910', history: [], customData: { voteResults: { yes: 0 } } },
    ...procedures,
  ]);
  const NamedPollModel = collection([{ webId: '993', procedureId: null }, ...polls]);
  return {
    contextValue: { req: { headers }, ProcedureModel, NamedPollModel },
    ProcedureModel,
    NamedPollModel,
  };
};
const run = (source: string, contextValue: object) =>
  graphql({ schema: buildSchema(), source, contextValue });
const procedure = (ctx: ReturnType<typeof setup>, id = '322910') =>
  ctx.ProcedureModel.docs.find((d) => d.procedureId === id) as Doc;
const poll = (ctx: ReturnType<typeof setup>, webId: string) =>
  ctx.NamedPollModel.docs.find((d) => d.webId === webId);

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
    const ctx = setup({});
    const result = await run(SET('993'), ctx.contextValue);
    expect(result.errors?.[0]?.message).toBe('You do not have enough permissions!');
    expect(ctx.ProcedureModel.updateOne).not.toHaveBeenCalled();
  });

  it('assigns the poll, makes the procedure a named vote and moves the poll link', async () => {
    const ctx = setup(AUTH, { polls: [{ webId: '500', procedureId: '322910' }] });
    const result = await run(
      SET('https://www.bundestag.de/parlament/plenum/abstimmung/abstimmung?id=993'),
      ctx.contextValue,
    );

    expect(result.errors).toBeUndefined();
    expect(result.data?.setProcedureNamedPoll).toMatchObject({
      namedVote: true,
      customData: { namedPoll: { webId: '993' } },
    });
    expect(poll(ctx, '993')?.procedureId).toBe('322910');
    // a poll the import had matched to this procedure before is released
    expect(poll(ctx, '500')?.procedureId).toBeNull();
  });

  it('refuses a poll that was never imported', async () => {
    const ctx = setup(AUTH);
    const result = await run(SET('99999'), ctx.contextValue);
    expect(result.errors?.[0]?.message).toMatch(/Abstimmung 99999 ist nicht importiert/);
    expect(ctx.ProcedureModel.updateOne).not.toHaveBeenCalled();
  });

  it('refuses a poll assigned by hand to another procedure', async () => {
    const ctx = setup(AUTH, {
      procedures: [{ procedureId: '111', customData: { namedPoll: { webId: '993' } } }],
    });
    const result = await run(SET('993'), ctx.contextValue);
    expect(result.errors?.[0]?.message).toBe('Abstimmung 993 ist schon Vorgang 111 zugeordnet');
    expect(ctx.ProcedureModel.updateOne).not.toHaveBeenCalled();
  });

  it('refuses a poll the import matched to another procedure', async () => {
    const ctx = setup(AUTH, { polls: [{ webId: '1045', procedureId: '338341' }] });
    const result = await run(SET('1045'), ctx.contextValue);
    expect(result.errors?.[0]?.message).toBe('Abstimmung 1045 ist schon Vorgang 338341 zugeordnet');
    expect(poll(ctx, '1045')?.procedureId).toBe('338341');
  });

  it('refuses a second poll; the first has to be removed', async () => {
    const ctx = setup(AUTH, { polls: [{ webId: '1048', procedureId: null }] });
    await run(SET('993'), ctx.contextValue);
    const result = await run(SET('1048'), ctx.contextValue);
    expect(result.errors?.[0]?.message).toMatch(/schon Abstimmung 993 zugeordnet/);
    expect(poll(ctx, '1048')?.procedureId).toBeNull();
  });

  it('leaves the same assignment untouched', async () => {
    const ctx = setup(AUTH);
    await run(SET('993'), ctx.contextValue);
    const setAt = (procedure(ctx).customData as { namedPoll: { setAt: Date } }).namedPoll.setAt;
    ctx.ProcedureModel.updateOne.mockClear();
    await run(SET('993'), ctx.contextValue);
    expect(ctx.ProcedureModel.updateOne).not.toHaveBeenCalled();
    expect((procedure(ctx).customData as { namedPoll: { setAt: Date } }).namedPoll.setAt).toBe(
      setAt,
    );
  });

  it('refuses input that is no poll id', async () => {
    const ctx = setup(AUTH);
    const result = await run(SET('21/652'), ctx.contextValue);
    expect(result.errors?.[0]?.message).toMatch(/keine ID einer namentlichen Abstimmung/);
  });

  it('removes the assignment, the results taken from the poll and releases the poll', async () => {
    const ctx = setup(AUTH, {
      procedures: [],
      polls: [],
    });
    Object.assign(procedure(ctx), {
      customData: {
        voteResults: { yes: 133 },
        namedPoll: { webId: '993', importedAt: new Date() },
      },
    });
    poll(ctx, '993')!.procedureId = '322910';

    const result = await run(SET(null), ctx.contextValue);
    expect(result.errors).toBeUndefined();
    expect(result.data?.setProcedureNamedPoll).toMatchObject({
      namedVote: false,
      customData: { voteResults: null },
    });
    expect(poll(ctx, '993')?.procedureId).toBeNull();
  });

  it('keeps hand-entered results when the poll was not imported yet', async () => {
    const ctx = setup(AUTH);
    Object.assign(procedure(ctx), {
      customData: { voteResults: { yes: 328 }, namedPoll: { webId: '993' } },
    });
    const result = await run(SET(null), ctx.contextValue);
    expect(result.data?.setProcedureNamedPoll).toMatchObject({
      customData: { voteResults: { yes: 328 } },
    });
  });

  const FLIP = (toggleDecision: boolean) =>
    `mutation { saveProcedurenamedPollCustomData(procedureId: "322910", toggleDecision: ${toggleDecision}) { procedureId customData { namedPoll { swap } } } }`;

  it('stores "Ergebnis umdrehen" with the assignment and sets both direction fields', async () => {
    const ctx = setup(AUTH);
    Object.assign(procedure(ctx), {
      customData: {
        voteResults: { yes: 440, votingDocument: 'mainDocument', votingRecommendation: false },
        namedPoll: { webId: '993', importedAt: new Date() },
      },
    });
    const flipped = await run(FLIP(false), ctx.contextValue);
    expect(flipped.data?.saveProcedurenamedPollCustomData).toMatchObject({
      customData: { namedPoll: { swap: true } },
    });
    expect(procedure(ctx).customData).toMatchObject({
      voteResults: { yes: 440, votingDocument: 'recommendedDecision', votingRecommendation: false },
      namedPoll: { webId: '993', swap: true },
    });
    await run(FLIP(true), ctx.contextValue);
    expect(procedure(ctx).customData).toMatchObject({
      voteResults: { yes: 440, votingDocument: 'mainDocument', votingRecommendation: true },
      namedPoll: { webId: '993', swap: false },
    });
  });

  it('stores the choice before the first import without making up results', async () => {
    const ctx = setup(AUTH);
    Object.assign(procedure(ctx), { customData: { namedPoll: { webId: '993' } } });
    const result = await run(FLIP(false), ctx.contextValue);
    expect(result.errors).toBeUndefined();
    expect(procedure(ctx).customData).toEqual({ namedPoll: { webId: '993', swap: true } });
  });

  it('a new assignment starts without the choice made for the old one', async () => {
    const ctx = setup(AUTH);
    Object.assign(procedure(ctx), { customData: { namedPoll: { webId: '993', swap: true } } });
    await run(SET(null), ctx.contextValue);
    await run(SET('993'), ctx.contextValue);
    expect((procedure(ctx).customData as { namedPoll: object }).namedPoll).not.toHaveProperty(
      'swap',
    );
  });

  it('keeps the old behaviour for a poll the import matched itself', async () => {
    const ctx = setup(AUTH);
    Object.assign(procedure(ctx), {
      customData: {
        voteResults: { yes: 440, votingDocument: 'mainDocument', votingRecommendation: true },
      },
    });
    await run(FLIP(false), ctx.contextValue);
    expect(procedure(ctx).customData).toEqual({
      voteResults: { yes: 440, votingDocument: 'mainDocument', votingRecommendation: false },
    });
  });
});
