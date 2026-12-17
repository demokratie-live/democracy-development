// Daten für den Prototyp laden, schonend: kleine Seiten, Pausen zwischen den Anfragen, vorhandene Dateien werden übersprungen.
// Große Einzelabfragen (alle Vorgänge einer Wahlperiode auf einmal) haben api.bundestag.io schon kurz lahmgelegt.
//
//   node src/fetch-data.ts <19|20|21> [--data data] [--only procedures,weeks,protocols,pdfs] [--refresh]
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { collectStatusItems } from './status.ts';
import { protocolName } from './protocol.ts';
import type { ApiConferenceWeek, ApiProcedure } from './types.ts';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    data: { type: 'string', default: 'data' },
    only: { type: 'string', default: 'procedures,weeks,protocols,pdfs' },
    refresh: { type: 'boolean', default: false },
  },
});
const WP = Number(positionals[0]);
// Open-Data-Listen der Plenarprotokolle auf bundestag.de je Wahlperiode
const OPEN_DATA_LIST: Record<number, string> = { 19: '543410-543410', 20: '866354-866354', 21: '1058442-1058442' };
const PERIODS: Record<number, [string, string]> = {
  19: ['2017-10-24', '2021-10-26'],
  20: ['2021-10-26', '2025-03-25'],
  21: ['2025-03-25', '9999-12-31'],
};
if (!OPEN_DATA_LIST[WP]) {
  console.error('Aufruf: node src/fetch-data.ts <19|20|21> [--data data] [--only procedures,weeks,protocols,pdfs]');
  process.exit(1);
}
const DATA = values.data!;
const PROTOCOLS = `${DATA}/protocols`;
const steps = new Set(values.only!.split(','));
const API = process.env.BUNDESTAG_IO_API ?? 'https://api.bundestag.io/';
const HEADERS = { 'user-agent': 'Mozilla/5.0 (compatible; bundestag.io-prototype)' };
mkdirSync(PROTOCOLS, { recursive: true });

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Anfrage mit Wartezeit bei Überlast (429, 5xx); nach drei Versuchen Abbruch */
const request = async (url: string, init: RequestInit = {}) => {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(url, { ...init, headers: { ...HEADERS, ...init.headers } });
    if (res.ok || (res.status < 500 && res.status !== 429)) return res;
    if (attempt === 3) throw new Error(`${url}: ${res.status}`);
    console.warn(`${url}: ${res.status}, warte ${30 * attempt} s`);
    await pause(30_000 * attempt);
  }
};

const graphql = async <T>(query: string): Promise<T> => {
  const res = await request(API, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query }),
  });
  const body = (await res.json()) as { data?: T; errors?: unknown[] };
  if (!res.ok || body.errors?.length || !body.data)
    throw new Error(`GraphQL: ${res.status} ${JSON.stringify(body.errors)}`);
  return body.data;
};

/** Seitenweise abfragen, bis eine Seite nicht mehr voll ist */
const paged = async <T>(pageSize: number, page: (offset: number) => Promise<T[]>) => {
  const all: T[] = [];
  for (let offset = 0; ; offset += pageSize) {
    const items = await page(offset);
    all.push(...items);
    process.stdout.write(`\r  ${all.length}`);
    if (items.length < pageSize) break;
    await pause(3000);
  }
  process.stdout.write('\n');
  return all;
};

const PROCEDURE_FIELDS = `procedureId title type namedVote
  importantDocuments { type editor number }
  history { initiator }
  customData { voteResults { decisionText votingDocument votingRecommendation partyVotes { party main } } }`;

const fetchProcedures = async () => {
  const file = `${DATA}/procedures-wp${WP}.json`;
  if (existsSync(file) && !values.refresh) return console.log(`${file} vorhanden`);
  console.log(`Vorgänge WP ${WP}`);
  const all = await paged(
    150,
    async (offset) =>
      (
        await graphql<{ procedures: ApiProcedure[] }>(
          `{ procedures(period: [${WP}], limit: 150, offset: ${offset}) { ${PROCEDURE_FIELDS} } }`,
        )
      ).procedures,
  );
  const unique = [...new Map(all.map((p) => [p.procedureId, p])).values()];
  writeFileSync(file, JSON.stringify(unique));
  console.log(`${unique.length} Vorgänge -> ${file}`);
};

const fetchWeeks = async () => {
  const file = `${DATA}/conference-weeks.json`;
  if (existsSync(file) && !values.refresh) return console.log(`${file} vorhanden`);
  console.log('Sitzungswochen');
  const weeks = await paged(
    50,
    async (offset) =>
      (
        await graphql<{ conferenceWeekDetails: ApiConferenceWeek[] }>(
          `{ conferenceWeekDetails(limit: 50, offset: ${offset}) { sessions { date session tops { top topic { procedureIds } status { line } } } } }`,
        )
      ).conferenceWeekDetails,
  );
  writeFileSync(file, JSON.stringify(weeks));
  console.log(`${weeks.length} Wochen -> ${file}`);
};

/** Download-Links der Open-Data-Liste, z. B. "21007" -> https://www.bundestag.de/resource/blob/…/21007.xml */
const openDataLinks = async () => {
  const links = new Map<string, string>();
  for (let offset = 0; ; offset += 10) {
    const res = await request(
      `https://www.bundestag.de/ajax/filterlist/de/services/opendata/${OPEN_DATA_LIST[WP]}?offset=${offset}`,
    );
    const html = await res.text();
    const found = [...html.matchAll(/https:\/\/www\.bundestag\.de\/resource\/blob\/\d+\/(\d{5})\.xml/g)];
    const before = links.size;
    for (const m of found) links.set(m[1], m[0]);
    if (!found.length || links.size === before) break;
    await pause(1000);
  }
  return links;
};

const download = async (url: string, file: string) => {
  const res = await request(url);
  if (!res.ok) return false;
  writeFileSync(file, Buffer.from(await res.arrayBuffer()));
  return true;
};

const fetchProtocols = async () => {
  // gebraucht werden die Sitzungen mit Statuszeilen in der Wahlperiode
  const weeks: ApiConferenceWeek[] = JSON.parse(readFileSync(`${DATA}/conference-weeks.json`, 'utf8'));
  const [from, to] = PERIODS[WP];
  const sessions = [
    ...new Set(
      collectStatusItems(weeks)
        .filter((it) => it.date >= from && it.date < to)
        .map((it) => it.session),
    ),
  ].sort((a, b) => a - b);
  const missing = sessions.filter((nr) => !existsSync(`${PROTOCOLS}/${protocolName(WP, nr)}.xml`));
  console.log(`Protokolle WP ${WP}: ${sessions.length} Sitzungen, ${missing.length} fehlen`);
  if (!missing.length) return;
  const links = await openDataLinks();
  for (const nr of missing) {
    const name = protocolName(WP, nr);
    // Open-Data-Fassung bevorzugt, sonst dserver (dort teils nur die vorläufige Fassung)
    const ok =
      (links.has(name) && (await download(links.get(name)!, `${PROTOCOLS}/${name}.xml`))) ||
      (await download(`https://dserver.bundestag.de/btp/${WP}/${name}.xml`, `${PROTOCOLS}/${name}.xml`));
    console.log(`  ${name} ${ok ? 'ok' : 'nicht gefunden'}`);
    await pause(1000);
  }
};

const fetchPdfs = async () => {
  // nur für vorläufige XML-Fassungen, die manchmal abgeschnitten sind; braucht pdftotext (poppler)
  const preliminary = readdirSync(PROTOCOLS)
    .filter((f) => new RegExp(`^${WP}\\d{3}\\.xml$`).test(f))
    .map((f) => f.slice(0, -4))
    .filter((name) => !existsSync(`${PROTOCOLS}/${name}.raw.txt`))
    .filter((name) => /endgültige Stenografische Bericht/.test(readFileSync(`${PROTOCOLS}/${name}.xml`, 'utf8')));
  console.log(`PDFs für ${preliminary.length} vorläufige Protokolle`);
  for (const name of preliminary) {
    const pdf = `${PROTOCOLS}/${name}.pdf`;
    if (!(await download(`https://dserver.bundestag.de/btp/${WP}/${name}.pdf`, pdf))) {
      console.log(`  ${name}.pdf nicht gefunden`);
      continue;
    }
    try {
      execFileSync('pdftotext', ['-raw', pdf, `${PROTOCOLS}/${name}.raw.txt`]);
      console.log(`  ${name} ok`);
    } catch {
      console.warn('pdftotext nicht verfügbar; PDFs werden übersprungen');
      return;
    }
    await pause(1000);
  }
};

if (steps.has('procedures')) await fetchProcedures();
if (steps.has('weeks')) await fetchWeeks();
if (steps.has('protocols')) await fetchProtocols();
if (steps.has('pdfs')) await fetchPdfs();
