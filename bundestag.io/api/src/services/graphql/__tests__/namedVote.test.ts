import { describe, expect, it, vi } from 'vitest';
import { graphql } from 'graphql';
import { buildSchema } from '../index';

const QUERY = '{ procedure(procedureId: "319803") { namedVote } }';

const decision = (tenor: string, type: string | null) => ({ tenor, type, comment: null });

const namedVote = async (history: object[], customData: object = {}) => {
  const ProcedureModel = {
    findOne: vi.fn(async () => ({ procedureId: '319803', history, customData })),
  };
  const result = await graphql({
    schema: buildSchema(),
    source: QUERY,
    contextValue: { req: { headers: {} }, ProcedureModel },
  });
  expect(result.errors).toBeUndefined();
  return (result.data?.procedure as { namedVote: boolean }).namedVote;
};

describe('Procedure.namedVote', () => {
  it('is true for a named vote in the history', async () => {
    expect(
      await namedVote([{ decision: [decision('Annahme der Vorlage', 'Namentliche Abstimmung')] }]),
    ).toBe(true);
  });

  it('ignores a named vote on an amendment', async () => {
    expect(
      await namedVote([
        { decision: [decision('Ablehnung des Änderungsantrags', 'Namentliche Abstimmung')] },
      ]),
    ).toBe(false);
  });

  it('ignores a named vote that ended without quorum', async () => {
    // 319803: named vote on 29.01.2025 without quorum, adopted by show of hands on 31.01.2025
    expect(
      await namedVote([
        {
          decision: [decision('Feststellung der Beschlussunfähigkeit', 'Namentliche Abstimmung')],
        },
        { decision: [decision('Annahme der Vorlage', null)] },
      ]),
    ).toBe(false);
  });

  it('still counts a later named vote after one without quorum', async () => {
    expect(
      await namedVote([
        {
          decision: [decision('Feststellung der Beschlussunfähigkeit', 'Namentliche Abstimmung')],
        },
        { decision: [decision('Annahme der Vorlage', 'Namentliche Abstimmung')] },
      ]),
    ).toBe(true);
  });

  it('is true when a named poll is assigned by hand', async () => {
    expect(await namedVote([], { namedPoll: { webId: '993' } })).toBe(true);
  });
});
