// Stufe 1 ohne KI: Statuszeile -> Protokollausschnitt -> Regel-Parser -> Prüfungen.
// Vergleicht das Ergebnis mit den Eintragungen in bundestag.io. Liest nur Dateien aus --data, schreibt nur nach --out.
//
//   node src/evaluate.ts <19|20|21> [--data data] [--out out]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import {
  loadProtocol,
  findExcerpts,
  findPdfExcerpts,
  cleanPdfText,
  findFinalVote,
  protocolName,
  type Protocol,
} from './protocol.ts';
import { collectStatusItems, itemsFor, classify, type StatusDecision } from './status.ts';
import { callOf, decisionText, docsIn, FIRST_QUESTION, ownCall, repeated, untilNextItem } from './decision-text.ts';
import {
  splitUnits,
  parseUnit,
  flip,
  outcomeBySeats,
  useDate,
  parties,
  type Party,
  type Vote,
  type Unit,
  type Parsed,
  normalize,
} from './votes.ts';
import type { ApiConferenceWeek, ApiProcedure } from './types.ts';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { data: { type: 'string', default: 'data' }, out: { type: 'string', default: 'out' } },
});
const WP = Number(positionals[0]);
const PERIODS: Record<number, [string, string]> = {
  19: ['2017-10-24', '2021-10-26'],
  20: ['2021-10-26', '2025-03-25'],
  21: ['2025-03-25', '9999-12-31'],
};
if (!PERIODS[WP]) {
  console.error('Aufruf: node src/evaluate.ts <19|20|21> [--data data] [--out out]');
  process.exit(1);
}
const DATA = values.data!;
const PROTOCOLS = `${DATA}/protocols`;
const OUT = values.out!;
// WP 21: Regeln bis Juni 2026 entwickelt, ab Juli 2026 zurückgehalten
const HOLDOUT_FROM = '2026-07-01';

const procedures: ApiProcedure[] = JSON.parse(readFileSync(`${DATA}/procedures-wp${WP}.json`, 'utf8'));
const weeks: ApiConferenceWeek[] = JSON.parse(readFileSync(`${DATA}/conference-weeks.json`, 'utf8'));
const [from, to] = PERIODS[WP];
const statusItems = collectStatusItems(weeks).filter((it) => it.date >= from && it.date < to);

const protocols = new Map<number, Protocol | null>();
const protocol = (nr: number) => {
  if (!protocols.has(nr))
    protocols.set(nr, existsSync(`${PROTOCOLS}/${protocolName(WP, nr)}.xml`) ? loadProtocol(PROTOCOLS, WP, nr) : null);
  return protocols.get(nr)!;
};

type Votes = Partial<Record<Party, Vote>>;

const INITIATOR: [RegExp, Party[]][] = [
  [/CDU\/CSU.*SPD|SPD.*CDU\/CSU/, ['Union', 'SPD']],
  [/CDU\/CSU/, ['Union']],
  [/\bSPD\b/, ['SPD']],
  [/AfD/, ['AfD']],
  [/BÜNDNIS 90|GRÜNEN/i, ['Grüne']],
  [/Die Linke|DIE LINKE/i, ['Linke']],
  [/\bFDP\b/, ['FDP']],
  [/\bBSW\b/, ['BSW']],
];
/** Fraktionen, die die Vorlage eingebracht haben; sie stimmen ihr fast immer zu */
const initiators = (p: ApiProcedure): Party[] => {
  const first = (p.history ?? []).find((h) => /Urheber/.test(h.initiator ?? ''))?.initiator ?? '';
  if (/Bundesregierung|Bundesrat/.test(first)) return [];
  const found = new Set<Party>();
  for (const part of first.split(/,|\bund\b/))
    for (const [re, ps] of INITIATOR)
      if (re.test(part)) {
        ps.forEach((x) => found.add(x));
        break;
      }
  return [...found];
};

const PARTY_NAME: Record<string, Party> = {
  'CDU/CSU': 'Union',
  CDU: 'Union',
  'B90/GRÜNE': 'Grüne',
  'B90/Grüne': 'Grüne',
  'Die Linke': 'Linke',
  'DIE LINKE.': 'Linke',
  'Gruppe Die Linke': 'Linke',
  'Gruppe BSW': 'BSW',
};
/** Eintragung bezogen auf Antrag bzw. Gesetzentwurf, so wie die App sie zeigt (umgedreht nur bei Beschlussempfehlung + "ablehnen") */
const enteredVotes = (p: ApiProcedure): Votes | null => {
  const vr = p.customData?.voteResults;
  if (p.namedVote || !vr?.partyVotes?.length) return null;
  const v = Object.fromEntries(
    vr.partyVotes.filter((x) => !/^fraktionslos/.test(x.party)).map((x) => [PARTY_NAME[x.party] ?? x.party, x.main]),
  ) as Votes;
  return vr.votingDocument === 'recommendedDecision' && vr.votingRecommendation === false ? flip(v) : v;
};

const pickDecision = (ds: StatusDecision[]) => {
  const sach = ds.filter((d) => d.art === 'SACH');
  const pool = sach.length ? sach : ds;
  // letzte Entscheidung; bei Gesetzen zählt die Schlussabstimmung, nicht die 2. Beratung
  return [...pool]
    .sort(
      (a, b) =>
        a.item.date.localeCompare(b.item.date) ||
        Number(/2\. Beratung/.test(b.item.text)) - Number(/2\. Beratung/.test(a.item.text)),
    )
    .pop();
};

/** Buchstabe, über den in der Einheit abgestimmt wird: der letzte vor der ersten Abstimmungsfrage, damit "Buchstabe a und
 * Buchstabe b" in der Überschrift nicht als a zählt. Nennt der Text keinen, gilt der aus dem Aufruf davor (ctx). */
const lastLetter = (t: string) => {
  const q = t.search(FIRST_QUESTION);
  return [...(q < 0 ? t : t.slice(0, q)).matchAll(/Buchstabe ([a-z])\b/g)].pop()?.[1];
};
const letterOf = (u: Unit) => lastLetter(u.text) ?? lastLetter(u.ctx);

const pickUnit = (units: Unit[], mainDocs: string[], d: StatusDecision, type: string) => {
  // Abstimmungen über Änderungs- oder Entschließungsanträge gehören nicht zum Vorgang
  const own = units.filter(
    (u) =>
      !/(?:Wer stimmt für|zustimmen wollen|für) (?:den|diesen) (?:Änderungs|Entschließungs)antrag|(?:Änderungs|Entschließungs)antrag (?:ist|wurde) [^.]*(?:angenommen|abgelehnt)/.test(
        u.text,
      ),
  );
  let cand = own.filter((u) => u.docs.some((n) => mainDocs.includes(n)));
  if (!cand.length && d.beNumber) {
    // nur über die Beschlussempfehlung gefunden: Buchstabe muss passen, keine fremde Drucksache im Text
    cand = own.filter(
      (u) =>
        u.docs.includes(d.beNumber!) &&
        (!d.buchstabe || letterOf(u) === d.buchstabe) &&
        [...u.text.matchAll(/\b\d{2}\/\d{1,5}\b/g)].every((m) => m[0] === d.beNumber || mainDocs.includes(m[0])),
    );
  }
  if (d.buchstabe) {
    const withLetter = cand.filter((u) => letterOf(u) === d.buchstabe);
    if (withLetter.length) cand = withLetter;
  }
  if (type === 'Gesetzgebung') {
    const final = cand.filter((u) => /Schlussabstimmung|[Dd]ritte[n]? Beratung|dritter Beratung/.test(u.text));
    if (final.length) return final.pop();
  }
  // direkte Nennung vor geerbter
  const direct = cand.filter((u) => !u.inherited);
  return (direct.length ? direct : cand).pop();
};

/** Gesetz ohne dritte Beratung nur, wenn der Entwurf schon in zweiter Beratung abgelehnt wurde */
const finalVoteOk = (p: ApiProcedure, unitText: string, d: StatusDecision) => {
  if (p.type !== 'Gesetzgebung') return true;
  // der Aufruf zur Schlussabstimmung muss vor der ersten Antwort stehen, nicht danach als Überschrift
  const t = unitText.replace(/\[[^\]]*\]/g, ' ');
  const fin = t.search(/Schlussabstimmung|[Dd]ritte[nr]? Beratung/);
  const firstAnswer = t.search(/\s[–—-]\s/);
  if (
    fin >= 0 &&
    (firstAnswer < 0 || fin < firstAnswer) &&
    !/(?:zweiter|2\.) Beratung (?:\S+ ){0,12}?angenommen/.test(t)
  )
    return true;
  return (
    d.outcome === 'ABGELEHNT' && /zweiter Beratung abgelehnt|2\. Beratung abgelehnt/.test(unitText + ' ' + d.item.text)
  );
};

type Row = {
  id: string;
  title: string;
  type: string;
  entered: Votes | null;
  mainDocs: string[];
  stage: string;
  status?: string;
  date?: string;
  session?: number;
  art?: string;
  unit?: string;
  decisionText?: string;
  enteredText?: string;
  after?: string;
  parsed?: Parsed;
  votes?: Votes;
  checks?: Record<string, boolean>;
  correct?: boolean;
};

const rows: Row[] = [];
for (const p of procedures) {
  const entered = enteredVotes(p);
  const mainDocs = (p.importantDocuments ?? [])
    .filter((d) => /^(Antrag|Gesetzentwurf)$/.test(d.type) && d.editor === 'BT' && /^\d+\/\d+$/.test(d.number))
    .map((d) => d.number);
  const items = itemsFor(statusItems, p.procedureId, mainDocs);
  if (!entered && !items.length) continue;
  const row: Row = { id: p.procedureId, title: p.title, type: p.type, entered, mainDocs, stage: '' };
  rows.push(row);
  const d = pickDecision(items.map(classify));
  if (!d) {
    row.stage = 'kein Status';
    continue;
  }
  useDate(d.item.date);
  Object.assign(row, { status: d.item.text, date: d.item.date, session: d.item.session, art: d.art });
  if (d.art !== 'SACH') {
    row.stage = `Art ${d.art}`;
    continue;
  }
  const pr = protocol(d.item.session);
  if (!pr) {
    row.stage = 'kein Protokoll';
    continue;
  }
  const docs = [...mainDocs, ...(d.beNumber ? [d.beNumber] : [])];
  let xmlExcerpts = findExcerpts(pr, mainDocs);
  if (!xmlExcerpts.length && d.beNumber) xmlExcerpts = findExcerpts(pr, [d.beNumber]);
  // vorläufige XML-Fassungen sind manchmal abgeschnitten: dann zusätzlich der Text des PDFs
  const pdfText = `${PROTOCOLS}/${protocolName(WP, d.item.session)}.raw.txt`;
  const pdfExcerpts =
    pr.preliminary && existsSync(pdfText)
      ? findPdfExcerpts(d.item.session, pr.date, cleanPdfText(readFileSync(pdfText, 'utf8')), docs)
      : [];
  const excerpts = [...xmlExcerpts, ...pdfExcerpts];
  if (!excerpts.length) {
    row.stage = 'kein Ausschnitt';
    continue;
  }
  const units = excerpts.flatMap((e) => splitUnits(e.text));
  if (p.type === 'Gesetzgebung' && !units.some((u) => /Schlussabstimmung|[Dd]ritte[nr]? Beratung/.test(u.text)))
    for (const e of excerpts) {
      if (e.end === undefined || !pr.paras[e.end]) continue;
      const fin = findFinalVote(pr, e.end, docs);
      if (fin)
        units.push(...splitUnits(fin).map((u) => ({ ...u, docs: u.docs.length ? u.docs : mainDocs, inherited: true })));
    }
  const unit = pickUnit(units, mainDocs, d, p.type);
  if (!unit) {
    row.stage = 'keine Abstimmung im Ausschnitt';
    continue;
  }
  row.unit = unit.text;
  // Präsidiumstext vor der Einheit im selben Tagesordnungspunkt, für den Beschlusstext
  const before = (() => {
    for (const e of xmlExcerpts) {
      const t = normalize(e.text);
      const i = t.indexOf(unit.text);
      if (i < 0) continue;
      const top = pr.paras[e.start].top;
      const earlier = pr.paras
        .slice(Math.max(0, e.start - 60), e.start)
        .filter((x) => x.top === top && x.speaker === 'praesidium' && x.kind === 'p')
        .map((x) => x.text);
      return [...earlier, t.slice(0, i)].join(' ');
    }
    return '';
  })();
  row.decisionText = decisionText(unit.text, { before, beNumber: d.beNumber, docs });
  // Text nach der Einheit bis zum nächsten Gegenstand
  const after = (() => {
    for (const e of excerpts) {
      const t = normalize(e.text);
      const i = t.indexOf(unit.text);
      if (i < 0) continue;
      return untilNextItem(t.slice(i + unit.text.length));
    }
    return '';
  })();
  row.after = after || undefined;
  row.enteredText = p.customData?.voteResults?.decisionText ?? undefined;
  const parsed = parseUnit(unit.text);
  row.parsed = parsed;
  if (!parties().every((x) => parsed.votes[x])) {
    row.stage = 'unvollständig';
    continue;
  }
  // abgestimmt über eine Beschlussempfehlung "ablehnen": Stimmen auf den Antrag bzw. Gesetzentwurf umrechnen
  const votes = d.votedOn === 'BE' && d.recommendation === 'ABLEHNEN' ? flip(parsed.votes) : parsed.votes;
  row.votes = votes;
  const checks = {
    ergebnisStatus: outcomeBySeats(parsed.votes) === d.outcome,
    ergebnisSatz: !parsed.resultSentence || parsed.resultSentence === d.outcome,
    gegenstand: parsed.object === 'UNKNOWN' || (parsed.object === 'BE') === (d.votedOn === 'BE'),
    initiator: initiators(p).every((x) => votes[x] === 'YES'),
    keineAbweichler: !parsed.deviants,
    antwortVorhanden: !parsed.emptyAnswer,
    keineKorrektur: !parsed.correction,
    alleAnwesend: !parsed.absent,
    regulaer: !parsed.irregular,
    keinWiderspruch: !parsed.conflict && !parsed.summaryMismatch,
    schlussabstimmung: finalVoteOk(p, unit.text, d),
    eigeneVorlage: ownCall(row.decisionText, mainDocs, d.beNumber, d.buchstabe),
    // war vor dem Aufruf von einer namentlichen Abstimmung die Rede, muss der Aufruf die Vorlage selbst nennen
    keineNamentliche:
      !/namentlich/i.test(callOf(unit.text)) ||
      docsIn(callOf(row.decisionText)).some((n) => n === d.beNumber || mainDocs.includes(n)),
    // über eine Überweisung abgestimmt, nicht in der Sache
    keineWiederholung: !repeated(after),
    sachabstimmung: !/Überweisung/.test(row.decisionText.slice(0, row.decisionText.indexOf('?') + 1)),
  };
  row.checks = checks;
  row.stage = Object.values(checks).every(Boolean) ? 'abgedeckt' : 'Prüfung fehlgeschlagen';
  // verglichen werden die Fraktionen der Eintragung; fehlt dort eine (z. B. BSW), zählt nur der Rest
  if (entered) row.correct = Object.keys(entered).every((x) => entered[x as Party] === votes[x as Party]);
}

const report = (label: string, rs: Row[]) => {
  const withEntry = rs.filter((r) => r.entered);
  const stages = new Map<string, number>();
  withEntry.forEach((r) => stages.set(r.stage, (stages.get(r.stage) ?? 0) + 1));
  const covered = withEntry.filter((r) => r.stage === 'abgedeckt');
  const failed = withEntry.filter((r) => r.stage === 'Prüfung fehlgeschlagen');
  console.log(`\n== ${label}: ${withEntry.length} Vorgänge mit Eintragung`);
  [...stages.entries()]
    .sort((a, b) => b[1] - a[1])
    .forEach(([k, v]) => console.log(`   ${String(v).padStart(4)}  ${k}`));
  const pct = withEntry.length ? ((100 * covered.length) / withEntry.length).toFixed(1) : '0';
  console.log(
    `   abgedeckt: ${covered.length} (${pct} %), davon gleich ${covered.filter((r) => r.correct).length}, abweichend ${covered.filter((r) => !r.correct).length}`,
  );
  console.log(
    `   Prüfung fehlgeschlagen: ${failed.length}, davon wären gleich gewesen ${failed.filter((r) => r.correct).length}`,
  );
  const fails = new Map<string, number>();
  failed.forEach((r) => Object.entries(r.checks!).forEach(([k, v]) => !v && fails.set(k, (fails.get(k) ?? 0) + 1)));
  console.log('   fehlgeschlagene Prüfungen:', Object.fromEntries(fails));
};
const dated = (r: Row) => r.date ?? '';
if (WP === 21) {
  report(
    'WP 21 bis Juni 2026 (Entwicklung)',
    rows.filter((r) => dated(r) < HOLDOUT_FROM),
  );
  report(
    'WP 21 ab Juli 2026 (zurückgehalten)',
    rows.filter((r) => dated(r) >= HOLDOUT_FROM),
  );
} else if (WP === 20) {
  report(
    'WP 20 bis Januar 2024',
    rows.filter((r) => dated(r) < '2024-02-02'),
  );
  // ab Februar 2024 Gruppen Die Linke und BSW; die Eintragungen haben meist nur ein Feld "Linke"
  report(
    'WP 20 ab Februar 2024 (Gruppen)',
    rows.filter((r) => dated(r) >= '2024-02-02'),
  );
} else report('WP 19', rows);

const noEntry = rows.filter((r) => !r.entered && r.art);
const arts = new Map<string, number>();
noEntry.forEach((r) => arts.set(r.art!, (arts.get(r.art!) ?? 0) + 1));
console.log('\nVorgänge ohne Eintragung mit Statuszeile, nach Art:', Object.fromEntries(arts));
console.log(
  `   davon abgedeckt (könnten vorgeschlagen werden): ${noEntry.filter((r) => r.stage === 'abgedeckt').length}`,
);

// Beschlusstext im Vergleich mit dem gespeicherten Text der Redaktion (Anfang und Ende je 40 Zeichen)
const plain = (s: string) =>
  normalize(s)
    .replace(/[–—]/g, '-')
    .replace(/[„“”"]/g, '"')
    .trim();
const withText = rows.filter((r) => r.decisionText && r.enteredText);
const textReport = (label: string, rs: Row[]) => {
  const n = (f: (a: string, b: string) => boolean) =>
    rs.filter((r) => f(plain(r.decisionText!), plain(r.enteredText!))).length;
  console.log(
    `   ${label}: ${rs.length}, gleich ${n((a, b) => a === b)}, gleicher Anfang ${n((a, b) => a.slice(0, 40) === b.slice(0, 40))}, gleiches Ende ${n((a, b) => a.slice(-40) === b.slice(-40))}`,
  );
};
console.log('\nBeschlusstext gegenüber der Redaktion:');
textReport('alle mit Ausschnitt', withText);
textReport(
  'abgedeckt',
  withText.filter((r) => r.stage === 'abgedeckt'),
);

// Abweichungen zur Prüfung am Protokoll: abgedeckt, aber anders als eingetragen
const LABEL: Record<Party, string> = {
  Union: 'CDU/CSU',
  SPD: 'SPD',
  AfD: 'AfD',
  FDP: 'FDP',
  Grüne: 'Grüne',
  Linke: 'Linke',
  BSW: 'BSW',
};
const VOTE_LABEL: Record<Vote, string> = { YES: 'Ja', NO: 'Nein', ABSTINATION: 'Enthaltung' };
const fmt = (v: Votes) =>
  (Object.keys(LABEL) as Party[])
    .filter((p) => v[p])
    .map((p) => `${LABEL[p]} ${VOTE_LABEL[v[p]!]}`)
    .join(', ');
const csv = (xs: (string | number | undefined)[]) =>
  xs.map((x) => `"${String(x ?? '').replace(/"/g, '""')}"`).join(',');
const deviations = rows.filter((r) => r.entered && r.stage === 'abgedeckt' && !r.correct);
mkdirSync(OUT, { recursive: true });
writeFileSync(
  `${OUT}/abweichungen-wp${WP}.csv`,
  [
    csv(['Vorgang', 'Titel', 'Datum', 'Sitzung', 'Eingetragen', 'Protokoll', 'Statuszeile', 'Ausschnitt']),
    ...deviations.map((r) => csv([r.id, r.title, r.date, r.session, fmt(r.entered!), fmt(r.votes!), r.status, r.unit])),
  ].join('\n') + '\n',
);
writeFileSync(`${OUT}/rows-wp${WP}.json`, JSON.stringify(rows, null, 1));
writeFileSync(
  `${OUT}/beschlusstext-wp${WP}.csv`,
  [
    csv(['Vorgang', 'Stufe', 'gleicher Anfang', 'gleiches Ende', 'Prototyp', 'Redaktion']),
    ...withText
      .filter((r) => plain(r.decisionText!) !== plain(r.enteredText!))
      .map((r) => {
        const [a, b] = [plain(r.decisionText!), plain(r.enteredText!)];
        return csv([
          r.id,
          r.stage,
          String(a.slice(0, 40) === b.slice(0, 40)),
          String(a.slice(-40) === b.slice(-40)),
          r.decisionText,
          r.enteredText,
        ]);
      }),
  ].join('\n') + '\n',
);
console.log(`\n${deviations.length} Abweichungen: ${OUT}/abweichungen-wp${WP}.csv`);
