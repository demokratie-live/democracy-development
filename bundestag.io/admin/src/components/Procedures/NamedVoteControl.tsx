import React from 'react';
import { IdCard, Undo2, X } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { SaveStatus, useSave } from './SaveStatus';

type Props = {
  procedureId: string;
  namedVote?: boolean | null;
  /** named poll assigned by hand; while set the procedure stays a named vote */
  webId?: string | null;
  /** set when an editor marked the procedure as no named vote */
  namedVoteRemovedAt?: string | null;
  /** called after a successful change, e.g. to load the procedure again */
  onChange?: () => void;
};

/**
 * The "namentliche Abstimmung" badge, with a way to remove it when DIP lists a named vote that
 * decided nothing, e.g. one that found the Bundestag without quorum. The result is then entered
 * per party. A procedure with a named poll assigned by hand keeps the badge: remove the
 * assignment first.
 */
export const NamedVoteControl: React.FC<Props> = ({ procedureId, namedVote, webId, namedVoteRemovedAt, onChange }) => {
  const { state, save } = useSave('/api/procedures/named-vote');
  const busy = state.kind === 'saving';

  const run = async (action: 'remove' | 'restore') => {
    if (await save({ procedureId, action })) {
      onChange?.();
    }
  };

  const remove = () => {
    const ok = window.confirm(
      'Namentliche Abstimmung entfernen? Der Vorgang gilt dann nicht mehr als namentlich, das Ergebnis wird nach Fraktionen eingetragen.',
    );
    if (ok) run('remove');
  };

  return (
    <>
      {namedVote && (
        <Badge variant="secondary">
          <IdCard />
          namentliche Abstimmung
          {!webId && (
            <button
              type="button"
              aria-label="Namentliche Abstimmung entfernen"
              title="Namentliche Abstimmung entfernen"
              className="-mr-1 ml-0.5 rounded-sm opacity-60 hover:opacity-100 disabled:opacity-30"
              disabled={busy}
              onClick={remove}
            >
              <X aria-hidden className="size-3" />
            </button>
          )}
        </Badge>
      )}
      {!namedVote && namedVoteRemovedAt && (
        <span className="text-xs text-muted-foreground">
          Namentliche Abstimmung entfernt.{' '}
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
        </span>
      )}
      {state.kind === 'failed' && <SaveStatus state={state} />}
    </>
  );
};
