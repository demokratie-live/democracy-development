import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { graphql } from 'graphql';
import { buildSchema } from '../index';

const FIELDS = 'procedureId namedVote customData { namedVoteRemovedAt namedPoll { webId } }';
const REMOVE = `mutation { removeProcedureNamedVote(procedureId: "319803") { ${FIELDS} } }`;
const RESTORE = `mutation { restoreProcedureNamedVote(procedureId: "319803") { ${FIELDS} } }`;
const ASSIGN = `mutation { setProcedureNamedPoll(procedureId: "319803", webId: "993") { ${FIELDS} } }`;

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

// DIP lists a named vote for 319803 (one that found the Bundestag without quorum)
const NAMED_HISTORY = [
  {
    decision: [{ tenor: 'Feststellung der Beschlussunfähigkeit', type: 'Namentliche Abstimmung' }],
  },
];

const setup = (headers: Record<string, string>, customData: Doc = {}) => {
  const ProcedureModel = collection([
    {
      procedureId: '319803',
      history: NAMED_HISTORY,
      customData: { voteResults: {}, ...customData },
    },
  ]);
  const NamedPollModel = collection([{ webId: '993', procedureId: null }]);
  return { contextValue: { req: { headers }, ProcedureModel, NamedPollModel }, ProcedureModel };
};
const run = async (source: string, contextValue: object) => {
  const result = await graphql({ schema: buildSchema(), source, contextValue });
  return { errors: result.errors, data: Object.values(result.data ?? {})[0] as Doc | null };
};

const AUTH = { 'bio-auth-token': 'test-token' };

describe('removeProcedureNamedVote / restoreProcedureNamedVote', () => {
  const originalEnvToken = process.env.BIO_EDIT_TOKEN;
  beforeAll(() => {
    process.env.BIO_EDIT_TOKEN = 'test-token';
  });
  afterAll(() => {
    process.env.BIO_EDIT_TOKEN = originalEnvToken;
  });

  it('rejects without token', async () => {
    const ctx = setup({});
    const { errors } = await run(REMOVE, ctx.contextValue);
    expect(errors?.[0]?.message).toBe('You do not have enough permissions!');
    expect(ctx.ProcedureModel.updateOne).not.toHaveBeenCalled();
  });

  it('makes a procedure DIP lists as named an ordinary vote, and back on restore', async () => {
    const ctx = setup(AUTH);

    const removed = await run(REMOVE, ctx.contextValue);
    expect(removed.errors).toBeUndefined();
    expect(removed.data?.namedVote).toBe(false);
    expect((removed.data?.customData as Doc).namedVoteRemovedAt).toBeTruthy();

    const restored = await run(RESTORE, ctx.contextValue);
    expect(restored.errors).toBeUndefined();
    expect(restored.data?.namedVote).toBe(true);
    expect((restored.data?.customData as Doc).namedVoteRemovedAt).toBeNull();
  });

  it('keeps the first removal date when removed again', async () => {
    const at = new Date('2026-12-01T10:00:00.000Z');
    const ctx = setup(AUTH, { namedVoteRemovedAt: at });
    const { errors, data } = await run(REMOVE, ctx.contextValue);
    expect(errors).toBeUndefined();
    expect(data?.namedVote).toBe(false);
    expect(ctx.ProcedureModel.updateOne).not.toHaveBeenCalled();
  });

  it('refuses while a named poll is assigned', async () => {
    const ctx = setup(AUTH, { namedPoll: { webId: '993' } });
    const { errors } = await run(REMOVE, ctx.contextValue);
    expect(errors?.[0]?.message).toBe(
      'Vorgang 319803 ist Abstimmung 993 zugeordnet. Bitte zuerst die Zuordnung entfernen.',
    );
    expect(ctx.ProcedureModel.updateOne).not.toHaveBeenCalled();
  });

  it('lifts the removal when a named poll is assigned', async () => {
    const ctx = setup(AUTH, { namedVoteRemovedAt: new Date('2026-12-01T10:00:00.000Z') });
    const { errors, data } = await run(ASSIGN, ctx.contextValue);
    expect(errors).toBeUndefined();
    expect(data?.namedVote).toBe(true);
    expect(data?.customData).toMatchObject({
      namedVoteRemovedAt: null,
      namedPoll: { webId: '993' },
    });
  });

  it('answers with an error for an unknown procedure', async () => {
    const ctx = setup(AUTH);
    const { errors } = await run(REMOVE.replace('319803', '1'), ctx.contextValue);
    expect(errors?.[0]?.message).toBe('Vorgang 1 nicht gefunden');
  });
});
