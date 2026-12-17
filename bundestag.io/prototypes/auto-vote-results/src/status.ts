// Statuszeilen der Sitzungswochen (ConferenceWeekDetail tops.status.line) auswerten.
import type { ApiConferenceWeek } from './types.ts';

export type Art =
  | 'SACH'
  | 'UEBERWEISUNG'
  | 'ERLEDIGT'
  | 'ABGESETZT'
  | 'ZURUECK'
  | 'NAMENTLICH'
  | 'HAMMELSPRUNG'
  | 'UNKLAR';

export type StatusItem = {
  text: string;
  session: number;
  date: string;
  top: string;
  procedureIds: string[];
};

export type StatusDecision = {
  item: StatusItem;
  art: Art;
  /** worüber abgestimmt wurde */
  votedOn: 'MAIN' | 'BE' | null;
  beNumber?: string;
  buchstabe?: string;
  /** Empfehlung der BE zum Hauptdokument */
  recommendation?: 'ANNEHMEN' | 'ABLEHNEN' | 'ERLEDIGT';
  /** Ergebnis für das, worüber abgestimmt wurde */
  outcome?: 'ANGENOMMEN' | 'ABGELEHNT';
  /** Ergebnis für das Hauptdokument (Gesetz/Antrag) */
  mainOutcome?: 'ANGENOMMEN' | 'ABGELEHNT';
};

// "beschlosssen" steht so in einigen Statuszeilen
const END =
  /(?<=beschlossen|beschlosssen|angenommen|abgelehnt|erklärt|abgesetzt|gewählt|zurückverwiesen|vertagt|zurückgewiesen)(?=\s*[A-ZÄÖÜ(])/;

const PREFIX =
  /^Reden? zu Protokoll:.*?(?=\b(?:Gesetzentwurf|Gesetzentwürfe|Antrag|Anträge|Beschlussempfehlung|Überweisung|Überweisungen|Entschließungsantrag|Änderungsantrag|Sammelübersicht|Wahlvorschl\w*|Einspruch)\b)/;
export const splitStatusLine = (line: string) =>
  line
    .split(END)
    .map((s) => s.trim().replace(PREFIX, '').trim())
    .filter(Boolean);

export const collectStatusItems = (weeks: ApiConferenceWeek[]): StatusItem[] => {
  const items: StatusItem[] = [];
  for (const w of weeks)
    for (const s of w.sessions ?? [])
      for (const t of s.tops ?? []) {
        const procedureIds = [...new Set<string>((t.topic ?? []).flatMap((x) => x.procedureIds ?? []))];
        // WP 19/20: Drucksachen als HTML-Links
        for (const st of t.status ?? [])
          for (const text of splitStatusLine((st.line ?? '').replace(/<[^>]+>/g, '')))
            items.push({
              text,
              session: Number(s.session),
              date: (s.date ?? '').slice(0, 10),
              top: t.top ?? '',
              procedureIds,
            });
      }
  return items;
};

const num = (n: string) => new RegExp(`(?<![\\d/])${n.replace('/', '\\/')}(?!\\d)`);

/** Statuspunkte, die eines der Hauptdokumente betreffen (nicht als Bezug eines Änderungs- oder Entschließungsantrags) */
export const itemsFor = (items: StatusItem[], procedureId: string, mainDocs: string[]) =>
  items.filter((it) => {
    if (/^(Änderungsantrag|Entschließungsantrag|Entschl\b|Wahlvorschl|Sammelübersicht|Einzelplan)/.test(it.text))
      return false;
    return (
      mainDocs.some((n) => {
        const m = num(n).exec(it.text);
        if (!m) return false;
        // "Änderungsantrag 21/1 zu 21/2": nur Bezug
        return !/\bzu\s*$/.test(it.text.slice(0, m.index));
      }) ||
      (it.procedureIds.includes(procedureId) && /^Überweisung(en)? beschlossen/.test(it.text))
    );
  });

export const classify = (it: StatusItem): StatusDecision => {
  const t = it.text;
  const outcomeOf = (s: string) =>
    /angenommen\s*$/.test(s) ? 'ANGENOMMEN' : /abgelehnt\s*$/.test(s) ? 'ABGELEHNT' : undefined;
  const base: StatusDecision = { item: it, art: 'UNKLAR', votedOn: null };
  if (/namentlich/i.test(t)) return { ...base, art: 'NAMENTLICH' };
  if (/Hammelsprung/i.test(t)) return { ...base, art: 'HAMMELSPRUNG' };
  if (/^Überweisung/.test(t)) return { ...base, art: 'UEBERWEISUNG' };
  if (/abgesetzt/.test(t)) return { ...base, art: 'ABGESETZT' };
  if (/zurückverwiesen|Zurückverweisung/.test(t)) return { ...base, art: 'ZURUECK' };
  const outcome = outcomeOf(t);
  const buchstabe = /Buchstabe ([a-z])\b/.exec(t)?.[1];
  const beNumber = /Beschlussempfehlung (\d+\/\d+)/.exec(t)?.[1];
  const paren = /\(([^)]*)\)/.exec(t)?.[1] ?? '';
  const rec = (s: string) =>
    /erledigt|erl\.? erkl/.test(s)
      ? 'ERLEDIGT'
      : /ablehnen|abzulehnen/.test(s)
        ? 'ABLEHNEN'
        : /annehmen|anzunehmen/.test(s)
          ? 'ANNEHMEN'
          : undefined;
  // "Beschlussempfehlung 21/1 Buchstabe b (Antrag 21/2 ablehnen) angenommen": abgestimmt über die BE
  if (/^Beschlussempfehlung/.test(t)) {
    const recommendation = rec(paren || t);
    if (recommendation === 'ERLEDIGT')
      return { ...base, art: 'ERLEDIGT', votedOn: 'BE', beNumber, buchstabe, recommendation, outcome };
    if (!outcome || !recommendation) return { ...base, votedOn: 'BE', beNumber, buchstabe, recommendation, outcome };
    const mainOutcome =
      outcome === 'ANGENOMMEN'
        ? recommendation === 'ANNEHMEN'
          ? 'ANGENOMMEN'
          : 'ABGELEHNT'
        : recommendation === 'ANNEHMEN'
          ? 'ABGELEHNT'
          : 'ANGENOMMEN';
    return { ...base, art: 'SACH', votedOn: 'BE', beNumber, buchstabe, recommendation, outcome, mainOutcome };
  }
  // "Gesetzentwurf 21/1 (Beschlussempfehlung 21/2: Gesetzentwurf annehmen) angenommen", "Antrag 21/1 abgelehnt"
  if (/^(Gesetzentwurf|Antrag|Antr\.)/.test(t)) {
    const recommendation = rec(paren);
    if (recommendation === 'ERLEDIGT')
      return { ...base, art: 'ERLEDIGT', votedOn: 'MAIN', beNumber, buchstabe, recommendation, outcome };
    if (!outcome) return { ...base, votedOn: 'MAIN', beNumber, buchstabe, recommendation };
    return {
      ...base,
      art: 'SACH',
      votedOn: 'MAIN',
      beNumber,
      buchstabe,
      recommendation,
      outcome,
      mainOutcome: outcome,
    };
  }
  return base;
};
