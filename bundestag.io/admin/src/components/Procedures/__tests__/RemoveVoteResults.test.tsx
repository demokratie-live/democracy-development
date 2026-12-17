import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { axiosClient } from '../../../lib/axios';
import { RemoveVoteResults } from '../RemoveVoteResults';

vi.mock('../../../lib/axios', () => ({
  axiosClient: { post: vi.fn() },
}));

const post = vi.mocked(axiosClient.post);

describe('RemoveVoteResults', () => {
  beforeEach(() => {
    post.mockReset();
    post.mockResolvedValue({});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());

  it('removes the result after asking', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    const onChange = vi.fn();
    render(<RemoveVoteResults procedureId="330036" entered onChange={onChange} />);

    fireEvent.click(screen.getByRole('button', { name: 'Ergebnis entfernen' }));
    expect(confirm.mock.calls[0][0]).toMatch(/Ergebnis entfernen\? Es verschwindet auch in der App/);
    await waitFor(() => expect(onChange).toHaveBeenCalledTimes(1));
    expect(post).toHaveBeenCalledWith('/api/procedures/remove-vote-results', { procedureId: '330036' });
  });

  it('does nothing when the question is cancelled', () => {
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    render(<RemoveVoteResults procedureId="330036" entered />);
    fireEvent.click(screen.getByRole('button', { name: 'Ergebnis entfernen' }));
    expect(post).not.toHaveBeenCalled();
  });

  it('shows the error of the API', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    post.mockRejectedValue({ response: { data: 'Vorgang 330036 hat kein Ergebnis' } });
    const onChange = vi.fn();
    render(<RemoveVoteResults procedureId="330036" entered onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Ergebnis entfernen' }));
    expect(await screen.findByText('Vorgang 330036 hat kein Ergebnis')).toBeTruthy();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('says when a result was removed and offers no button without result', () => {
    render(<RemoveVoteResults procedureId="330036" entered={false} removedAt="2026-12-17T09:00:00.000Z" />);
    expect(screen.queryByRole('button', { name: 'Ergebnis entfernen' })).toBeNull();
    expect(screen.getByText('Ergebnis am 17.12.2026 entfernt.')).toBeTruthy();
  });

  it('shows nothing without result and without removal', () => {
    const { container } = render(<RemoveVoteResults procedureId="330036" entered={false} />);
    expect(container.textContent).toBe('');
  });
});
