// Beschlusstext (decisionText): der Ausschnitt einer Abstimmung, wie er gespeichert und in der App gezeigt wird.
// Er beginnt mit dem ganzen Satz, der die Abstimmung aufruft ("Der Ausschuss empfiehlt unter Buchstabe a …",
// "Dritte Beratung und Schlussabstimmung.", "Wir kommen zur Abstimmung über …"), und endet mit dem Ergebnissatz.
// Steht direkt vor der Empfehlung des Ausschusses ein einleitender Satz zu derselben Vorlage ("Wir kommen zur Abstimmung
// über die Beschlussempfehlung … zu dem Antrag … mit dem Titel …"), gehört er dazu.
import { normalize } from './votes.ts';

export const FIRST_QUESTION =
  /Wer stimmt|Wer ist (?:für|dafür)|Wer enthält|Gegenprobe|die (?:dem|der|den) [^.?]{0,120}zustimmen wollen|Wer (?:dem|der) [^.?]{0,120}zustimmen will/;
const RECOMMENDS = String.raw`Der\s[^.]{0,100}?[Aa]usschuss[^.]{0,100}?empfiehlt`;
const CALL = new RegExp(
  String.raw`${RECOMMENDS}|[Uu]nter Buchstabe [a-z]|(?:Schließlich|Des Weiteren|Weiter(?:hin)?|Ferner|Außerdem|Hier) empfiehlt|(?:[Ww]ir kommen|kommen wir)(?: \S+){0,2}? zur Abstimmung|Abstimmung (?:zu Tagesordnungspunkt \S+ )?über|Dritte Beratung|(?:[Dd]ritte|[Zz]weite)n? Beratung und Schlussabstimmung|Wir stimmen`,
  'g',
);
const ASK = /Wer stimmt|Ich bitte|Wer dem|Wer der|Wer für/g;
// Satzanfang, wenn der Aufruf mitten im Satz gefunden wurde ("Der Ausschuss empfiehlt unter Buchstabe c …")
const LEAD = new RegExp(
  String.raw`${RECOMMENDS}|(?:Und )?(?:Schließlich|Weiterhin|Weiter|Des Weiteren|Ferner|Außerdem) empfiehlt|Wir setzen die Abstimmung`,
  'g',
);
// einleitender Satz vor der Empfehlung des Ausschusses
const INTRO =
  /^(?:Und )?(?:(?:Damit|Jetzt|Nun) )?(?:(?:[Ww]ir kommen|kommen wir)(?: \S+){0,2}? zur Abstimmung|Abstimmung (?:zu Tagesordnungspunkt \S+ )?über|Wir setzen (?:\S+ )?die Abstimmung|Beschlussempfehlung de[rs] |Zweite Beratung und Schlussabstimmung\.$)/;
const STARTS_WITH_RECOMMENDATION = new RegExp(String.raw`^(?:${RECOMMENDS}|Unter Buchstabe)`);
const SENTENCE_END = /[.!?]\s+(?:[–-]\s+)?(?=[A-ZÄÖÜ„])/g;
const sentences = (s: string) => s.split(/(?<=[.!?])\s+(?:[–-]\s+)?(?=[A-ZÄÖÜ„])/);
// Fußnotenzeichen mit Verweis ("zu Protokoll.1 Anlagen 2 und 3 Wir kommen …", "gegeben.2 Ergebnis Seite 7493 C …")
const clean = (s: string) =>
  normalize(s).replace(/([.!?])\d{1,2} (?:Anlagen? \d+(?: und \d+)?|Ergebnis Seite \d+ [A-D]) (?=[A-ZÄÖÜ])/g, '$1 ');

export interface DecisionTextContext {
  /** Präsidiumstext davor im selben Tagesordnungspunkt; daraus kommen der einleitende Satz und der Aufruf der
   * Beschlussempfehlung, wenn die Einheit mit "Unter Buchstabe …" beginnt */
  before?: string;
  /** Drucksache der Beschlussempfehlung laut Statuszeile */
  beNumber?: string;
  /** alle Drucksachen der Abstimmung (Vorlage und Beschlussempfehlung); ein einleitender Satz darf keine andere nennen */
  docs?: string[];
}

/** @param unitText Abstimmungseinheit (bis zum Ergebnissatz) */
export const decisionText = (unitText: string, { before = '', beNumber, docs }: DecisionTextContext = {}): string => {
  const t = clean(unitText);
  const q = t.search(FIRST_QUESTION);
  const head = q < 0 ? t : t.slice(0, q);
  // ab dem letzten Aufruf vor der ersten Abstimmungsfrage, sonst ab der letzten Aufforderung, sonst ab der Frage selbst
  // (nicht mitten in der Überschrift des Tagesordnungspunkts)
  const call = [...head.matchAll(CALL)].pop();
  const ask = [...head.matchAll(ASK)].pop();
  let start = call ? call.index : ask ? ask.index : Math.max(0, q);
  if (/^[a-zäöü]/.test(t.slice(start))) {
    // mitten im Satz: zurück zum Satzanfang, oder zu "Der Ausschuss … empfiehlt", wenn davor eine Überschrift ohne Punkt steht
    const prefix = t.slice(0, start);
    const window = Math.min(300, prefix.length);
    const lead = [...prefix.slice(-window).matchAll(LEAD)].pop();
    const end = [...prefix.matchAll(SENTENCE_END)].pop();
    start = Math.max(lead ? prefix.length - window + lead.index : -1, end ? end.index + end[0].length : 0);
  }
  let text = t.slice(start).trim();

  // einleitender Satz direkt davor (am Ende der Einheit davor oder im Text davor), wenn er keine fremde Drucksache nennt
  const last = sentences(`${clean(before)} ${t.slice(0, start)}`.trim()).pop() ?? '';
  if (
    STARTS_WITH_RECOMMENDATION.test(text) &&
    INTRO.test(last) &&
    /[.!?]["“”]?$/.test(last) &&
    !/Wer stimmt|\b(?:angenommen|abgelehnt)\b|Buchstabe/.test(last) &&
    (!docs || [...last.matchAll(/\b\d{2}\s?\/\s?\d{1,5}\b/g)].every((m) => docs.includes(m[0].replace(/\s/g, ''))))
  ) {
    text = `${last} ${text}`;
  }
  if (!/^Unter Buchstabe/.test(text)) return text;

  // "Unter Buchstabe b empfiehlt der Ausschuss …": den allgemeinen Aufruf derselben Beschlussempfehlung voranstellen,
  // aber nie die Empfehlung zu einem anderen Buchstaben oder einen Aufruf, der einen anderen Antrag nennt
  const be = beNumber && new RegExp(`(?<![\\d/])${beNumber.replace('/', '\\s?/\\s?')}(?!\\d)`);
  const lead = sentences(clean(before))
    .filter(
      (s) =>
        /Beschlussempfehlung/.test(s) &&
        /[Aa]usschuss/.test(s) &&
        !/Buchstabe|Antrag|Anträge|Gesetzentw|\b(?:angenommen|abgelehnt)\b|Wer stimmt/.test(s) &&
        (!be || be.test(s)),
    )
    .pop();
  if (!lead) return text;
  const at = lead.search(/Wir (?:setzen|kommen)|Abstimmung (?:über|zu)|Beschlussempfehlung de[rs]/);
  return `${lead.slice(Math.max(0, at)).trim()} […] ${text}`;
};

/** Aufruf einer Abstimmung: der Text bis zur ersten Abstimmungsfrage */
export const callOf = (text: string) => {
  const q = text.search(FIRST_QUESTION);
  return q < 0 ? text : text.slice(0, q);
};
/** Drucksachennummern in einem Text, z. B. "19/1234" */
export const docsIn = (s: string) => [...s.matchAll(/\b(\d{2})\s?\/\s?(\d{1,5})\b/g)].map((m) => `${m[1]}/${m[2]}`);
/** Der Aufruf der Abstimmung (Beschlusstext bis zur ersten Frage) gehört zum Vorgang: Er nennt die Vorlage selbst, oder
 * er nennt keine fremde Drucksache und keinen anderen Buchstaben. Fängt Einheiten ab, in denen auf die Ankündigung einer
 * namentlichen Abstimmung über den Vorgang direkt eine Abstimmung per Handzeichen über etwas anderes folgt. */
export const ownCall = (text: string, mainDocs: string[], beNumber?: string, buchstabe?: string) => {
  const call = callOf(text);
  const named = docsIn(call);
  const foreign = named.filter((n) => n !== beNumber && !mainDocs.includes(n));
  const letter = [...call.matchAll(/Buchstabe ([a-z])\b/g)].pop()?.[1];
  // nennt der Aufruf die Vorlage, zählt das mehr als ein abweichender Buchstabe in der Statuszeile
  if (named.some((n) => mainDocs.includes(n))) return true;
  return !foreign.length && (!buchstabe || !letter || letter === buchstabe);
};

// nächster Gegenstand im Protokoll: bis dorthin gehört der Text noch zur gewählten Abstimmung
const NEXT_ITEM =
  /Der\s[^.]{0,100}?[Aa]usschuss[^.]{0,100}?empfiehlt|Buchstabe [a-z]\b|empfiehlt|Wir kommen|kommen wir|Abstimmung über|Wir stimmen|[Dd]ritte(?:n)? Beratung|Wir setzen|Tagesordnungspunkt|Zusatzpunkt|Ich rufe|Entschließungsantrag|Änderungsantrag|Überweisung|\b\d{2}\/\d{1,5}\b/;
// nach dem Ergebnis: Abstimmung wiederholt, korrigiert oder Abweichler nachgetragen
const REPEATED =
  /(?:Also|Dann|frage|stimmen wir|wir stimmen)[^.?!]{0,20} noch (?:ein)?mal|noch (?:ein)?mal (?:ab\b|abstimmen|fragen)|wiederholen (?:wir )?die Abstimmung|Abstimmung (?:wird )?wiederhol|zu schnell|korrigier|Korrektur|übersehen|Wer stimmt|Wer ist (?:für|dafür)|Gegenprobe|Gegenstimme|Enthaltung|Es stimmen/i;
/** Text nach einer Abstimmung bis zum nächsten Gegenstand (höchstens 600 Zeichen) */
export const untilNextItem = (rest: string) => {
  const cut = rest.search(NEXT_ITEM);
  return cut < 0 ? rest.slice(0, 600) : rest.slice(0, cut);
};
/** Wurde die Abstimmung danach wiederholt, korrigiert oder um Abweichler ergänzt? */
export const repeated = (after: string) => REPEATED.test(after);
