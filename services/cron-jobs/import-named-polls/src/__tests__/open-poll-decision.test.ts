import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { decideAssignment, OpenPollCandidate } from '../open-poll-decision';

const candidate = (type: string, procedureId = '326135'): OpenPollCandidate => ({
  procedureId,
  title: 'Medizinische Versorgung von Asylbewerbern',
  type,
  entered: false,
});

const decide = (title: string, candidates: OpenPollCandidate[], openPollsOnCandidate = 1, description = '') =>
  decideAssignment({ title, description, candidates, documentIds: ['21/1234'], openPollsOnCandidate });

describe('decideAssignment', () => {
  it('assigns a poll on a recommendation to reject a motion and says the result is swapped (967)', () => {
    const result = decide('Ablehnung eines Antrags zur medizinischen Versorgung von Asylbewerbern', [
      candidate('Antrag'),
    ]);
    assert.equal(result.assign?.procedureId, '326135');
    assert.match(result.message, /^→ 326135 .*, Ergebnis umgedreht \(Ablehnung\)$/);
  });

  it('assigns a poll on the bill itself without swapping (966)', () => {
    const result = decide('Gesetzentwurf zur Bekämpfung überhöhter Mieten', [candidate('Gesetzgebung')]);
    assert.equal(result.assign?.procedureId, '326135');
    assert.doesNotMatch(result.message, /umgedreht/);
  });

  it('assigns a whole-bill poll whose title mentions an article of the Grundgesetz (971)', () => {
    const result = decide('Gesetzentwurf zur Änderung des Artikels 143h des Grundgesetzes', [
      candidate('Gesetzgebung'),
    ]);
    assert.ok(result.assign);
  });

  it('leaves polls on a part of a bill to a person (1047 Einzelplan, 1023 articles, 2nd reading)', () => {
    for (const [title, description] of [
      ['Haushalt 2027: Geschäftsbereich des Bundeskanzleramts', ''],
      ['Tankrabatt (Art. 11, 12 und 13 Abs. 4 Energiesteuergesetz)', ''],
      ['Änderung des Siebten Buches Sozialgesetzbuch (Artikel 3)', ''],
      ['Organspende: Einführung der Widerspruchsregelung (2. Lesung)', ''],
      ['Haushaltsgesetz 2027', 'Einzelplan 04 – Bundeskanzlerin und Bundeskanzleramt, Drucksache 21/7300'],
    ]) {
      const result = decide(title, [candidate('Gesetzgebung')], 1, description);
      assert.equal(result.assign, undefined, title);
      assert.match(result.message, /^prüfen \(Abstimmung über einen Teil/, title);
    }
  });

  it('assigns the 3rd reading', () => {
    const result = decide('Organspende: Einführung der Widerspruchsregelung (3. Lesung)', [candidate('Gesetzgebung')]);
    assert.ok(result.assign);
  });

  it('leaves a poll on a recommendation alone: the title does not say which way', () => {
    const result = decide('Beschlussempfehlung zu einem Antrag zur Rentenpolitik', [candidate('Antrag')]);
    assert.equal(result.assign, undefined);
    assert.match(result.message, /^prüfen \(Richtung: Abstimmung über eine Beschlussempfehlung\)/);
  });

  it('keeps any rejection poll off a bill', () => {
    for (const title of [
      'Ablehnung eines Antrags zur Aussetzung des Gesetzes',
      'Ablehnung eines AfD-Antrags zum Heizungsgesetz',
      'Ablehnung der Anträge zur Wehrpflicht',
    ]) {
      const result = decide(title, [candidate('Gesetzgebung')]);
      assert.equal(result.assign, undefined, title);
      assert.match(result.message, /Vorgang ist ein Gesetz/, title);
    }
  });

  it('leaves a procedure with several open polls to a person (budget 2027: 1047 and 1048)', () => {
    const result = decide('Haushaltsgesetz 2027', [candidate('Gesetzgebung')], 2);
    assert.equal(result.assign, undefined);
    assert.match(result.message, /^mehrere Abstimmungen zu 326135/);
  });

  it('reports no or several candidates', () => {
    assert.equal(decide('Antrag', []).message, 'offen: kein Vorgang (Drucksachen 21/1234)');
    const two = decide('Antrag', [candidate('Antrag'), candidate('Antrag', '1')]);
    assert.equal(two.assign, undefined);
    assert.match(two.message, /^mehrdeutig: 326135, 1/);
  });
});
