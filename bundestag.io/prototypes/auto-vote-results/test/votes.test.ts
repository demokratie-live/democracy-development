// Protokollstellen: mit Sitzungsangabe wörtlich aus dem Protokoll, sonst nachgebildete Fälle, die der Parser absichtlich nicht übernimmt.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseUnit, splitUnits, flip, outcomeBySeats, useDate } from '../src/votes.ts';

test('Frage und Antwort, Gruppen in WP 20 (20/191)', () => {
  useDate('2024-10-10');
  const r = parseUnit(
    'Der Ausschuss empfiehlt in seiner Beschlussempfehlung auf Drucksache 20/9817, den Antrag der Fraktion der AfD auf Drucksache 20/8874 abzulehnen. Wer stimmt für diese Beschlussempfehlung? – Das sind die Koalitionsfraktionen, die CDU/CSU-Fraktion und die Gruppe Die Linke. Wer stimmt dagegen? – Das ist die AfD-Fraktion. Wer enthält sich? – Das ist die Gruppe BSW. Damit ist die Beschlussempfehlung angenommen.',
  );
  assert.deepEqual(r.votes, {
    SPD: 'YES',
    Grüne: 'YES',
    FDP: 'YES',
    Union: 'YES',
    Linke: 'YES',
    AfD: 'NO',
    BSW: 'ABSTINATION',
  });
  assert.equal(r.object, 'BE');
  assert.equal(r.source, 'QA');
  assert.equal(r.resultSentence, 'ANGENOMMEN');
  // auf den Antrag umgerechnet: Beschlussempfehlung "ablehnen" angenommen
  assert.equal(flip(r.votes).AfD, 'YES');
});

test('Fragen ohne Antworten, Ergebnis nur im Schlusssatz: einstimmig bei Enthaltung (19/7)', () => {
  useDate('2018-01-18');
  const r = parseUnit(
    'Wir kommen zur Abstimmung über den Antrag auf Drucksache 19/444 in der Sache. Wer stimmt für diesen Antrag? – Wer stimmt gegen diesen Antrag? – Wer enthält sich? – Bei Enthaltung der Linken ist der Antrag einstimmig angenommen.',
  );
  assert.equal(r.source, 'SUMMARY');
  assert.deepEqual(r.votes, { Union: 'YES', SPD: 'YES', AfD: 'YES', FDP: 'YES', Linke: 'ABSTINATION', Grüne: 'YES' });
  assert.equal(r.object, 'MAIN');
  assert.equal(r.emptyAnswer, false);
});

test('Schlusssatz mit "übrigen" in beliebiger Reihenfolge, dritte Beratung (19/218)', () => {
  useDate('2021-03-25');
  const r = parseUnit(
    'Dritte Beratung und Schlussabstimmung. Ich bitte diejenigen, die dem Gesetzentwurf zustimmen wollen, sich zu erheben. – Wer stimmt dagegen? – Wer enthält sich? – Ich sehe, dass der Gesetzentwurf in dritter Lesung mit den Stimmen der Koalitionsfraktionen gegen die Stimmen der AfD-Fraktion bei Enthaltung der übrigen Fraktionen des Hauses angenommen worden ist.',
  );
  assert.deepEqual(r.votes, {
    Union: 'YES',
    SPD: 'YES',
    AfD: 'NO',
    FDP: 'ABSTINATION',
    Linke: 'ABSTINATION',
    Grüne: 'ABSTINATION',
  });
});

test('"Alle" und "Enthaltungen gibt es auch nicht" (20/210)', () => {
  useDate('2025-01-30');
  const r = parseUnit(
    'Dritte Beratung und Schlussabstimmung. Ich bitte diejenigen, die dem Gesetzentwurf zustimmen wollen, sich zu erheben. – Das sind wiederum alle Fraktionen und auch die Gruppe Die Linke. Gibt es Gegenstimmen? – Das sehe ich nicht. – Enthaltungen gibt es auch nicht. Damit ist der Gesetzentwurf endgültig angenommen.',
  );
  for (const p of ['SPD', 'Union', 'Grüne', 'FDP', 'AfD', 'Linke'] as const) assert.equal(r.votes[p], 'YES');
});

test('einzelne Abgeordnete stimmen anders: nicht übernehmen', () => {
  useDate('2019-06-27');
  const r = parseUnit(
    'Wer stimmt für den Antrag? – Das sind die AfD-Fraktion und einzelne Abgeordnete der FDP. Wer stimmt dagegen? – Das sind die übrigen Fraktionen. Wer enthält sich? – Niemand. Der Antrag ist abgelehnt.',
  );
  assert.equal(r.deviants, true);
});

test('Nachfrage nach der Abstimmung: als unregelmäßig markieren', () => {
  useDate('2019-06-27');
  const r = parseUnit(
    'Wer stimmt für die Beschlussempfehlung? – Das sind CDU/CSU, SPD und FDP. Wer stimmt dagegen? – Das sind Linke und Grüne. Wer enthält sich? – Die AfD hatte auch zugestimmt? – Gut. Dann ist die Beschlussempfehlung angenommen.',
  );
  assert.equal(r.irregular, true);
});

test('Fraktion nimmt nicht teil: als abwesend markieren', () => {
  useDate('2023-03-16');
  const r = parseUnit(
    'Wer stimmt für die Beschlussempfehlung? – Das sind die Koalitionsfraktionen und die CDU/CSU-Fraktion. Wer stimmt dagegen? – Das ist die AfD-Fraktion. Wer enthält sich? – Die Fraktion Die Linke nimmt an der Abstimmung nicht teil. Die Beschlussempfehlung ist angenommen.',
  );
  assert.equal(r.absent, true);
});

test('Abstimmung wiederholt: als Korrektur markieren', () => {
  useDate('2023-03-16');
  const r = parseUnit(
    'Wer stimmt für den Gesetzentwurf? – Wir müssen die Abstimmung wiederholen. Wer stimmt für den Gesetzentwurf? – Das sind die Koalitionsfraktionen. Wer stimmt dagegen? – Das sind CDU/CSU und AfD. Wer enthält sich? – Die Linke. Der Gesetzentwurf ist angenommen.',
  );
  assert.equal(r.correction, true);
});

test('zwei Aufrufe ohne Ergebnissatz dazwischen werden getrennt; die dritte Beratung erbt die Drucksachen', () => {
  useDate('2025-06-26');
  const units = splitUnits(
    'Wir kommen zur Abstimmung über den Gesetzentwurf auf Drucksache 21/100. Der Ausschuss empfiehlt in seiner Beschlussempfehlung auf Drucksache 21/200, den Gesetzentwurf anzunehmen. Ich bitte diejenigen, die dem Gesetzentwurf zustimmen wollen, um das Handzeichen. – Das sind die Koalitionsfraktionen. Wer stimmt dagegen? – Das ist die AfD. Wer enthält sich? – Das sind Grüne und Linke. Dritte Beratung und Schlussabstimmung. Ich bitte diejenigen, die dem Gesetzentwurf zustimmen wollen, sich zu erheben. – Das sind die Koalitionsfraktionen. Wer stimmt dagegen? – Das ist die AfD. Wer enthält sich? – Das sind Grüne und Linke. Der Gesetzentwurf ist angenommen.',
  );
  assert.equal(units.length, 2);
  assert.deepEqual(units[0].docs, ['21/100', '21/200']);
  assert.match(units[1].text, /^Dritte Beratung/);
  assert.equal(units[1].inherited, true);
  assert.deepEqual(units[1].docs, ['21/100', '21/200']);
  assert.deepEqual(parseUnit(units[1].text).votes, {
    Union: 'YES',
    SPD: 'YES',
    AfD: 'NO',
    Grüne: 'ABSTINATION',
    Linke: 'ABSTINATION',
  });
});

test('Mehrheit nach Sitzen', () => {
  useDate('2025-06-26');
  assert.equal(outcomeBySeats({ Union: 'YES', SPD: 'YES', AfD: 'NO', Grüne: 'NO', Linke: 'NO' }), 'ANGENOMMEN');
  assert.equal(outcomeBySeats({ Union: 'NO', SPD: 'NO', AfD: 'YES', Grüne: 'ABSTINATION', Linke: 'NO' }), 'ABGELEHNT');
});
