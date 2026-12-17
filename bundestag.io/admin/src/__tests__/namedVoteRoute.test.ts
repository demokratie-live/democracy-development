// @vitest-environment node
import { getServerSession } from 'next-auth';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import namedVote from '../pages/api/procedures/named-vote';
import { REMOVE_NAMED_VOTE, RESTORE_NAMED_VOTE } from '../graphql/mutations/namedVote';

const mutate = vi.fn();

vi.mock('next-auth', () => ({ getServerSession: vi.fn() }));
vi.mock('../pages/api/auth/[...nextauth]', () => ({ authOptions: {} }));
vi.mock('../lib/apolloClient', () => ({ getApolloClient: () => ({ mutate }) }));

const session = vi.mocked(getServerSession);

const response = () => {
  const res = { status: vi.fn(), send: vi.fn(), end: vi.fn() };
  res.status.mockReturnValue(res);
  res.send.mockReturnValue(res);
  return res;
};

describe('POST /api/procedures/named-vote', () => {
  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    mutate.mockReset();
    mutate.mockResolvedValue({});
    session.mockResolvedValue({ user: { name: 'test' } });
  });

  it('answers 401 without a session', async () => {
    session.mockResolvedValue(null);
    const res = response();
    await namedVote({ body: { procedureId: '319803', action: 'remove' } }, res);
    expect(res.status).toHaveBeenCalledWith(401);
    expect(mutate).not.toHaveBeenCalled();
  });

  it('answers 400 for an unknown action', async () => {
    const res = response();
    await namedVote({ body: { procedureId: '319803', action: 'drop' } }, res);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(mutate).not.toHaveBeenCalled();
  });

  it.each([
    ['remove', REMOVE_NAMED_VOTE],
    ['restore', RESTORE_NAMED_VOTE],
  ])('%s calls its mutation', async (action, mutation) => {
    const res = response();
    await namedVote({ body: { procedureId: '319803', action } }, res);
    expect(mutate.mock.calls[0][0]).toMatchObject({ mutation, variables: { procedureId: '319803' } });
    expect(res.end).toHaveBeenCalledTimes(1);
  });

  it('answers once with the GraphQL error', async () => {
    mutate.mockRejectedValue({
      graphQLErrors: [
        { message: 'Vorgang 319803 ist Abstimmung 993 zugeordnet. Bitte zuerst die Zuordnung entfernen.' },
      ],
    });
    const res = response();
    await namedVote({ body: { procedureId: '319803', action: 'remove' } }, res);
    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.send).toHaveBeenCalledWith(
      'Vorgang 319803 ist Abstimmung 993 zugeordnet. Bitte zuerst die Zuordnung entfernen.',
    );
  });
});
