// @vitest-environment node
import { getServerSession } from 'next-auth';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import voteDate from '../pages/api/procedures/vote-date';
import { CLEAR_VOTE_DATE, RESTORE_VOTE_DATE } from '../graphql/mutations/voteDate';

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

describe('POST /api/procedures/vote-date', () => {
  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    mutate.mockReset();
    mutate.mockResolvedValue({});
    session.mockResolvedValue({ user: { name: 'test' } });
  });

  it('answers 401 without a session', async () => {
    session.mockResolvedValue(null);
    const res = response();
    await voteDate({ body: { procedureId: '340627', action: 'clear' } }, res);
    expect(res.status).toHaveBeenCalledWith(401);
    expect(mutate).not.toHaveBeenCalled();
  });

  it('answers 400 for an unknown action', async () => {
    const res = response();
    await voteDate({ body: { procedureId: '340627', action: 'drop' } }, res);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(mutate).not.toHaveBeenCalled();
  });

  it.each([
    ['clear', CLEAR_VOTE_DATE],
    ['restore', RESTORE_VOTE_DATE],
  ])('%s calls its mutation', async (action, mutation) => {
    const res = response();
    await voteDate({ body: { procedureId: '340627', action } }, res);
    expect(mutate.mock.calls[0][0]).toMatchObject({ mutation, variables: { procedureId: '340627' } });
    expect(res.end).toHaveBeenCalledTimes(1);
  });

  it('answers once with the GraphQL error', async () => {
    mutate.mockRejectedValue({ graphQLErrors: [{ message: 'Vorgang 340627 hat kein Abstimmungsdatum' }] });
    const res = response();
    await voteDate({ body: { procedureId: '340627', action: 'clear' } }, res);
    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.send).toHaveBeenCalledWith('Vorgang 340627 hat kein Abstimmungsdatum');
  });
});
