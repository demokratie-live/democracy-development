import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { axiosClient } from '../../../lib/axios';
import { NamedVoteControl } from '../NamedVoteControl';

vi.mock('../../../lib/axios', () => ({
  axiosClient: { post: vi.fn() },
}));

const post = vi.mocked(axiosClient.post);
const REMOVE = { name: 'Namentliche Abstimmung entfernen' };

describe('NamedVoteControl', () => {
  beforeEach(() => {
    post.mockReset();
    post.mockResolvedValue({});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());

  it('removes the named vote after asking', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    const onChange = vi.fn();
    render(<NamedVoteControl procedureId="319803" namedVote onChange={onChange} />);

    expect(screen.getByText('namentliche Abstimmung')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', REMOVE));
    expect(confirm.mock.calls[0][0]).toMatch(/das Ergebnis wird nach Fraktionen eingetragen/);
    await waitFor(() => expect(onChange).toHaveBeenCalledTimes(1));
    expect(post).toHaveBeenCalledWith('/api/procedures/named-vote', { procedureId: '319803', action: 'remove' });
  });

  it('does nothing when the question is cancelled', () => {
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    render(<NamedVoteControl procedureId="319803" namedVote />);
    fireEvent.click(screen.getByRole('button', REMOVE));
    expect(post).not.toHaveBeenCalled();
  });

  it('offers no removal while a named poll is assigned', () => {
    render(<NamedVoteControl procedureId="319803" namedVote webId="993" />);
    expect(screen.getByText('namentliche Abstimmung')).toBeTruthy();
    expect(screen.queryByRole('button', REMOVE)).toBeNull();
  });

  it('says the named vote was removed and puts it back', async () => {
    const onChange = vi.fn();
    render(
      <NamedVoteControl
        procedureId="319803"
        namedVote={false}
        namedVoteRemovedAt="2026-12-17T10:00:00.000Z"
        onChange={onChange}
      />,
    );

    expect(screen.queryByText('namentliche Abstimmung')).toBeNull();
    expect(screen.getByText(/Namentliche Abstimmung entfernt/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Rückgängig' }));
    await waitFor(() => expect(onChange).toHaveBeenCalledTimes(1));
    expect(post).toHaveBeenCalledWith('/api/procedures/named-vote', { procedureId: '319803', action: 'restore' });
  });

  it('shows nothing for an ordinary vote', () => {
    const { container } = render(<NamedVoteControl procedureId="319803" namedVote={false} />);
    expect(container.textContent).toBe('');
  });

  it('shows why it failed', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    post.mockRejectedValue({ response: { data: 'Vorgang 319803 nicht gefunden' } });
    render(<NamedVoteControl procedureId="319803" namedVote />);
    fireEvent.click(screen.getByRole('button', REMOVE));
    expect(await screen.findByText('Vorgang 319803 nicht gefunden')).toBeTruthy();
  });
});
