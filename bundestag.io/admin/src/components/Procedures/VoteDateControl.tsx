import React from 'react';
import { Trash2, Undo2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { SaveStatus, useSave } from './SaveStatus';
import { formatDate } from './todo';

type Props = {
  procedureId: string;
  voteDate?: string | null;
  /** vote date removed by hand as wrong */
  clearedVoteDate?: string | null;
  /** called after a successful change, e.g. to load the procedure again */
  onChange?: () => void;
};

/**
 * Removes a wrong vote date. The import then only sets a vote date at least one day later,
 * so the wrong one never comes back. Undo puts it back.
 */
export const VoteDateControl: React.FC<Props> = ({ procedureId, voteDate, clearedVoteDate, onChange }) => {
  const { state, save } = useSave('/api/procedures/vote-date');
  const busy = state.kind === 'saving';

  const run = async (action: 'clear' | 'restore') => {
    if (await save({ procedureId, action })) {
      onChange?.();
    }
  };

  const clear = () => {
    if (!voteDate) return;
    const ok = window.confirm(
      `Abstimmungsdatum ${formatDate(voteDate)} löschen? Der Import setzt danach nur noch ein späteres Datum.`,
    );
    if (ok) run('clear');
  };

  return (
    <div className="mt-1 space-y-1">
      {voteDate && (
        <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs" disabled={busy} onClick={clear}>
          <Trash2 aria-hidden className="size-3.5" />
          Datum löschen
        </Button>
      )}
      {clearedVoteDate && (
        <p className="text-xs text-muted-foreground">
          {formatDate(clearedVoteDate)} gelöscht, der Import setzt nur ein späteres Datum.{' '}
          <Button
            type="button"
            variant="link"
            size="sm"
            className="h-auto p-0 text-xs"
            disabled={busy}
            onClick={() => run('restore')}
          >
            <Undo2 aria-hidden className="size-3" />
            Rückgängig
          </Button>
        </p>
      )}
      {state.kind === 'failed' && <SaveStatus state={state} />}
    </div>
  );
};
