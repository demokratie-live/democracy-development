// Plenarprotokoll-XML in eine flache Absatzliste zerlegen und Abstimmungsausschnitte finden.
import { readFileSync } from 'node:fs';

export type Para = {
  i: number;
  top: string;
  speaker: 'praesidium' | 'redner' | 'none';
  kind: 'p' | 'kommentar' | 'name';
  klasse: string;
  text: string;
};
export type Protocol = { wp: number; nr: number; date: string; paras: Para[]; preliminary: boolean };

const decode = (s: string) =>
  s
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/[ \t\r\n]+/g, ' ')
    .replace(/­/g, '')
    .replace(/ {2,}/g, ' ')
    .trim();

export const parseProtocol = (xml: string): Protocol => {
  const head = /<dbtplenarprotokoll[^>]*>/.exec(xml)?.[0] ?? '';
  const attr = (n: string) => new RegExp(`${n}="([^"]*)"`).exec(head)?.[1] ?? '';
  const start = xml.indexOf('<sitzungsverlauf');
  const end = xml.indexOf('</sitzungsverlauf>');
  const body = xml.slice(start, end);
  const re =
    /<tagesordnungspunkt top-id="([^"]*)"|<\/tagesordnungspunkt>|<rede\b[^>]*>|<\/rede>|<name>([\s\S]*?)<\/name>|<p klasse="([^"]*)">([\s\S]*?)<\/p>|<p>([\s\S]*?)<\/p>|<kommentar>([\s\S]*?)<\/kommentar>/g;
  const paras: Para[] = [];
  let top = '';
  let inRede = false;
  let speaker: Para['speaker'] = 'none';
  for (const m of body.matchAll(re)) {
    const tag = m[0];
    if (m[1] !== undefined) {
      top = m[1];
      speaker = 'none';
      continue;
    }
    if (tag === '</tagesordnungspunkt>') {
      top = '';
      continue;
    }
    if (tag.startsWith('<rede')) {
      inRede = true;
      speaker = 'redner';
      continue;
    }
    if (tag === '</rede>') {
      inRede = false;
      speaker = 'none';
      continue;
    }
    if (m[2] !== undefined) {
      const name = decode(m[2]);
      speaker = /räsident/.test(name) ? 'praesidium' : 'redner';
      paras.push({ i: paras.length, top, speaker, kind: 'name', klasse: '', text: name });
      continue;
    }
    if (m[3] === 'redner') {
      speaker = 'redner';
      continue;
    }
    const text = decode(m[4] ?? m[5] ?? m[6] ?? '');
    if (!text) continue;
    // ausserhalb einer Rede spricht das Präsidium (Aufrufe, Abstimmungen) oder es ist eine Überschrift
    const who = inRede ? speaker : m[3]?.startsWith('T') ? 'none' : 'praesidium';
    paras.push({
      i: paras.length,
      top,
      speaker: who,
      kind: m[6] !== undefined ? 'kommentar' : 'p',
      klasse: m[3] ?? '',
      text,
    });
  }
  const [d, mo, y] = attr('sitzung-datum').split('.');
  return {
    wp: Number(attr('wahlperiode')),
    nr: Number(attr('sitzung-nr')),
    date: `${y}-${mo}-${d}`,
    paras,
    preliminary: /endgültige Stenografische Bericht/.test(xml),
  };
};

/** Dateiname eines Protokolls ohne Endung, z. B. "21007" */
export const protocolName = (wp: number, nr: number) => `${wp}${String(nr).padStart(3, '0')}`;

export const loadProtocol = (dir: string, wp: number, nr: number) =>
  parseProtocol(readFileSync(`${dir}/${protocolName(wp, nr)}.xml`, 'utf8'));

const VOTE =
  /Wer stimmt|Gegenprobe|Handzeichen|Enthaltungen\?|enthält sich|zu erheben|abstimm|angenommen|abgelehnt|überwiesen|Überweisung|abgesetzt|zurückverwiesen|beschlussfähig/i;
const CALL =
  /Wir kommen (jetzt |nun )?zur Abstimmung|Abstimmung über|Abstimmungen? zu|Ich rufe|Tagesordnungspunkt|Zusatzpunkt|Wir stimmen/i;

const docRe = (n: string) => new RegExp(`(?<![\\d/])${n.replace('/', '\\s?/\\s?')}(?![\\d])`);

export type Excerpt = { nr: number; date: string; start: number; end: number; hits: number[]; text: string };

// Absätze des Präsidiums, die eine Drucksache des Vorgangs nennen und in einem Abstimmungszusammenhang stehen;
// je Treffer der Block vom Aufruf bis zum letzten zusammenhängenden Präsidiumsabsatz
export const findExcerpts = (p: Protocol, docNumbers: string[], maxParas = 14): Excerpt[] => {
  const res = docNumbers.map(docRe);
  const paras = p.paras;
  const blocks: [number, number, number][] = [];
  for (const para of paras) {
    // Treffer: Präsidiumsabsatz oder Tagesordnungsüberschrift (bei Abstimmungen ohne Aussprache steht die Drucksache nur dort)
    if (para.speaker === 'redner' || para.kind !== 'p') continue;
    if (!res.some((r) => r.test(para.text))) continue;
    // Abstimmungszusammenhang: dieser oder einer der nächsten Präsidiumsabsätze enthält Abstimmungsformeln
    let j = para.i;
    let vote = false;
    while (j < paras.length && j < para.i + maxParas && (paras[j].speaker !== 'redner' || paras[j].kind !== 'p')) {
      if (paras[j].kind === 'p' && VOTE.test(paras[j].text)) vote = true;
      if (j > para.i && paras[j].kind === 'p' && paras[j].top !== para.top) break;
      j++;
    }
    if (!vote) continue;
    let s = para.i;
    for (let k = para.i - 1; k >= 0 && k >= para.i - 4; k--) {
      if (paras[k].speaker === 'redner' || paras[k].top !== para.top) break;
      if (paras[k].kind === 'p') s = k;
      if (paras[k].kind === 'p' && CALL.test(paras[k].text)) break;
    }
    blocks.push([s, j - 1, para.i]);
  }
  blocks.sort((a, b) => a[0] - b[0]);
  const merged: { start: number; end: number; hits: number[] }[] = [];
  for (const [s, e, h] of blocks) {
    const last = merged[merged.length - 1];
    if (last && s <= last.end + 1) {
      last.end = Math.max(last.end, e);
      last.hits.push(h);
    } else merged.push({ start: s, end: e, hits: [h] });
  }
  return merged.map((b) => ({
    nr: p.nr,
    date: p.date,
    ...b,
    text: paras
      .slice(b.start, b.end + 1)
      .map((x) => (x.kind === 'kommentar' ? `[${x.text}]` : x.kind === 'name' ? `${x.text}` : x.text))
      .join('\n'),
  }));
};

// Rückfall für vorläufige, abgeschnittene XML-Fassungen: Rohtext des PDFs (pdftotext -raw)
export const cleanPdfText = (raw: string) =>
  raw
    .replace(/­/g, '')
    .replace(/([a-zäöüß])-\n(?=[a-zäöüß])/g, '$1')
    .replace(/^\((?:A|B|C|D)\)\s*$/gm, '')
    .replace(/[ \t ]+/g, ' ');

export const findPdfExcerpts = (
  nr: number,
  date: string,
  text: string,
  docNumbers: string[],
  before = 1200,
  after = 2500,
): Excerpt[] => {
  const windows: [number, number, number][] = [];
  for (const n of docNumbers) {
    const re = new RegExp(docRe(n).source, 'g');
    for (const m of text.matchAll(re)) {
      const pos = m.index ?? 0;
      if (!VOTE.test(text.slice(pos, pos + 1500))) continue;
      windows.push([Math.max(0, pos - before), Math.min(text.length, pos + after), pos]);
    }
  }
  windows.sort((a, b) => a[0] - b[0]);
  const merged: { start: number; end: number; hits: number[] }[] = [];
  for (const [s, e, h] of windows) {
    const last = merged[merged.length - 1];
    if (last && s <= last.end) {
      last.end = Math.max(last.end, e);
      last.hits.push(h);
    } else merged.push({ start: s, end: e, hits: [h] });
  }
  return merged.map((b) => ({ nr, date, ...b, text: text.slice(b.start, b.end) }));
};

// Bei Gesetzen folgt die Schlussabstimmung oft erst nach Erklärungen oder Änderungsanträgen, also außerhalb des Ausschnitts.
// Ab dem Ende des Ausschnitts im selben Tagesordnungspunkt den nächsten Präsidiumsabsatz mit "Dritte Beratung"/"Schlussabstimmung"
// suchen. Abbruch, sobald eine Abstimmung über eine fremde Drucksache aufgerufen wird.
export const findFinalVote = (p: Protocol, after: number, ownDocs: string[], maxParas = 120): string | undefined => {
  const paras = p.paras;
  const top = paras[after]?.top;
  const own = ownDocs.map(docRe);
  for (let j = after + 1; j < paras.length && j <= after + maxParas; j++) {
    const x = paras[j];
    if (x.top !== top) return undefined;
    if (x.speaker !== 'praesidium' || x.kind !== 'p') continue;
    if (/Abstimmung über|empfiehlt|Wir kommen zur Abstimmung/.test(x.text)) {
      const docs = [...x.text.matchAll(/\b\d{2}\s?\/\s?\d{1,5}\b/g)].map((m) => m[0].replace(/\s/g, ''));
      if (docs.length && !docs.some((d) => own.some((r) => r.test(d)))) return undefined;
    }
    if (!/[Dd]ritte[nr]? Beratung|Schlussabstimmung/.test(x.text)) continue;
    const out: string[] = [];
    for (let k = j; k < paras.length && k < j + 12; k++) {
      if (paras[k].speaker === 'redner' && paras[k].kind === 'p') break;
      if (paras[k].kind !== 'p') continue;
      out.push(paras[k].text);
      if (/\b(angenommen|abgelehnt)\b/.test(paras[k].text)) break;
    }
    return out.join('\n');
  }
  return undefined;
};
