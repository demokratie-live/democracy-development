import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { voteDirection, VotingDocument } from '../vote-direction';

// What sync-procedures does with it: swap yes and no for recommendedDecision + false
const swaps = ({ votingDocument, votingRecommendation }: ReturnType<typeof voteDirection>) =>
  votingDocument === VotingDocument.RecommendedDecision && votingRecommendation === false;

const NAMED = {
  type: 'Namentliche Abstimmung',
  tenor: 'Ablehnung der Vorlage',
  comment: 'Annahme der Beschlussempfehlung auf Ablehnung',
};

const NO_HISTORY = { history: [], currentStatus: 'Abgelehnt' };
const REJECTION = 'Ablehnung eines Antrags zur medizinischen Versorgung von Asylbewerbern';

describe('voteDirection, poll assigned by hand', () => {
  it('does not swap a poll on the bill itself (322910: 133 yes / 440 no, no named vote in the history)', () => {
    const direction = voteDirection(
      NO_HISTORY,
      true,
      133,
      440,
      'Streichung des Straftatbestandes der Politikerbeleidigung',
    );
    assert.deepEqual(direction, {
      votingDocument: VotingDocument.MainDocument,
      votingRecommendation: true,
      decisionText: '',
    });
  });

  it('does not swap for a procedure without history and without a title', () => {
    const direction = voteDirection({ history: undefined as never, currentStatus: 'Überwiesen' }, true, 308, 190);
    assert.equal(swaps(direction), false);
  });

  // review of WP 21 (10.12.2026): 967, 968 and 983 came out the wrong way round, the app showed 434,
  // 436 and 444 yes for the AfD motions that the Bundestag had rejected
  it('swaps a poll on a recommendation to reject (967, 434 yes / 132 no)', () => {
    assert.deepEqual(voteDirection(NO_HISTORY, true, 434, 132, REJECTION), {
      votingDocument: VotingDocument.RecommendedDecision,
      votingRecommendation: false,
      decisionText: '',
    });
  });

  it('knows the other titles of such polls', () => {
    for (const title of [
      'Ablehnung des Antrags der Linken "Krankenversicherte entlasten"',
      'Ablehnung der Streichung von Erbschaftsteuer-Privilegien',
      ' Ablehnung eines Antrags zur Agrardieselrückerstattung',
    ]) {
      assert.equal(swaps(voteDirection(NO_HISTORY, true, 436, 140, title)), true, title);
    }
  });

  it('does not swap a poll on the bill or motion itself (966, 1012)', () => {
    for (const title of [
      'Gesetzentwurf zur Bekämpfung überhöhter Mieten',
      'Einführung eines allgemeinen Straßen-Tempolimits von 130 km/h',
      'Antrag zur Besteuerung von Luxusflügen',
    ]) {
      assert.equal(swaps(voteDirection(NO_HISTORY, true, 137, 440, title)), false, title);
    }
  });

  it('ignores a direction left in voteResults by a hand entry or an earlier poll', () => {
    // a hand entry "Abstimmung über: Antrag" on the motion, then 967 assigned: still swapped
    const motion = {
      ...NO_HISTORY,
      customData: { voteResults: { votingDocument: 'mainDocument', votingRecommendation: true } },
    };
    assert.equal(swaps(voteDirection(motion, true, 434, 132, REJECTION)), true);
    // a hand entry "Beschlussempfehlung + umdrehen" on the Tempolimit bill, then 1012 assigned: not swapped
    const bill = {
      ...NO_HISTORY,
      customData: { voteResults: { votingDocument: 'recommendedDecision', votingRecommendation: false } },
    };
    const tempolimit = 'Einführung eines allgemeinen Straßen-Tempolimits von 130 km/h';
    assert.equal(swaps(voteDirection(bill, true, 137, 467, tempolimit)), false);
  });

  it('follows the editor ("Ergebnis umdrehen") over the title, both ways, and keeps the text', () => {
    const editor = (swap: boolean) => ({
      ...NO_HISTORY,
      customData: { namedPoll: { swap }, voteResults: { decisionText: 'Ablehnung der Vorlage' } },
    });
    assert.equal(swaps(voteDirection(editor(false), true, 434, 132, REJECTION)), false);
    const flipped = voteDirection(editor(true), true, 440, 133, 'Gesetzentwurf zur Streichung');
    assert.equal(swaps(flipped), true);
    assert.equal(flipped.decisionText, 'Ablehnung der Vorlage');
  });

  it('treats a cleared choice (null) as no choice', () => {
    const cleared = { ...NO_HISTORY, customData: { namedPoll: { swap: null } } };
    assert.equal(swaps(voteDirection(cleared, true, 434, 132, REJECTION)), true);
  });

  it('ignores the title for a poll the import matched itself', () => {
    const procedure = { history: [], currentStatus: 'Angenommen' };
    assert.deepEqual(voteDirection(procedure, false, 132, 434, REJECTION), voteDirection(procedure, false, 132, 434));
  });
});

describe('voteDirection, poll matched by the import (unchanged rules)', () => {
  it('swaps when the named vote was on a recommendation to reject', () => {
    const direction = voteDirection(
      {
        history: [
          { decision: [NAMED] },
          { initiator: '2. Beratung: Beschlussempfehlung und Bericht', abstract: 'Empfehlung: Ablehnung der Vorlage' },
        ] as never,
        currentStatus: 'Abgelehnt',
      },
      false,
      440,
      133,
    );
    assert.equal(direction.votingDocument, VotingDocument.RecommendedDecision);
  });

  it('uses the recommendation to adopt', () => {
    const direction = voteDirection(
      {
        history: [
          { decision: [NAMED] },
          { initiator: 'Beschlussempfehlung und Bericht', abstract: 'Empfehlung: Annahme der Vorlage' },
        ] as never,
        currentStatus: 'Angenommen',
      },
      false,
      308,
      190,
    );
    assert.equal(direction.votingRecommendation, true);
    assert.equal(swaps(direction), false);
  });
});
