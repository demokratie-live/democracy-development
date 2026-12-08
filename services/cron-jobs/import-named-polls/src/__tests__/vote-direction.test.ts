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
