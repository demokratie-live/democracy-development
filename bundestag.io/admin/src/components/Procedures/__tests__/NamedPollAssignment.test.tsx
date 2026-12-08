import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { axiosClient } from '../../../lib/axios';
import { NamedPollAssignment } from '../NamedPollAssignment';

vi.mock('../../../lib/axios', () => ({
  axiosClient: { post: vi.fn() },
}));

const post = vi.mocked(axiosClient.post);

describe('NamedPollAssignment', () => {
  beforeEach(() => {
    post.mockReset();
    post.mockResolvedValue({});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('assigns the id typed in and reports back', async () => {
    const onChange = vi.fn();
    render(<NamedPollAssignment procedureId="322910" onChange={onChange} />);

    fireEvent.change(screen.getByLabelText('ID oder Adresse der Abstimmung'), {
      target: { value: ' https://www.bundestag.de/parlament/plenum/abstimmung/abstimmung?id=993 ' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Zuordnen' }));

    await waitFor(() => expect(onChange).toHaveBeenCalledTimes(1));
    expect(post).toHaveBeenCalledWith('/api/procedures/named-poll', {
      procedureId: '322910',
      webId: 'https://www.bundestag.de/parlament/plenum/abstimmung/abstimmung?id=993',
    });
    expect(screen.queryByRole('button', { name: 'Zuordnung entfernen' })).toBeNull();
  });

  it('shows the assigned poll and removes it', async () => {
    const onChange = vi.fn();
    render(
      <NamedPollAssignment procedureId="322910" webId="993" setAt="2026-12-08T12:00:00.000Z" onChange={onChange} />,
    );

    const link = screen.getByText(/Abstimmung 993 auf bundestag.de/).closest('a');
    expect(link?.getAttribute('href')).toBe('https://www.bundestag.de/parlament/plenum/abstimmung/abstimmung?id=993');
    expect(screen.getByText(/am 08\.12\.2026/)).toBeTruthy();
    // nothing changed yet
    expect((screen.getByRole('button', { name: 'Zuordnen' }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Zuordnung entfernen' }));
    await waitFor(() => expect(onChange).toHaveBeenCalledTimes(1));
    expect(post).toHaveBeenCalledWith('/api/procedures/named-poll', { procedureId: '322910', webId: null });
  });

  it('shows why saving failed and does not report a change', async () => {
    const onChange = vi.fn();
    post.mockRejectedValue({ response: { data: 'Abstimmung 993 ist schon Vorgang 111 zugeordnet' } });
    render(<NamedPollAssignment procedureId="322910" onChange={onChange} />);

    fireEvent.change(screen.getByLabelText('ID oder Adresse der Abstimmung'), { target: { value: '993' } });
    fireEvent.click(screen.getByRole('button', { name: 'Zuordnen' }));

    expect(await screen.findByText('Abstimmung 993 ist schon Vorgang 111 zugeordnet')).toBeTruthy();
    expect(onChange).not.toHaveBeenCalled();
  });
});
