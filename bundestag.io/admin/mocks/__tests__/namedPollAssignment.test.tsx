/**
 * Assigning a named poll on the detail page against the mock API: the procedure turns into a
 * named vote and shows the poll.
 */
import { ApolloClient, ApolloProvider, HttpLink, InMemoryCache } from '@apollo/client';
import { fireEvent, render, screen } from '@testing-library/react';
import { print } from 'graphql';
import { setupServer } from 'msw/node';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import Procedure from '../../src/pages/procedure/[id]';
import { SET_NAMED_POLL } from '../../src/graphql/mutations/setNamedPoll';
import { resetDb } from '../db';
import { handlers, MOCK_ENV } from '../handlers';
import { execute } from '../schema';

const router = vi.hoisted(() => ({ query: { id: '' } }));
vi.mock('next/router', () => ({ useRouter: () => router }));

// the API route /api/procedures/named-poll forwards to the mutation; here it goes to the mock directly
vi.mock('../../src/lib/axios', () => ({
  axiosClient: {
    post: async (_path: string, body: { procedureId: string; webId: string | null }) => {
      const result = await execute(print(SET_NAMED_POLL), body);
      if (result.errors?.length) throw { response: { data: result.errors[0].message } };
      return { data: result.data };
    },
  },
}));

const server = setupServer(...handlers);
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
beforeEach(() => resetDb());
afterAll(() => server.close());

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

describe('assigning a named poll', () => {
  it('turns the procedure into a named vote', async () => {
    renderPage('338341');
    const input = await screen.findByLabelText('ID oder Adresse der Abstimmung');
    expect(screen.queryByText('namentliche Abstimmung')).toBeNull();

    fireEvent.change(input, {
      target: { value: 'https://www.bundestag.de/parlament/plenum/abstimmung/abstimmung?id=1045' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Zuordnen' }));

    expect(await screen.findByText('namentliche Abstimmung')).toBeTruthy();
    expect(await screen.findByText(/Abstimmung 1045 auf bundestag.de/)).toBeTruthy();
    // the result form switches; the direction can be set once the import has run
    expect(screen.getByText(/Die Stimmen kommen mit dem nächsten Import der Abstimmung 1045/)).toBeTruthy();
    expect(screen.queryByRole('switch')).toBeNull();
  });

  it('refuses a poll that belongs to another procedure', async () => {
    await execute(print(SET_NAMED_POLL), { procedureId: '338349', webId: '1045' });
    renderPage('338341');
    fireEvent.change(await screen.findByLabelText('ID oder Adresse der Abstimmung'), { target: { value: '1045' } });
    fireEvent.click(screen.getByRole('button', { name: 'Zuordnen' }));
    expect(await screen.findByText('Abstimmung 1045 ist schon Vorgang 338349 zugeordnet')).toBeTruthy();
  });
});
