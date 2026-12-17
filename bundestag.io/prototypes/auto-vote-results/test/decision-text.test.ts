// Schnitt des Beschlusstexts, wie in der Korrekturliste vom Dezember 2026 festgelegt (Protokollstellen aus WP 19).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decisionText } from '../src/decision-text.ts';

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
    decisionText(unit, before, '19/29396'),
    `Wir setzen die Abstimmungen zu der Beschlussempfehlung des Ausschusses für Bau, Wohnen, Stadtentwicklung und Kommunen auf Drucksache 19/29396 fort. […] ${unit}`,
  );
  // nicht bei einer anderen Beschlussempfehlung und nicht, wenn der Aufruf einen anderen Antrag nennt
  assert.equal(decisionText(unit, before, '19/11111'), unit);
  assert.equal(
    decisionText(
      unit,
      'Wir kommen zur Abstimmung über die Beschlussempfehlung des Ausschusses für Bau, Wohnen, Stadtentwicklung und Kommunen zu dem Antrag der Fraktion der AfD mit dem Titel „Anpassung der Musterbauordnung“.',
    ),
    unit,
  );
});

test('Fußnote ohne Leerzeichen vor dem Aufruf wird abgeschnitten (20/66)', () => {
  const unit = `Unter Buchstabe e empfiehlt der Ausschuss die Ablehnung des Antrages der Fraktion Die Linke auf Drucksache 20/3901. ${VOTE}`;
  const t = decisionText(
    unit,
    'Das Ergebnis der Abstimmung wird Ihnen später bekannt gegeben.2 Ergebnis Seite 7493 C Wir setzen nun die Abstimmung zur Beschlussempfehlung des Ausschusses für Arbeit und Soziales auf Drucksache 20/4360 fort.',
    '20/4360',
  );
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
