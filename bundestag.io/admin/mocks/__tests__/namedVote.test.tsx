/**
 * Removing the named vote badge on the detail page against the mock API.
 */
import { ApolloClient, ApolloProvider, HttpLink, InMemoryCache } from '@apollo/client';
import { fireEvent, render, screen } from '@testing-library/react';
import { print } from 'graphql';
import { setupServer } from 'msw/node';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import Procedure from '../../src/pages/procedure/[id]';
import { REMOVE_NAMED_VOTE, RESTORE_NAMED_VOTE } from '../../src/graphql/mutations/namedVote';
import { resetDb } from '../db';
import { handlers, MOCK_ENV } from '../handlers';
import { execute } from '../schema';

const router = vi.hoisted(() => ({ query: { id: '' } }));
vi.mock('next/router', () => ({ useRouter: () => router }));

// the API route /api/procedures/named-vote forwards to the mutations; here they go to the mock directly
vi.mock('../../src/lib/axios', () => ({
  axiosClient: {
    post: async (_path: string, body: { procedureId: string; action: 'remove' | 'restore' }) => {
      const mutation = body.action === 'remove' ? REMOVE_NAMED_VOTE : RESTORE_NAMED_VOTE;
      const result = await execute(print(mutation), { procedureId: body.procedureId });
      if (result.errors?.length) throw { response: { data: result.errors[0].message } };
      return { data: result.data };
    },
  },
}));

const server = setupServer(...handlers);
beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-08T12:00:00.000Z'));
  server.listen({ onUnhandledFrame: 'error' });
});
beforeEach(() => {
  resetDb();
  vi.spyOn(window, 'confirm').mockReturnValue(true);
});
afterAll(() => {
  server.close();
  vi.useRealTimers();
});

const renderPage = (id: string) => {
  router.query.id = id;
  return render(
    <ApolloProvider
      client={
        new ApolloClient({ link: new HttpLink({ uri: MOCK_ENV.BUNDESTAGIO_SERVER_URL }), cache: new InMemoryCache() })
      }
    >
      <Procedure />
    </ApolloProvider>,
  );
};

describe('removing the named vote badge', () => {
  it('turns a named vote into an ordinary one and back on undo', async () => {
    renderPage('326806');
    expect(await screen.findByText('namentliche Abstimmung')).toBeTruthy();
    expect(screen.queryByText('Textstellen im Plenarprotokoll')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Namentliche Abstimmung entfernen' }));
    expect(await screen.findByText(/Namentliche Abstimmung entfernt/)).toBeTruthy();
    expect(screen.queryByText('namentliche Abstimmung')).toBeNull();
    // the result is entered per party now
    expect(screen.getByText('Textstellen im Plenarprotokoll')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Rückgängig' }));
    expect(await screen.findByText('namentliche Abstimmung')).toBeTruthy();
    expect(screen.queryByText(/Namentliche Abstimmung entfernt/)).toBeNull();
  });
});
