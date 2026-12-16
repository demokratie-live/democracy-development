/**
 * Removing a wrong vote date on the detail page against the mock API.
 */
import { ApolloClient, ApolloProvider, HttpLink, InMemoryCache } from '@apollo/client';
import { fireEvent, render, screen } from '@testing-library/react';
import { print } from 'graphql';
import { setupServer } from 'msw/node';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import Procedure from '../../src/pages/procedure/[id]';
import { CLEAR_VOTE_DATE, RESTORE_VOTE_DATE } from '../../src/graphql/mutations/voteDate';
import { resetDb } from '../db';
import { handlers, MOCK_ENV } from '../handlers';
import { execute } from '../schema';

const router = vi.hoisted(() => ({ query: { id: '' } }));
vi.mock('next/router', () => ({ useRouter: () => router }));

// the API route /api/procedures/vote-date forwards to the mutations; here they go to the mock directly
vi.mock('../../src/lib/axios', () => ({
  axiosClient: {
    post: async (_path: string, body: { procedureId: string; action: 'clear' | 'restore' }) => {
      const mutation = body.action === 'clear' ? CLEAR_VOTE_DATE : RESTORE_VOTE_DATE;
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

describe('removing a wrong vote date', () => {
  it('removes the date, says why, and puts it back on undo', async () => {
    renderPage('340627');
    expect(await screen.findByText('Ergebnis fehlt')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Datum löschen' }));
    expect(await screen.findByText('kein Termin')).toBeTruthy();
    expect(screen.getByText(/6\.11\.2026 gelöscht, der Import setzt nur ein späteres Datum/)).toBeTruthy();
    expect(screen.getByText('Abstimmung steht aus')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '6.11.2026 zurückholen' }));
    expect(await screen.findByText('Ergebnis fehlt')).toBeTruthy();
    expect(screen.queryByText(/gelöscht, der Import/)).toBeNull();
  });
});
