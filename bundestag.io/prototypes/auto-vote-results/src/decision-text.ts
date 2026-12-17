// Beschlusstext (decisionText): der Ausschnitt einer Abstimmung, wie er gespeichert und in der App gezeigt wird.
// Er beginnt mit dem ganzen Satz, der die Abstimmung aufruft ("Der Ausschuss empfiehlt unter Buchstabe a …",
// "Dritte Beratung und Schlussabstimmung.", "Wir kommen zur Abstimmung über …"), und endet mit dem Ergebnissatz.
import { normalize } from './votes.ts';

export const FIRST_QUESTION =
  /Wer stimmt|Wer enthält|Gegenprobe|die (?:dem|der|den) [^.?]{0,120}zustimmen wollen|Wer (?:dem|der) [^.?]{0,120}zustimmen will/;
const CALL =
  /Der Ausschuss[^.]{0,200}?empfiehlt|[Uu]nter Buchstabe [a-z]|(?:Schließlich|Des Weiteren|Weiter) empfiehlt|Wir kommen (?:jetzt |nun )?zur Abstimmung|Abstimmung (?:zu Tagesordnungspunkt \S+ )?über|Dritte Beratung|Wir stimmen/g;
const ASK = /Wer stimmt|Ich bitte|Wer dem|Wer der|Wer für/g;
// Satzanfang, wenn der Aufruf mitten im Satz gefunden wurde ("Der Ausschuss empfiehlt unter Buchstabe c …")
const LEAD =
  /Der\s[^.]{0,100}?[Aa]usschuss[^.]{0,100}?empfiehlt|(?:Und )?(?:Schließlich|Weiterhin|Weiter|Des Weiteren|Ferner|Außerdem) empfiehlt|Wir setzen die Abstimmung/g;
const SENTENCE_END = /[.!?]\s+(?=[A-ZÄÖÜ„])/g;
const sentences = (s: string) => s.split(/(?<=[.!?])\s+(?=[A-ZÄÖÜ„])/);

/**
 * @param unitText Abstimmungseinheit (bis zum Ergebnissatz)
 * @param before   Präsidiumstext davor im selben Tagesordnungspunkt; daraus kommt der Aufruf der Beschlussempfehlung,
 *                 wenn die Einheit mit "Unter Buchstabe …" beginnt
 * @param beNumber Drucksache der Beschlussempfehlung laut Statuszeile
 */
export const decisionText = (unitText: string, before = '', beNumber?: string): string => {
  const t = normalize(unitText);
  const q = t.search(FIRST_QUESTION);
  const head = t.slice(0, Math.max(0, q));
  // ab dem letzten Aufruf vor der ersten Abstimmungsfrage, sonst ab der letzten Aufforderung, sonst ab der Frage selbst
  // (nicht mitten in der Überschrift des Tagesordnungspunkts)
  const call = [...head.matchAll(CALL)].pop();
  const ask = [...head.matchAll(ASK)].pop();
  let start = call ? call.index : ask ? ask.index : Math.max(0, q);
  if (/^[a-zäöü]/.test(t.slice(start))) {
    // mitten im Satz: zurück zum Satzanfang
    const prefix = t.slice(0, start);
    const window = Math.min(300, prefix.length);
    const lead = [...prefix.slice(-window).matchAll(LEAD)].pop();
    const end = [...prefix.matchAll(SENTENCE_END)].pop();
    start = lead ? prefix.length - window + lead.index : end ? end.index + end[0].length : 0;
  }
  const text = t.slice(start).trim();
  if (!/^Unter Buchstabe/.test(text)) return text;
  // "Unter Buchstabe b empfiehlt der Ausschuss …": den allgemeinen Aufruf derselben Beschlussempfehlung voranstellen,
  // aber nie die Empfehlung zu einem anderen Buchstaben oder einen Aufruf, der einen anderen Antrag nennt
  const be = beNumber && new RegExp(`(?<![\\d/])${beNumber.replace('/', '\\s?/\\s?')}(?!\\d)`);
  const lead = sentences(normalize(before))
    .filter(
      (s) =>
        /Beschlussempfehlung/.test(s) &&
        /[Aa]usschuss/.test(s) &&
        !/Buchstabe|Antrag|Anträge|Gesetzentw|\b(?:angenommen|abgelehnt)\b|Wer stimmt/.test(s) &&
        (!be || be.test(s)),
    )
    .pop();
  if (!lead) return text;
  // Fußnoten ohne Leerzeichen ("gegeben.2 Ergebnis Seite 7493 C Wir setzen …") trennen keinen Satz: ab dem Aufruf
  const at = lead.search(/Wir (?:setzen|kommen)|Abstimmung (?:über|zu)|Beschlussempfehlung de[rs]/);
  return `${lead.slice(Math.max(0, at)).trim()} […] ${text}`;
};
