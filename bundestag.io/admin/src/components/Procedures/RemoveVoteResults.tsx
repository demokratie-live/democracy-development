import React from 'react';
import { Trash2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { SaveStatus, useSave } from './SaveStatus';
import { formatDate } from './todo';

type Props = {
  procedureId: string;
  /** a result is entered */
  entered: boolean;
  /** last time a result was removed */
  removedAt?: string | null;
  /** called after a successful removal, e.g. to load the procedure again */
  onChange?: () => void;
};

/**
 * Removes a wrongly entered result, e.g. when the Bundestag only voted on a referral. The sync
 * then removes it in the app too. Results of named votes come from the import and stay.
 */
export const RemoveVoteResults: React.FC<Props> = ({ procedureId, entered, removedAt, onChange }) => {
  const { state, save } = useSave('/api/procedures/remove-vote-results');

  const remove = async () => {
    const ok = window.confirm(
      'Eingetragenes Ergebnis entfernen? Es verschwindet auch in der App; ein neues lässt sich danach wie gewohnt eintragen.',
    );
    if (ok && (await save({ procedureId }))) {
      onChange?.();
    }
  };

  return (
    <div className="space-y-1">
      {entered ? (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-7 px-2 text-xs"
          disabled={state.kind === 'saving'}
          onClick={remove}
        >
          <Trash2 aria-hidden className="size-3.5" />
          Ergebnis entfernen
        </Button>
      ) : (
        removedAt && <p className="text-xs text-muted-foreground">Ergebnis am {formatDate(removedAt)} entfernt.</p>
      )}
      {state.kind === 'failed' && <SaveStatus state={state} />}
    </div>
  );
};
