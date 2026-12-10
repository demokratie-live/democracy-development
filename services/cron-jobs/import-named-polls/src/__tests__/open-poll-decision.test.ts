import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { decideAssignment, OpenPollCandidate } from '../open-poll-decision';
import { voteDirection, VotingDocument } from '../vote-direction';

// a candidate as match-open-polls builds it: swapped is what the import will do after assigning
const candidate = (
  type: string,
  pollTitle: string,
  voteResults?: { votingDocument?: string; votingRecommendation?: boolean },
): OpenPollCandidate => {
  const direction = voteDirection(
    { history: [], currentStatus: 'Abgelehnt', customData: { voteResults } },
    true,
    0,
    0,
    pollTitle,
  );
  return {
    procedureId: '326135',
    title: 'Medizinische Versorgung von Asylbewerbern',
    type,
    entered: false,
    swapped:
      direction.votingDocument === VotingDocument.RecommendedDecision && direction.votingRecommendation === false,
  };
};

const decide = (title: string, candidates: OpenPollCandidate[], openPollsOnCandidate = 1) =>
  decideAssignment({ title, candidates, documentIds: ['21/1234'], openPollsOnCandidate });

describe('decideAssignment', () => {
  it('assigns a poll on a recommendation to reject a motion and says the result is swapped (967)', () => {
    const title = 'Ablehnung eines Antrags zur medizinischen Versorgung von Asylbewerbern';
    const result = decide(title, [candidate('Antrag', title)]);
    assert.equal(result.assign?.procedureId, '326135');
    assert.equal(result.assign?.swapped, true);
    assert.match(result.message, /Ergebnis umgedreht \(Ablehnung\)$/);
  });

  it('assigns a poll on the bill itself without swapping (966)', () => {
    const title = 'Gesetzentwurf zur Bekämpfung überhöhter Mieten';
    const result = decide(title, [candidate('Gesetzgebung', title)]);
    assert.equal(result.assign?.swapped, false);
    assert.doesNotMatch(result.message, /umgedreht/);
  });

  it('leaves a rejection poll alone when the procedure says "do not swap"', () => {
    const title = 'Ablehnung eines Antrags zur Abschaffung der CO2-Bepreisung';
    const result = decide(title, [
      candidate('Antrag', title, { votingDocument: 'mainDocument', votingRecommendation: true }),
    ]);
    assert.equal(result.assign, undefined);
    assert.match(result.message, /^prüfen \(Richtung im Vorgang: Ergebnis nicht umgedreht/);
  });

  it('leaves a bill poll alone when the procedure says "swap"', () => {
    const title = 'Gesetzentwurf zur Schwarzarbeitsbekämpfung';
    const result = decide(title, [
      candidate('Gesetzgebung', title, { votingDocument: 'recommendedDecision', votingRecommendation: false }),
    ]);
    assert.equal(result.assign, undefined);
    assert.match(result.message, /^prüfen \(Richtung im Vorgang: Ergebnis umgedreht/);
  });

  it('leaves a poll on a recommendation alone: the title does not say which way', () => {
    const title = 'Beschlussempfehlung zu einem Antrag zur Rentenpolitik';
    const result = decide(title, [candidate('Antrag', title)]);
    assert.equal(result.assign, undefined);
    assert.match(result.message, /^prüfen \(Richtung: Abstimmung über eine Beschlussempfehlung\)/);
  });

  it('keeps a motion poll off a bill', () => {
    const title = 'Ablehnung eines Antrags zur Aussetzung des Gesetzes';
    const result = decide(title, [candidate('Gesetzgebung', title)]);
    assert.equal(result.assign, undefined);
    assert.match(result.message, /Vorgang ist ein Gesetz/);
  });

  it('leaves a procedure with several open polls to a person (budget 2027: 1047 and 1048)', () => {
    const title = 'Haushaltsgesetz 2027';
    const result = decide(title, [candidate('Gesetzgebung', title)], 2);
    assert.equal(result.assign, undefined);
    assert.match(result.message, /^mehrere Abstimmungen zu 326135/);
  });

  it('reports no or several candidates', () => {
    assert.equal(decide('Antrag', []).message, 'offen: kein Vorgang (Drucksachen 21/1234)');
    const two = decide('Antrag', [
      candidate('Antrag', 'Antrag'),
      { ...candidate('Antrag', 'Antrag'), procedureId: '1' },
    ]);
    assert.equal(two.assign, undefined);
    assert.match(two.message, /^mehrdeutig: 326135, 1/);
  });
});
