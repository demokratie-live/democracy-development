import React, { useState } from 'react';

import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { SaveStatus, useSave } from './SaveStatus';

type Props = {
  data?: { votingDocument?: string | null; votingRecommendation?: boolean | null } | null;
  /** set when the poll was assigned by hand in the admin */
  namedPoll?: { webId?: string | null; importedAt?: string | null; swap?: boolean | null } | null;
  procedureId: string;
};

/**
 * Named votes come from the poll import; only the direction of the result is edited here.
 *
 * The switch shows what the app does: it swaps yes and no only for recommendedDecision together
 * with votingRecommendation false (sync-procedures). For a poll assigned by hand the editor's
 * choice is stored with the assignment; until the first import nothing is shown, so a save cannot
 * override the rule the import applies (polls titled "Ablehnung …" are swapped).
 */
export const VoteResultsFormNamedPoll: React.FC<Props> = ({ data, namedPoll, procedureId }) => {
  const assignedByHand = Boolean(namedPoll?.webId);
  const swapped =
    assignedByHand && namedPoll?.swap != null
      ? namedPoll.swap
      : data?.votingDocument === 'recommendedDecision' && data?.votingRecommendation === false;
  const [toggleDecision, setToggleDecision] = useState(swapped);
  const { state, save } = useSave();

  if (assignedByHand && namedPoll?.swap == null && !namedPoll?.importedAt) {
    return (
      <p className="text-sm text-muted-foreground">
        Die Stimmen kommen mit dem nächsten Import der Abstimmung {namedPoll?.webId}. Der Import dreht das Ergebnis um,
        wenn ihr Titel mit „Ablehnung“ beginnt (Abstimmung über eine Beschlussempfehlung auf Ablehnung). Danach lässt
        sich die Richtung hier ändern.
      </p>
    );
  }

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    // the API takes the inverse: toggleDecision false means "flip"
    save({ namedPoll: true, toggleDecision: !toggleDecision, procedureId });
  };

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Die Stimmen kommen aus der namentlichen Abstimmung und werden automatisch übernommen.
      </p>
      <div className="flex items-center gap-2">
        <Switch id="toggleDecisionNamed" checked={toggleDecision} onCheckedChange={setToggleDecision} />
        <label htmlFor="toggleDecisionNamed" className="text-sm font-medium">
          Ergebnis umdrehen
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-4 border-t pt-4">
        <Button type="submit" disabled={state.kind === 'saving'}>
          Speichern
        </Button>
        <SaveStatus state={state} />
      </div>
    </form>
  );
};
