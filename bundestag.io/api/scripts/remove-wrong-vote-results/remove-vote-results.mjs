#!/usr/bin/env node
/**
 * Removes results that were entered for votes that never took place (see vote-results.json).
 * Uses the mutation removeProcedureVoteResults, the same one as "Ergebnis entfernen" in the
 * admin: the result moves to customData.removedVoteResults, and sync-procedures removes it in
 * the app with its next run.
 *
 * Needs the API and sync-procedures from this PR deployed.
 *
 * Dry run (default, reads only):   node remove-vote-results.mjs
 * One procedure first:             BIO_EDIT_TOKEN=… node remove-vote-results.mjs --apply --only=330036
 * All:                             BIO_EDIT_TOKEN=… node remove-vote-results.mjs --apply
 * Other API (e.g. port-forward):   BIO_URL=http://localhost:3100/ …
 *
 * A procedure is only touched while its result still has the counts listed in the file, so a
 * result entered again in the meantime stays.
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
  await readFile(new URL('./vote-results.json', import.meta.url), 'utf8'),
).filter((p) => !only || only.has(p.procedureId));
if (only && list.length !== only.size) {
  console.error('--only enthält Vorgänge, die nicht in vote-results.json stehen.');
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

const READ = `query ($id: String!) { procedure(procedureId: $id) { procedureId customData { voteResults { yes no abstination } } } }`;
const REMOVE = `mutation ($id: String!) { removeProcedureVoteResults(procedureId: $id) { procedureId customData { voteResults { yes no abstination } voteResultsRemovedAt } } }`;

const counts = (r) => `${r?.yes ?? 0}/${r?.no ?? 0}/${r?.abstination ?? 0}`;

const count = { removed: 0, wouldRemove: 0, alreadyGone: 0, changed: 0, failed: 0 };
console.log(`${apply ? 'AUSFÜHRUNG' : 'PROBELAUF'} gegen ${url}, ${list.length} Vorgänge\n`);

for (const p of list) {
  const label = `${p.procedureId} (${counts(p.entered)}) ${p.title.slice(0, 60)}`;
  try {
    const { procedure } = await gql(READ, { id: p.procedureId });
    if (!procedure) throw new Error('Vorgang nicht gefunden');
    const current = procedure.customData?.voteResults;
    if (counts(current) === '0/0/0') {
      count.alreadyGone += 1;
      console.log(`  schon ohne Ergebnis  ${label}`);
      continue;
    }
    if (counts(current) !== counts(p.entered)) {
      count.changed += 1;
      console.log(`  ÜBERSPRUNGEN         ${label}: Ergebnis ist inzwischen ${counts(current)}`);
      continue;
    }
    if (!apply) {
      count.wouldRemove += 1;
      console.log(`  würde entfernen      ${label}`);
      continue;
    }
    const { removeProcedureVoteResults: after } = await gql(REMOVE, { id: p.procedureId }, true);
    if (counts(after.customData?.voteResults) !== '0/0/0') {
      throw new Error(`Ergebnis danach noch da: ${counts(after.customData.voteResults)}`);
    }
    count.removed += 1;
    console.log(`  entfernt             ${label}`);
  } catch (err) {
    count.failed += 1;
    console.log(`  FEHLER               ${label}: ${err.message}`);
  }
}

console.log(
  `\n${apply ? `entfernt: ${count.removed}` : `würde entfernen: ${count.wouldRemove}`}, ` +
    `schon ohne Ergebnis: ${count.alreadyGone}, übersprungen (Ergebnis geändert): ${count.changed}, Fehler: ${count.failed}`,
);
process.exit(count.failed ? 1 : 0);
