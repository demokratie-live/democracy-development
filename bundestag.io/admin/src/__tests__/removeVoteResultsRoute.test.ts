// @vitest-environment node
import { getServerSession } from 'next-auth';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import removeVoteResults from '../pages/api/procedures/remove-vote-results';
import { REMOVE_VOTE_RESULTS } from '../graphql/mutations/removeVoteResults';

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

describe('POST /api/procedures/remove-vote-results', () => {
  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    mutate.mockReset();
    mutate.mockResolvedValue({});
    session.mockResolvedValue({ user: { name: 'test' } });
  });

  it('answers 401 without a session', async () => {
    session.mockResolvedValue(null);
    const res = response();
    await removeVoteResults({ body: { procedureId: '330036' } }, res);
    expect(res.status).toHaveBeenCalledWith(401);
    expect(mutate).not.toHaveBeenCalled();
  });

  it('answers 400 without procedure', async () => {
    const res = response();
    await removeVoteResults({ body: {} }, res);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(mutate).not.toHaveBeenCalled();
  });

  it('calls the mutation', async () => {
    const res = response();
    await removeVoteResults({ body: { procedureId: '330036' } }, res);
    expect(mutate.mock.calls[0][0]).toMatchObject({
      mutation: REMOVE_VOTE_RESULTS,
      variables: { procedureId: '330036' },
    });
    expect(res.end).toHaveBeenCalledTimes(1);
  });

  it('answers once with the GraphQL error', async () => {
    mutate.mockRejectedValue({ graphQLErrors: [{ message: 'Vorgang 330036 hat kein Ergebnis' }] });
    const res = response();
    await removeVoteResults({ body: { procedureId: '330036' } }, res);
    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.send).toHaveBeenCalledWith('Vorgang 330036 hat kein Ergebnis');
  });
});
