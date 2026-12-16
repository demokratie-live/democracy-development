import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import axios from 'axios';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { axiosClient } from '../../../lib/axios';
import VoteResultsForm, { getFractions } from '../VoteResultsForm';
import { VoteResultsFormNamedPoll } from '../VoteResultsFormNamedPoll';

vi.mock('../../../lib/axios', () => ({
  axiosClient: { post: vi.fn() },
}));

const post = vi.mocked(axiosClient.post);

const partyVotes = getFractions(21).map(({ name }) => ({
  party: name,
  main: 'NO' as const,
  deviants: { yes: 0, abstination: 0, no: 0 },
}));

const voteResults = (votingRecommendation?: boolean | null) => ({
  votingDocument: 'recommendedDecision',
  decisionText: 'Ablehnung der Vorlage auf Drucksache 21/1',
  partyVotes,
  votingRecommendation,
});

const renderForm = (votingRecommendation?: boolean | null) =>
  render(<VoteResultsForm data={voteResults(votingRecommendation)} type="Gesetzgebung" procedureId={1} period={21} />);

// recommendedDecision: only then does votingRecommendation false swap the result in the app
const renderNamedPollForm = (votingRecommendation?: boolean | null) =>
  render(
    <VoteResultsFormNamedPoll data={{ votingDocument: 'recommendedDecision', votingRecommendation }} procedureId="1" />,
  );

const save = async () => {
  fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
  await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
  return post.mock.calls[0][1] as Record<string, unknown>;
};

const toggle = () => screen.getByRole('switch');

describe.each([
  ['VoteResultsForm', renderForm],
  ['VoteResultsFormNamedPoll', renderNamedPollForm],
])('%s', (_name, renderComponent) => {
  beforeEach(() => {
    post.mockReset();
    post.mockResolvedValue({});
  });

  it.each([
    [false, true, false],
    [true, false, true],
    [null, false, true],
    [undefined, false, true],
  ])('votingRecommendation %s: switch checked %s, saving unchanged sends %s', async (stored, checked, sent) => {
    renderComponent(stored);
    expect(toggle().getAttribute('aria-checked')).toBe(String(checked));
    expect((await save()).toggleDecision).toBe(sent);
  });

  it('sends the opposite after flipping the switch once', async () => {
    renderComponent(false);
    fireEvent.click(toggle());
    expect((await save()).toggleDecision).toBe(true);
  });

  it('confirms a successful save', async () => {
    renderComponent(true);
    await save();
    expect(await screen.findByText('Vorgang wurde gespeichert!')).toBeTruthy();
  });

  it('shows the server error message', async () => {
    post.mockRejectedValue({ response: { data: 'Procedure not found' }, message: 'Request failed' });
    renderComponent(true);
    await save();
    expect(await screen.findByText('Procedure not found')).toBeTruthy();
  });
});

describe('VoteResultsFormNamedPoll shows what the app does', () => {
  beforeEach(() => {
    post.mockReset();
    post.mockResolvedValue({});
  });

  it('is off for "Antrag" with votingRecommendation false (the app does not swap) and saving keeps it so', async () => {
    render(
      <VoteResultsFormNamedPoll
        data={{ votingDocument: 'mainDocument', votingRecommendation: false }}
        procedureId="1"
      />,
    );
    expect(toggle().getAttribute('aria-checked')).toBe('false');
    expect((await save()).toggleDecision).toBe(true);
  });

  it('follows the choice stored with a hand assignment', () => {
    render(
      <VoteResultsFormNamedPoll
        data={{ votingDocument: 'mainDocument', votingRecommendation: true }}
        namedPoll={{ webId: '993', importedAt: '2026-12-10T08:00:00Z', swap: true }}
        procedureId="1"
      />,
    );
    expect(toggle().getAttribute('aria-checked')).toBe('true');
  });

  it('shows the imported direction of a hand assignment without a choice', () => {
    render(
      <VoteResultsFormNamedPoll
        data={{ votingDocument: 'recommendedDecision', votingRecommendation: false }}
        namedPoll={{ webId: '967', importedAt: '2026-12-10T08:00:00Z' }}
        procedureId="1"
      />,
    );
    expect(toggle().getAttribute('aria-checked')).toBe('true');
  });

  it('offers no switch before the first import of a hand assignment, so saving cannot override the title rule', () => {
    render(
      <VoteResultsFormNamedPoll
        data={{ votingDocument: 'mainDocument', votingRecommendation: true }}
        namedPoll={{ webId: '967' }}
        procedureId="1"
      />,
    );
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Speichern' })).toBeNull();
    expect(screen.getByText(/nächsten Import der Abstimmung 967/)).toBeTruthy();
  });
});

describe('VoteResultsForm payload', () => {
  beforeEach(() => {
    post.mockReset();
    post.mockResolvedValue({});
  });

  it('saving unchanged sends the stored vote results', async () => {
    renderForm(false);
    expect(await save()).toEqual({
      votingDocument: 'recommendedDecision',
      decisionText: 'Ablehnung der Vorlage auf Drucksache 21/1',
      partyVotes,
      toggleDecision: false,
      procedureId: 1,
    });
  });

  it('hides the AI helper without a plenary protocol', () => {
    renderForm(true);
    expect(screen.queryByRole('button', { name: 'get via AI' })).toBeNull();
  });

  it('fills the decision text from the AI helper and sends the document numbers', async () => {
    const get = vi.spyOn(axios, 'get').mockResolvedValue({ data: { text: 'Die Vorlage ist angenommen.' } });
    render(
      <VoteResultsForm
        data={{ ...voteResults(true), decisionText: '' }}
        type="Gesetzgebung"
        procedureId={1}
        period={21}
        lastPlenaryProtocoll={{ findSpotUrl: 'https://dserver.bundestag.de/btp/21/21030.pdf' }}
        title="Titel"
        drucksachen={['21/1']}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'get via AI' }));
    await waitFor(() =>
      expect((screen.getByPlaceholderText('Beschlusstext') as HTMLTextAreaElement).value).toBe(
        'Die Vorlage ist angenommen.',
      ),
    );
    expect(get).toHaveBeenCalledWith('/api/non-named-votes-ai/get', {
      params: { pdfUrl: 'https://dserver.bundestag.de/btp/21/21030.pdf', title: 'Titel', drucksachen: ['21/1'] },
    });
    expect(screen.getByRole('button', { name: 'Fetch AI Votes' })).toBeTruthy();
    get.mockRestore();
  });
});

describe('VoteResultsForm input', () => {
  beforeEach(() => {
    post.mockReset();
    post.mockResolvedValue({});
  });

  const empty = { partyVotes: [], decisionText: '', votingRecommendation: null };
  const renderEmpty = () => render(<VoteResultsForm data={empty} type="Antrag" procedureId={7} period={21} />);
  const card = (party: string) => screen.getByText(party, { selector: 'div.font-medium' }).parentElement as HTMLElement;

  it('does not save with missing fields and says which are missing', async () => {
    renderEmpty();
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    expect(await screen.findByText('Speichern fehlgeschlagen! Überprüfe deine Eingaben.')).toBeTruthy();
    expect(screen.getByText('Abstimmung über fehlt!')).toBeTruthy();
    expect(screen.getByText('Beschlusstext fehlt!')).toBeTruthy();
    expect(screen.getByText('Stimme der Fraktion Linke fehlt!')).toBeTruthy();
    expect(post).not.toHaveBeenCalled();
  });

  it('sends the chosen votes and deviants; the main vote has no number field', async () => {
    renderEmpty();
    fireEvent.click(screen.getByLabelText('Antrag'));
    fireEvent.change(screen.getByPlaceholderText('Beschlusstext'), { target: { value: 'Der Antrag ist abgelehnt.' } });
    for (const party of ['Union', 'AfD', 'SPD', 'Grüne', 'Linke']) {
      fireEvent.click(within(card(party)).getByLabelText(party === 'Grüne' ? 'Enthaltung' : 'Nein'));
    }
    fireEvent.change(within(card('AfD')).getByLabelText('Ja abweichend'), { target: { value: '3' } });
    expect(within(card('AfD')).getByText('Rest')).toBeTruthy();

    const payload = await save();
    expect(payload.votingDocument).toBe('mainDocument');
    expect(payload.procedureId).toBe(7);
    expect((payload.partyVotes as unknown[])[1]).toEqual({
      party: 'AfD',
      main: 'NO',
      deviants: { yes: 3, abstination: 0, no: 0 },
    });
    expect((payload.partyVotes as { main: string }[]).map((p) => p.main)).toEqual([
      'NO',
      'NO',
      'NO',
      'ABSTINATION',
      'NO',
    ]);
  });

  it('takes the AI votes into the party choices', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify([
          { name: 'Linke', vote: 'YES' },
          { name: 'Union', vote: 'NO' },
        ]),
      ),
    );
    render(
      <VoteResultsForm
        data={{ ...empty, decisionText: 'Der Antrag ist abgelehnt.' }}
        type="Antrag"
        procedureId={7}
        period={21}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Fetch AI Votes' }));
    expect(await screen.findByText('KI-Vorschlag übernommen:')).toBeTruthy();
    expect((within(card('Linke')).getByLabelText('Ja') as HTMLInputElement).checked).toBe(true);
    expect((within(card('Union')).getByLabelText('Nein') as HTMLInputElement).checked).toBe(true);
    expect((within(card('SPD')).getByLabelText('Nein') as HTMLInputElement).checked).toBe(false);
    fetchMock.mockRestore();
  });
});
