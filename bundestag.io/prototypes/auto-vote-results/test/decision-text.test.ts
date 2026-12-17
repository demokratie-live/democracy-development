// Schnitt des Beschlusstexts (Regeln aus der Korrekturliste vom Dezember 2026, dazu der einleitende Satz) und die Prüfung,
// ob der Aufruf zum Vorgang gehört. Protokollstellen aus WP 19 bis 21, in Klammern Wahlperiode/Sitzung.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decisionText, ownCall, repeated, untilNextItem } from '../src/decision-text.ts';

const VOTE =
  'Wer stimmt für diese Beschlussempfehlung? – Wer stimmt dagegen? – Wer enthält sich? – Dann ist diese Beschlussempfehlung bei Enthaltung der Fraktion Bündnis 90/Die Grünen gegen die Stimmen der Fraktionen der FDP und der Linken mit den Stimmen der übrigen Fraktionen des Hauses angenommen.';

test('Aufruf mitten im Satz: ab "Der Ausschuss empfiehlt", nicht ab "unter Buchstabe b" oder der Überschrift (19/236)', () => {
  const t = decisionText(
    'Tagesordnungspunkt 45 ff: Beratung der Beschlussempfehlung und des Berichts des Ausschusses für Inneres und Heimat (4. Ausschuss) zu dem Antrag der Abgeordneten Luise Amtsberg, Claudia Roth (Augsburg), Filiz Polat, weiterer Abgeordneter und der Fraktion BÜNDNIS 90/DIE GRÜNEN Menschenwürdige Unterbringung an den europäischen Außengrenzen und faire Asylverfahren sicherstellen Drucksachen 19/27869, 19/31055 Buchstabe b Der Ausschuss empfiehlt unter Buchstabe b seiner Beschlussempfehlung auf Drucksache 19/31055, den Antrag der Fraktion Bündnis 90/Die Grünen auf Drucksache 19/27869 abzulehnen. Wer stimmt für diese Beschlussempfehlung? – Fraktionen von SPD, CDU/CSU, AfD und FDP. Wer stimmt dagegen? – Fraktionen Die Linke und Bündnis 90/Die Grünen. Enthaltungen? – Gibt es keine. Die Beschlussempfehlung ist damit angenommen.',
  );
  assert.match(t, /^Der Ausschuss empfiehlt unter Buchstabe b seiner Beschlussempfehlung auf Drucksache 19\/31055/);
  assert.match(t, /Die Beschlussempfehlung ist damit angenommen\.$/);
});

test('"Weiterhin empfiehlt der Ausschuss unter Buchstabe c …" bleibt ganz', () => {
  const t = decisionText(
    `Weiterhin empfiehlt der Ausschuss unter Buchstabe c seiner Beschlussempfehlung die Ablehnung des Antrags der Fraktion Die Linke auf Drucksache 19/9912 mit dem Titel „Prekäre Bedingungen in der Psychotherapeutenausbildung sofort beenden und Verfahrensvielfalt im Studium gewährleisten“. ${VOTE}`,
  );
  assert.match(t, /^Weiterhin empfiehlt der Ausschuss unter Buchstabe c/);
});

test('"Unter Buchstabe g empfiehlt der Ausschuss …": Aufruf derselben Beschlussempfehlung voranstellen (19/228)', () => {
  const unit = `Unter Buchstabe g empfiehlt der Ausschuss die Ablehnung des Antrags der Fraktion Die Linke auf Drucksache 19/22594 mit dem Titel „Ausverkauf der Städte stoppen – Vorkaufsrecht stärken, Umwandlungen verbieten“. ${VOTE}`;
  const before =
    'Wir setzen die Abstimmungen zu der Beschlussempfehlung des Ausschusses für Bau, Wohnen, Stadtentwicklung und Kommunen auf Drucksache 19/29396 fort. Unter Buchstabe f seiner Beschlussempfehlung empfiehlt der Ausschuss die Ablehnung des Antrags der Fraktion der FDP auf Drucksache 19/26190. Wer stimmt für diese Beschlussempfehlung? – Die Beschlussempfehlung ist angenommen.';
  assert.equal(
    decisionText(unit, { before, beNumber: '19/29396' }),
    `Wir setzen die Abstimmungen zu der Beschlussempfehlung des Ausschusses für Bau, Wohnen, Stadtentwicklung und Kommunen auf Drucksache 19/29396 fort. […] ${unit}`,
  );
  // nicht bei einer anderen Beschlussempfehlung und nicht, wenn der Aufruf einen anderen Antrag nennt
  assert.equal(decisionText(unit, { before, beNumber: '19/11111' }), unit);
  assert.equal(
    decisionText(unit, {
      before:
        'Wir kommen zur Abstimmung über die Beschlussempfehlung des Ausschusses für Bau, Wohnen, Stadtentwicklung und Kommunen zu dem Antrag der Fraktion der AfD mit dem Titel „Anpassung der Musterbauordnung“. Wer stimmt dafür? – Die Beschlussempfehlung ist angenommen.',
    }),
    unit,
  );
});

test('Fußnote ohne Leerzeichen vor dem Aufruf wird abgeschnitten (20/66)', () => {
  const unit = `Unter Buchstabe e empfiehlt der Ausschuss die Ablehnung des Antrages der Fraktion Die Linke auf Drucksache 20/3901. ${VOTE}`;
  const t = decisionText(unit, {
    before:
      'Das Ergebnis der Abstimmung wird Ihnen später bekannt gegeben.2 Ergebnis Seite 7493 C Wir setzen nun die Abstimmung zur Beschlussempfehlung des Ausschusses für Arbeit und Soziales auf Drucksache 20/4360 fort.',
    beNumber: '20/4360',
  });
  assert.match(t, /^Wir setzen nun die Abstimmung zur Beschlussempfehlung/);
});

test('ohne Aufruf: ab der ersten Frage, nicht mitten in der Überschrift (19/230)', () => {
  const t = decisionText(
    'Zusatzpunkt 8 e: Beratung des Antrags der Abgeordneten Gyde Jensen, Alexander Graf Lambsdorff, Olaf in der Beek, weiterer Abgeordneter und der Fraktion der FDP Gesundheit und Chancen von Frauen und Mädchen weltweit stärken – Zugang und Aufklärung über Menstruationshygieneprodukte fördern Drucksache 19/29757 Wer stimmt für diesen Antrag? – Wer stimmt dagegen? – Enthaltungen? – Keine. Dann ist dieser Antrag gegen die Stimmen der Fraktionen der FDP, Bündnis 90/Die Grünen und der Fraktion Die Linke mit den Stimmen der übrigen Fraktionen des Hauses abgelehnt.',
  );
  assert.match(t, /^Wer stimmt für diesen Antrag\?/);
});

test('Schlussabstimmung: ab "Dritte Beratung und Schlussabstimmung.", Zwischenrufe entfernt', () => {
  const t = decisionText(
    'Dritte Beratung und Schlussabstimmung. Ich bitte diejenigen, die dem Gesetzentwurf zustimmen wollen, sich zu erheben. [(Beifall bei der SPD)] – Das sind die Koalitionsfraktionen. Wer stimmt dagegen? – Das ist die AfD. Wer enthält sich? – Grüne und Linke. Der Gesetzentwurf ist angenommen.',
  );
  assert.equal(
    t,
    'Dritte Beratung und Schlussabstimmung. Ich bitte diejenigen, die dem Gesetzentwurf zustimmen wollen, sich zu erheben. – Das sind die Koalitionsfraktionen. Wer stimmt dagegen? – Das ist die AfD. Wer enthält sich? – Grüne und Linke. Der Gesetzentwurf ist angenommen.',
  );
});

test('einleitender Satz direkt vor der Empfehlung gehört dazu, auch nach "– " (21/22)', () => {
  const unit =
    'Danke sehr. – Wir kommen zur Abstimmung über die Beschlussempfehlung des Finanzausschusses zu dem Antrag der Fraktion Die Linke mit dem Titel „Mehrwertsteuer auf Grundnahrungsmittel, Hygieneprodukte und auf Bus und Bahn“ abschaffen. Der Ausschuss empfiehlt in seiner Beschlussempfehlung auf Drucksache 21/1583, den Antrag der Fraktion Die Linke auf Drucksache 21/135 abzulehnen. Wer stimmt für diese Beschlussempfehlung? – Gegenprobe! – Enthaltungen? – Die Beschlussempfehlung ist mit den Stimmen der Fraktionen der CDU/CSU, SPD und AfD angenommen worden bei Ablehnung der Linken und Enthaltung der Grünen.';
  assert.match(
    decisionText(unit, { docs: ['21/135', '21/1583'] }),
    /^Wir kommen zur Abstimmung über die Beschlussempfehlung des Finanzausschusses zu dem Antrag der Fraktion Die Linke mit dem Titel „Mehrwertsteuer[^“]*“ abschaffen\. Der Ausschuss empfiehlt/,
  );
  // nicht, wenn der Satz eine fremde Drucksache nennt
  assert.match(
    decisionText(unit.replace('Finanzausschusses', 'Finanzausschusses auf Drucksache 21/999'), {
      docs: ['21/135', '21/1583'],
    }),
    /^Der Ausschuss empfiehlt/,
  );
});

test('"Der Innenausschuss empfiehlt …" ist ein Aufruf, die Überschrift "Zweite und dritte Beratung" nicht (21/47)', () => {
  const t = decisionText(
    'Ich rufe auf Tagesordnungspunkt 35b: Zweite und dritte Beratung des von den Abgeordneten Stephan Brandner, Adam Balten, Marc Bernhard, weiteren Abgeordneten und der Fraktion der AfD eingebrachten Entwurfs eines Gesetzes zur Einführung der Haftung von Bundesministern bei Amtspflichtverletzungen Drucksache 21/332 Beschlussempfehlung und Bericht des Innenausschusses (4. Ausschuss) Drucksache 21/2926 Der Innenausschuss empfiehlt in seiner Beschlussempfehlung auf der Drucksache 21/2926, den Gesetzentwurf der Fraktion der AfD auf Drucksache 21/332 abzulehnen. Ich bitte diejenigen, die dem Gesetzentwurf zustimmen wollen, um das Handzeichen. – Das ist die AfD-Fraktion. Wer stimmt dagegen? – Das sind alle anderen. Wer möchte sich enthalten? – Das ist niemand. Damit ist der Gesetzentwurf in seiner zweiten Beratung abgelehnt.',
  );
  assert.match(t, /^Der Innenausschuss empfiehlt in seiner Beschlussempfehlung/);
});

test('"Wir kommen zur dritten Beratung und Schlussabstimmung." als ganzer Satz (21/14)', () => {
  const t = decisionText(
    'Wir kommen zur dritten Beratung und Schlussabstimmung. Ich bitte diejenigen, die dem Gesetzentwurf zustimmen wollen, sich zu erheben. – Union, AfD und SPD. Nun mögen sich diejenigen erheben, die dagegen stimmen wollen. – Das ist die Fraktion Die Linke. Und diejenigen sollen sich erheben, die sich enthalten wollen. – Das sind Bündnis 90/Die Grünen. Damit ist der Gesetzentwurf angenommen.',
  );
  assert.match(t, /^Wir kommen zur dritten Beratung und Schlussabstimmung\. Ich bitte/);
});

test('Aufruf gehört zum Vorgang: eigene Vorlage genannt, sonst keine fremde Drucksache und kein anderer Buchstabe', () => {
  // 19/229: namentliche Abstimmung über 19/28804, danach Handzeichen über einen anderen Antrag
  assert.equal(
    ownCall(
      'Wir kommen nun zur Abstimmung über die Beschlussempfehlung des Auswärtigen Ausschusses zu dem Antrag der Fraktion Bündnis 90/Die Grünen mit dem Titel „Neuausrichtung der europäischen und deutschen Sahelpolitik“. Der Ausschuss empfiehlt in seiner Beschlussempfehlung auf Drucksache 19/27268, den Antrag der Fraktion Bündnis 90/Die Grünen auf Drucksache 19/23986 abzulehnen. Wer stimmt für diese Beschlussempfehlung? – Die Beschlussempfehlung ist angenommen.',
      ['19/28804'],
      '19/29433',
    ),
    false,
  );
  // 19/160: Buchstabe g gesucht, Buchstabe h derselben Beschlussempfehlung erwischt
  assert.equal(
    ownCall(
      'Wir setzen jetzt die Abstimmung zu der Beschlussempfehlung des Ausschusses für Arbeit und Soziales auf der Drucksache 19/19204 fort. Der Ausschuss empfiehlt unter Buchstabe h seiner Beschlussempfehlung die Ablehnung des Antrags der Fraktion Bündnis 90/Die Grünen auf der Drucksache 19/18939. Wer stimmt für diese Beschlussempfehlung?',
      ['19/18705'],
      '19/19204',
      'g',
    ),
    false,
  );
  // 19/236: Antrag genannt, Buchstabe und Beschlussempfehlung weichen von der Statuszeile ab
  assert.equal(
    ownCall(
      'Der Ausschuss empfiehlt unter Buchstabe c seiner Beschlussempfehlung auf Drucksache 19/31011, den Antrag der Fraktion der FDP auf Drucksache 19/27120 abzulehnen. Wer stimmt für diese Beschlussempfehlung?',
      ['19/27120'],
      '19/31012',
      'b',
    ),
    true,
  );
  assert.equal(ownCall('Dritte Beratung und Schlussabstimmung. Ich bitte diejenigen, …', ['21/319'], '21/639'), true);
});

test('Wiederholung nach dem Ergebnis wird erkannt, Floskeln nicht (19/202)', () => {
  const after = untilNextItem(
    ' – Okay. Also noch mal. – Ich war zu schnell. Bitte um Nachsicht! – Gut, also: Es stimmen dafür CDU/CSU, SPD, AfD und FDP. Es stimmen dagegen Bündnis 90/Die Grünen und Linke. Enthaltungen? – Keine. Die Beschlussempfehlung ist trotzdem angenommen. Der Ausschuss empfiehlt unter Buchstabe a seiner Beschlussempfehlung …',
  );
  assert.equal(repeated(after), true);
  assert.equal(
    repeated(untilNextItem(' Ich wiederhole mich: Ich bitte jetzt alle Kolleginnen und Kollegen, Platz zu nehmen.')),
    false,
  );
  assert.equal(
    repeated(untilNextItem(' Ich möchte noch mal Danke sagen an die Mitarbeiterinnen und Mitarbeiter.')),
    false,
  );
  // der nächste Gegenstand zählt nicht
  assert.equal(
    repeated(
      untilNextItem(' Wir stimmen nun über den Entschließungsantrag auf Drucksache 21/3346 ab. Wer stimmt dafür?'),
    ),
    false,
  );
});
