import { isPollOnRejection } from './vote-direction';

export type OpenPollCandidate = {
  procedureId: string;
  title: string;
  type: string;
  /** the procedure already has vote results (e.g. entered by hand) */
  entered: boolean;
  /** the import would swap the result once the poll is assigned (see voteDirection) */
  swapped: boolean;
};

// a poll on a motion (often debated together with a bill) must not take the bill's result
const ON_A_MOTION = /^(Ablehnung (eines|des) Antrags|Beschlussempfehlung zum Antrag)/i;
// a poll on a recommendation: its title does not say whether yes adopts or rejects the motion
const ON_A_RECOMMENDATION = /^Beschlussempfehlung\b/i;

/**
 * What match-open-polls does with one open poll: assign it to its only candidate, or leave it for
 * a person. Assigned is only a poll with one candidate that no other open poll matches, and whose
 * result direction is clear from the title and agrees with what the import would do.
 */
export const decideAssignment = ({
  title,
  candidates,
  documentIds,
  openPollsOnCandidate,
}: {
  title: string;
  candidates: OpenPollCandidate[];
  documentIds: string[];
  /** how many open polls match the only candidate, this one included */
  openPollsOnCandidate: number;
}): { assign?: OpenPollCandidate; message: string } => {
  if (candidates.length !== 1) {
    const found = candidates.map((c) => c.procedureId).join(', ') || 'kein Vorgang';
    const kind = candidates.length > 1 ? 'mehrdeutig' : 'offen';
    return { message: `${kind}: ${found} (Drucksachen ${documentIds.join(', ') || '–'})` };
  }
  const [candidate] = candidates;
  const label = `${candidate.procedureId} ${candidate.title.slice(0, 70)}${candidate.entered ? ' (Ergebnis eingetragen)' : ''}`;
  if (openPollsOnCandidate > 1) {
    return { message: `mehrere Abstimmungen zu ${label}` };
  }
  if (ON_A_MOTION.test(title) && candidate.type === 'Gesetzgebung') {
    return { message: `prüfen (Abstimmung über einen Antrag, Vorgang ist ein Gesetz): ${label}` };
  }
  if (ON_A_RECOMMENDATION.test(title)) {
    return { message: `prüfen (Richtung: Abstimmung über eine Beschlussempfehlung): ${label}` };
  }
  if (candidate.swapped !== isPollOnRejection(title)) {
    const stored = candidate.swapped ? 'Ergebnis umgedreht' : 'Ergebnis nicht umgedreht';
    return { message: `prüfen (Richtung im Vorgang: ${stored}, passt nicht zum Titel): ${label}` };
  }
  return {
    assign: candidate,
    message: `→ ${label}${candidate.swapped ? ', Ergebnis umgedreht (Ablehnung)' : ''}`,
  };
};
