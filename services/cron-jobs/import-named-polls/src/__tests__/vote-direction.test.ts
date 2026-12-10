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

describe('voteDirection, poll assigned by hand', () => {
  it('does not swap when the history has no named vote and nothing was set (e.g. 322910, 133 yes / 440 no)', () => {
    const direction = voteDirection({ history: [], currentStatus: 'Abgelehnt' }, true, 133, 440);
    assert.deepEqual(direction, {
      votingDocument: VotingDocument.MainDocument,
      votingRecommendation: true,
      decisionText: '',
    });
    assert.equal(swaps(direction), false);
  });

  it('does not swap for a procedure without history at all', () => {
    const direction = voteDirection({ history: undefined as never, currentStatus: 'Überwiesen' }, true, 308, 190);
    assert.equal(swaps(direction), false);
  });

  it('keeps what the editor set, including the text', () => {
    const direction = voteDirection(
      {
        history: [],
        currentStatus: 'Abgelehnt',
        customData: {
          voteResults: {
            votingDocument: 'recommendedDecision',
            votingRecommendation: false,
            decisionText: 'Ablehnung der Vorlage',
          },
        },
      },
      true,
      440,
      133,
    );
    assert.equal(swaps(direction), true);
    assert.equal(direction.decisionText, 'Ablehnung der Vorlage');
  });
});

describe('voteDirection, poll assigned by hand without a direction from the editor', () => {
  // review of WP 21 (10.12.2026): 967, 968 and 983 came out the wrong way round, the app showed 434,
  // 436 and 444 yes for the AfD motions that the Bundestag had rejected
  it('swaps a poll on a recommendation to reject (967, 434 yes / 132 no)', () => {
    const direction = voteDirection(
      { history: [], currentStatus: 'Abgelehnt' },
      true,
      434,
      132,
      'Ablehnung eines Antrags zur medizinischen Versorgung von Asylbewerbern',
    );
    assert.deepEqual(direction, {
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
      assert.equal(
        swaps(voteDirection({ history: [], currentStatus: 'Abgelehnt' }, true, 436, 140, title)),
        true,
        title,
      );
    }
  });

  it('does not swap a poll on the bill or motion itself (966, 1012)', () => {
    for (const title of [
      'Gesetzentwurf zur Bekämpfung überhöhter Mieten',
      'Einführung eines allgemeinen Straßen-Tempolimits von 130 km/h',
      'Antrag zur Besteuerung von Luxusflügen',
    ]) {
      assert.equal(
        swaps(voteDirection({ history: [], currentStatus: 'Abgelehnt' }, true, 137, 440, title)),
        false,
        title,
      );
    }
  });

  it('keeps an editor\'s "do not swap" over the title', () => {
    const direction = voteDirection(
      {
        history: [],
        currentStatus: 'Abgelehnt',
        customData: { voteResults: { votingDocument: 'mainDocument', votingRecommendation: true } },
      },
      true,
      434,
      132,
      'Ablehnung eines Antrags zur medizinischen Versorgung von Asylbewerbern',
    );
    assert.equal(swaps(direction), false);
  });

  it('ignores the title for a poll the import matched itself', () => {
    const procedure = { history: [], currentStatus: 'Angenommen' };
    const title = 'Ablehnung eines Antrags zur medizinischen Versorgung von Asylbewerbern';
    assert.deepEqual(voteDirection(procedure, false, 132, 434, title), voteDirection(procedure, false, 132, 434));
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
