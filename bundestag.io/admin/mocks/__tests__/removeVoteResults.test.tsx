/**
 * Removing a wrongly entered result on the detail page against the mock API.
 */
import { ApolloClient, ApolloProvider, HttpLink, InMemoryCache } from '@apollo/client';
import { fireEvent, render, screen } from '@testing-library/react';
import { print } from 'graphql';
import { setupServer } from 'msw/node';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import Procedure from '../../src/pages/procedure/[id]';
import { REMOVE_VOTE_RESULTS } from '../../src/graphql/mutations/removeVoteResults';
import { resetDb } from '../db';
import { handlers, MOCK_ENV } from '../handlers';
import { execute } from '../schema';

const router = vi.hoisted(() => ({ query: { id: '' } }));
vi.mock('next/router', () => ({ useRouter: () => router }));

// the API route /api/procedures/remove-vote-results forwards to the mutation; here it goes to the mock directly
vi.mock('../../src/lib/axios', () => ({
  axiosClient: {
    post: async (_path: string, body: { procedureId: string }) => {
      const result = await execute(print(REMOVE_VOTE_RESULTS), { procedureId: body.procedureId });
      if (result.errors?.length) throw { response: { data: result.errors[0].message } };
      return { data: result.data };
    },
  },
}));

const server = setupServer(...handlers);
beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-17T12:00:00.000Z'));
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

describe('removing a wrong result', () => {
  it('removes the result and empties the form', async () => {
    renderPage('325644');
    expect(await screen.findByText('Ergebnis eingetragen')).toBeTruthy();
    const decision = screen.getByLabelText(/Beschlusstext/) as HTMLTextAreaElement;
    expect(decision.value).not.toBe('');

    fireEvent.click(screen.getByRole('button', { name: 'Ergebnis entfernen' }));
    expect(await screen.findByText('Ergebnis am 17.12.2026 entfernt.')).toBeTruthy();
    expect(screen.queryByText('Ergebnis eingetragen')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Ergebnis entfernen' })).toBeNull();
    expect((screen.getByLabelText(/Beschlusstext/) as HTMLTextAreaElement).value).toBe('');
  });

  it('offers no removal for a named vote', async () => {
    const named = (await import('../fixtures/procedures.json')).default.find((p) => p.namedVote);
    renderPage(named!.procedureId);
    expect(await screen.findByText('namentliche Abstimmung')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Ergebnis entfernen' })).toBeNull();
  });
});
