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

  it('shows the assigned poll and removes it after asking', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    const onChange = vi.fn();
    render(
      <NamedPollAssignment procedureId="322910" webId="993" setAt="2026-12-08T12:00:00.000Z" onChange={onChange} />,
    );

    const link = screen.getByText(/Abstimmung 993 auf bundestag.de/).closest('a');
    expect(link?.getAttribute('href')).toBe('https://www.bundestag.de/parlament/plenum/abstimmung/abstimmung?id=993');
    expect(screen.getByText(/am 08\.12\.2026/)).toBeTruthy();
    // nothing changed yet
    expect((screen.getByRole('button', { name: 'Zuordnen' }) as HTMLButtonElement).disabled).toBe(true);

    expect(screen.getByText(/Das Ergebnis kommt mit dem nächsten Import/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Zuordnung entfernen' }));
    expect(confirm).toHaveBeenCalledWith('Zuordnung zu Abstimmung 993 entfernen?');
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

  it('warns that imported results go with the assignment, and keeps it on cancel', () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    render(
      <NamedPollAssignment
        procedureId="322910"
        webId="993"
        setAt="2026-12-08T12:00:00.000Z"
        importedAt="2026-12-09T03:00:00.000Z"
      />,
    );
    expect(screen.getByText(/Ergebnis übernommen am 09\.12\.2026/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Zuordnung entfernen' }));
    expect(confirm.mock.calls[0][0]).toMatch(/Die daraus übernommenen Stimmen werden mit entfernt/);
    expect(post).not.toHaveBeenCalled();
  });
});
