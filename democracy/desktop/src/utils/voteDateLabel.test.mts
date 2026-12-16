import assert from 'node:assert/strict';
import { test } from 'node:test';

import { voteDateLabel } from './voteDateLabel.ts';

test('zeigt das Datum, wenn voteDate gesetzt ist', () => {
  assert.equal(voteDateLabel({ voteDate: '2026-11-27T10:00:00Z', currentStatus: 'Überwiesen' }), '27.11.2026');
});

test('zeigt „abgestimmt“ bei Ergebnis ohne Datum', () => {
  assert.equal(
    voteDateLabel({ completed: true, voteDate: null, currentStatus: 'Verkündet', voteResults: { yes: 318, no: 284 } }),
    'abgestimmt',
  );
  assert.equal(
    voteDateLabel({ voteDate: null, currentStatus: 'Überwiesen', voteResults: { yes: 316, no: 260 } }),
    'abgestimmt',
  );
});

test('zeigt „abgestimmt“ bei Status nach einer Abstimmung', () => {
  for (const currentStatus of [
    'Abgelehnt',
    'Bundesrat hat Zustimmung versagt',
    'Im Vermittlungsverfahren',
    'Für nichtig erklärt',
  ]) {
    assert.equal(voteDateLabel({ voteDate: null, currentStatus }), 'abgestimmt', currentStatus);
  }
});

test('zeigt „keine Abstimmung“ bei beendeten Vorgängen ohne Abstimmung', () => {
  for (const currentStatus of ['Erledigt durch Ablauf der Wahlperiode', 'Zurückgezogen', 'Für erledigt erklärt']) {
    assert.equal(
      voteDateLabel({ completed: true, voteDate: null, currentStatus, voteResults: null }),
      'keine Abstimmung',
      currentStatus,
    );
  }
});

test('zeigt „Termin noch offen“ bei laufenden Vorgängen', () => {
  assert.equal(
    voteDateLabel({ completed: false, voteDate: null, currentStatus: 'Beschlussempfehlung liegt vor' }),
    'Termin noch offen',
  );
  assert.equal(voteDateLabel({ voteDate: null, currentStatus: 'Überwiesen' }), 'Termin noch offen');
  // „Einbringung abgelehnt“ ist keine Abstimmung im Bundestag
  assert.equal(
    voteDateLabel({ completed: false, voteDate: null, currentStatus: 'Einbringung abgelehnt' }),
    'Termin noch offen',
  );
});
