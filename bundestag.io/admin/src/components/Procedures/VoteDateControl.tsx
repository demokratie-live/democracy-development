import React from 'react';
import { Trash2, Undo2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { SaveStatus, useSave } from './SaveStatus';
import { formatDate } from './todo';

type Props = {
  procedureId: string;
  voteDate?: string | null;
  /** vote dates removed by hand as wrong */
  clearedVoteDates?: (string | null)[] | null;
  /** called after a successful change, e.g. to load the procedure again */
  onChange?: () => void;
};

/**
 * Removes a wrong vote date. The import then only sets a vote date at least one day after every
 * removed one, so a wrong date never comes back. Undo puts back the latest removed date, and only
 * while the procedure has no other date.
 */
export const VoteDateControl: React.FC<Props> = ({ procedureId, voteDate, clearedVoteDates, onChange }) => {
  const { state, save } = useSave('/api/procedures/vote-date');
  const busy = state.kind === 'saving';
  const cleared = (clearedVoteDates ?? []).filter((d): d is string => Boolean(d)).sort();
  const latest = cleared.at(-1);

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
      {latest && (
        <p className="text-xs text-muted-foreground">
          {cleared.map(formatDate).join(', ')} gelöscht, der Import setzt nur ein späteres Datum.
          {!voteDate && (
            <>
              {' '}
              <Button
                type="button"
                variant="link"
                size="sm"
                className="h-auto p-0 text-xs"
                disabled={busy}
                onClick={() => run('restore')}
              >
                <Undo2 aria-hidden className="size-3" />
                {formatDate(latest)} zurückholen
              </Button>
            </>
          )}
        </p>
      )}
      {state.kind === 'failed' && <SaveStatus state={state} />}
    </div>
  );
};
