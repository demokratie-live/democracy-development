#!/usr/bin/env node
/**
 * Removes vote dates of WP 19/20 procedures that the Bundestag never voted on
 * (see PRUEFUNG.md). Uses the mutation clearProcedureVoteDate, the same one as
 * the admin: the date moves to customData.clearedVoteDates, so the import does
 * not set it again, and sync-procedures removes it in the app with its next run.
 *
 * Dry run (default, reads only):   node clear-vote-dates.mjs
 * One procedure first:             BIO_EDIT_TOKEN=… node clear-vote-dates.mjs --apply --only=304682
 * All:                             BIO_EDIT_TOKEN=… node clear-vote-dates.mjs --apply
 * Other API (e.g. port-forward):   BIO_URL=http://localhost:3100/ …
 *
 * Undo for one procedure: "Abstimmungsdatum wiederherstellen" in the admin
 * (mutation restoreProcedureVoteDate).
 */
import { readFile } from 'node:fs/promises';

const url = process.env.BIO_URL ?? 'https://api.bundestag.io/';
const token = process.env.BIO_EDIT_TOKEN;
const apply = process.argv.includes('--apply');
const onlyArg = process.argv.find((a) => a.startsWith('--only='));
const only = onlyArg ? new Set(onlyArg.slice('--only='.length).split(',')) : null;

if (apply && !token) {
  console.error('BIO_EDIT_TOKEN fehlt (nötig für --apply).');
  process.exit(1);
}

const list = JSON.parse(
  await readFile(new URL('./vote-dates.json', import.meta.url), 'utf8'),
).filter((p) => !only || only.has(p.procedureId));
if (only && list.length !== only.size) {
  console.error('--only enthält Vorgänge, die nicht in vote-dates.json stehen.');
  process.exit(1);
}

const gql = async (query, variables, withToken = false) => {
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(withToken ? { 'bio-auth-token': token } : {}),
    },
    body: JSON.stringify({ query, variables }),
  });
  const text = await res.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    throw new Error(`HTTP ${res.status}: ${text.slice(0, 200)}`);
  }
  if (body.errors?.length) throw new Error(body.errors.map((e) => e.message).join('; '));
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return body.data;
};

const READ = `query ($id: String!) { procedure(procedureId: $id) { procedureId voteDate customData { clearedVoteDates } } }`;
const CLEAR = `mutation ($id: String!) { clearProcedureVoteDate(procedureId: $id) { procedureId voteDate customData { clearedVoteDates } } }`;

const count = { cleared: 0, wouldClear: 0, alreadyGone: 0, changed: 0, failed: 0 };
console.log(`${apply ? 'AUSFÜHRUNG' : 'PROBELAUF'} gegen ${url}, ${list.length} Vorgänge\n`);

for (const p of list) {
  const label = `${p.procedureId} (${p.voteDate.slice(0, 10)}) ${p.title.slice(0, 60)}`;
  try {
    const { procedure } = await gql(READ, { id: p.procedureId });
    if (!procedure) throw new Error('Vorgang nicht gefunden');
    if (!procedure.voteDate) {
      count.alreadyGone += 1;
      console.log(`  schon ohne Datum  ${label}`);
      continue;
    }
    if (new Date(procedure.voteDate).getTime() !== new Date(p.voteDate).getTime()) {
      count.changed += 1;
      console.log(`  ÜBERSPRUNGEN      ${label}: Datum ist inzwischen ${procedure.voteDate}`);
      continue;
    }
    if (!apply) {
      count.wouldClear += 1;
      console.log(`  würde löschen     ${label}`);
      continue;
    }
    const { clearProcedureVoteDate: after } = await gql(CLEAR, { id: p.procedureId }, true);
    if (after.voteDate) throw new Error(`Datum danach noch gesetzt: ${after.voteDate}`);
    count.cleared += 1;
    console.log(`  gelöscht          ${label}`);
  } catch (err) {
    count.failed += 1;
    console.log(`  FEHLER            ${label}: ${err.message}`);
  }
}

console.log(
  `\n${apply ? `gelöscht: ${count.cleared}` : `würde löschen: ${count.wouldClear}`}, schon ohne Datum: ${count.alreadyGone}, ` +
    `übersprungen (Datum geändert): ${count.changed}, Fehler: ${count.failed}`,
);
process.exit(count.failed ? 1 : 0);
