import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { axiosClient } from '../../../lib/axios';
import { VoteDateControl } from '../VoteDateControl';

vi.mock('../../../lib/axios', () => ({
  axiosClient: { post: vi.fn() },
}));

const post = vi.mocked(axiosClient.post);

describe('VoteDateControl', () => {
  beforeEach(() => {
    post.mockReset();
    post.mockResolvedValue({});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());

  it('removes the vote date after asking', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    const onChange = vi.fn();
    render(<VoteDateControl procedureId="340627" voteDate="2026-11-06T00:00:00.000Z" onChange={onChange} />);

    fireEvent.click(screen.getByRole('button', { name: 'Datum löschen' }));
    expect(confirm.mock.calls[0][0]).toMatch(
      /6\.11\.2026 löschen\? Der Import setzt danach nur noch ein späteres Datum/,
    );
    await waitFor(() => expect(onChange).toHaveBeenCalledTimes(1));
    expect(post).toHaveBeenCalledWith('/api/procedures/vote-date', { procedureId: '340627', action: 'clear' });
  });

  it('does nothing when the question is cancelled', () => {
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    render(<VoteDateControl procedureId="340627" voteDate="2026-11-06T00:00:00.000Z" />);
    fireEvent.click(screen.getByRole('button', { name: 'Datum löschen' }));
    expect(post).not.toHaveBeenCalled();
  });

  it('shows the removed dates and puts the latest back', async () => {
    const onChange = vi.fn();
    render(
      <VoteDateControl
        procedureId="340627"
        clearedVoteDates={['2026-11-26T00:00:00.000Z', '2026-11-06T00:00:00.000Z']}
        onChange={onChange}
      />,
    );

    expect(screen.queryByRole('button', { name: 'Datum löschen' })).toBeNull();
    expect(
      screen.getByText(/6\.11\.2026, 26\.11\.2026 gelöscht, der Import setzt nur ein späteres Datum/),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '26.11.2026 zurückholen' }));
    await waitFor(() => expect(onChange).toHaveBeenCalledTimes(1));
    expect(post).toHaveBeenCalledWith('/api/procedures/vote-date', { procedureId: '340627', action: 'restore' });
  });

  it('offers no undo while the procedure has a date', () => {
    render(
      <VoteDateControl
        procedureId="340627"
        voteDate="2026-11-26T00:00:00.000Z"
        clearedVoteDates={['2026-11-06T00:00:00.000Z']}
      />,
    );
    expect(screen.getByText(/6\.11\.2026 gelöscht/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /zurückholen/ })).toBeNull();
  });

  it('shows why it failed', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    post.mockRejectedValue({ response: { data: 'Vorgang 340627 hat kein Abstimmungsdatum' } });
    render(<VoteDateControl procedureId="340627" voteDate="2026-11-06T00:00:00.000Z" />);
    fireEvent.click(screen.getByRole('button', { name: 'Datum löschen' }));
    expect(await screen.findByText('Vorgang 340627 hat kein Abstimmungsdatum')).toBeTruthy();
  });
});
