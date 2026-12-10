import { isPollOnRejection } from './vote-direction';

export type OpenPollCandidate = {
  procedureId: string;
  title: string;
  type: string;
  /** the procedure already has vote results (e.g. entered by hand) */
  entered: boolean;
};

// a poll on a recommendation: its title does not say whether yes adopts or rejects the motion
const ON_A_RECOMMENDATION = /^Beschlussempfehlung\b/i;
// a poll on part of a bill, not on the bill as a whole: a budget section (Einzelplan, e.g. 1047
// "Haushalt 2027: Geschäftsbereich des Bundeskanzleramts"), single articles (1023 "Tankrabatt
// (Art. 11, 12 und 13 Abs. 4 …)") or the 2nd reading. Assigned, it would take the bill's place and
// keep the final poll out for good, e.g. when a run falls between the Einzelplan and the final vote.
const ON_A_PART = [/^Haushalt \d{4}:/i, /\b(Art\.|Artikel)\s*\d/, /\(2\.\s*(Lesung|Beratung)\)/i];
const ON_A_BUDGET_SECTION = /\bEinzelplan\s*\d/;

/**
 * What match-open-polls does with one open poll: assign it to its only candidate, or leave it for
 * a person. Assigned is only a poll on a whole bill or motion with one candidate that no other open
 * poll matches; the import then swaps the result of an "Ablehnung …" poll (see voteDirection).
 */
export const decideAssignment = ({
  title,
  description,
  candidates,
  documentIds,
  openPollsOnCandidate,
}: {
  title: string;
  description: string;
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
  if (ON_A_PART.some((part) => part.test(title)) || ON_A_BUDGET_SECTION.test(description)) {
    return { message: `prüfen (Abstimmung über einen Teil, z. B. Einzelplan oder Artikel): ${label}` };
  }
  if (ON_A_RECOMMENDATION.test(title)) {
    return { message: `prüfen (Richtung: Abstimmung über eine Beschlussempfehlung): ${label}` };
  }
  // a poll on a motion (often debated together with a bill) must not take the bill's result
  if (isPollOnRejection(title) && candidate.type === 'Gesetzgebung') {
    return { message: `prüfen (Abstimmung über einen Antrag, Vorgang ist ein Gesetz): ${label}` };
  }
  return {
    assign: candidate,
    message: `→ ${label}${isPollOnRejection(title) ? ', Ergebnis umgedreht (Ablehnung)' : ''}`,
  };
};
