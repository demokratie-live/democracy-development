// @vitest-environment node
import { getServerSession } from 'next-auth';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import setNamedPoll from '../pages/api/procedures/named-poll';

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

describe('POST /api/procedures/named-poll', () => {
  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    mutate.mockReset();
    session.mockResolvedValue({ user: { name: 'test' } });
  });

  it('answers 401 without a session', async () => {
    session.mockResolvedValue(null);
    const res = response();
    await setNamedPoll({ body: { procedureId: '322910', webId: '993' } }, res);
    expect(res.status).toHaveBeenCalledWith(401);
    expect(mutate).not.toHaveBeenCalled();
  });

  it('answers 400 without a procedure', async () => {
    const res = response();
    await setNamedPoll({ body: { webId: '993' } }, res);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(mutate).not.toHaveBeenCalled();
  });

  it('assigns the poll', async () => {
    mutate.mockResolvedValue({});
    const res = response();
    await setNamedPoll({ body: { procedureId: '322910', webId: '993' } }, res);
    expect(mutate.mock.calls[0][0].variables).toEqual({ procedureId: '322910', webId: '993' });
    expect(res.end).toHaveBeenCalledTimes(1);
  });

  it('removes the assignment for an empty id', async () => {
    mutate.mockResolvedValue({});
    const res = response();
    await setNamedPoll({ body: { procedureId: '322910', webId: '' } }, res);
    expect(mutate.mock.calls[0][0].variables).toEqual({ procedureId: '322910', webId: null });
  });

  it('answers once with the GraphQL error', async () => {
    mutate.mockRejectedValue({ graphQLErrors: [{ message: 'Abstimmung 993 ist schon Vorgang 1 zugeordnet' }] });
    const res = response();
    await setNamedPoll({ body: { procedureId: '322910', webId: '993' } }, res);
    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.send).toHaveBeenCalledWith('Abstimmung 993 ist schon Vorgang 1 zugeordnet');
    expect(res.end).not.toHaveBeenCalled();
  });
});
