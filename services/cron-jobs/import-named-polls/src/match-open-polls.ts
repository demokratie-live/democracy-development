/**
 * Proposes hand assignments for named polls the import could not match to a procedure, and
 * applies the unambiguous ones on request.
 *
 *   DB_URL=… pnpm match-open-polls                       # report only, polls since WP 19 (2017-10-24)
 *   DB_URL=… pnpm match-open-polls --since=2021-10-26     # from a later date, here WP 20
 *   DB_URL=… pnpm match-open-polls --apply                # assign the unambiguous ones
 *
 * An assignment is the same as the one in the admin (customData.namedPoll). Afterwards import the
 * assigned polls: ONLY_WEB_IDS=<ids from the output> pnpm start
 */
import { NAMEDPOLL as NAMEDPOLL_DEFINITIONS } from '@democracy-deutschland/bundestag.io-definitions';
import { mongoConnect, NamedPollModel, ProcedureModel } from '@democracy-deutschland/bundestagio-common';

const DOCUMENT_IDS = /(\d{2}\/\d{2,6})/g;
const AMENDMENT = NAMEDPOLL_DEFINITIONS.TITLE.FIND_AENDERUNGSANTRAG_OR_ENTSCHLIESSUNGSANTRAG_OR_EINSPRUCH;
const AMENDMENT_DESCRIPTION =
  NAMEDPOLL_DEFINITIONS.DESCRIPTION.FIND_AENDERUNGSANTRAG_OR_ENTSCHLIESSUNGSANTRAG_OR_EINSPRUCH;

const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}`))?.split('=')[1] ?? '';

const run = async () => {
  const since = new Date(arg('since') || '2017-10-24');
  const apply = process.argv.includes('--apply');

  const polls = await NamedPollModel.find({ procedureId: null, date: { $gte: since } })
    .sort({ date: 1 })
    .lean();
  const applied: string[] = [];
  let skipped = 0;

  console.log(`${polls.length} named polls without procedure since ${since.toISOString().slice(0, 10)}\n`);
  for (const poll of polls) {
    const title = poll.title ?? '';
    const description = poll.description ?? '';
    if (title.search(AMENDMENT) !== -1 || description.search(AMENDMENT_DESCRIPTION) !== -1) {
      skipped += 1;
      continue;
    }
    const documentIds = [...new Set([...description.matchAll(DOCUMENT_IDS)].map((m) => m[1]))];
    const candidates = documentIds.length
      ? await ProcedureModel.find(
          {
            'customData.namedPoll.webId': null,
            importantDocuments: {
              $elemMatch: { type: { $in: ['Antrag', 'Gesetzentwurf'] }, number: { $in: documentIds } },
            },
          },
          { procedureId: 1, title: 1, customData: 1 },
        ).lean()
      : [];

    const day = poll.date ? new Date(poll.date).toISOString().slice(0, 10) : '?';
    const head = `${poll.webId}\t${day}\t${title.slice(0, 80)}`;
    if (candidates.length !== 1) {
      const found = candidates.map((c) => c.procedureId).join(', ') || 'kein Vorgang';
      console.log(
        `${head}\n\t${candidates.length > 1 ? 'mehrdeutig' : 'offen'}: ${found} (Drucksachen ${documentIds.join(', ') || '–'})`,
      );
      continue;
    }

    const [procedure] = candidates;
    const results = procedure.customData?.voteResults;
    const entered = Boolean(results && ((results.yes ?? 0) > 0 || (results.no ?? 0) > 0));
    console.log(
      `${head}\n\t→ ${procedure.procedureId} ${procedure.title.slice(0, 70)}${entered ? ' (Ergebnis eingetragen)' : ''}`,
    );

    if (apply) {
      await ProcedureModel.updateOne(
        { procedureId: procedure.procedureId },
        { $set: { 'customData.namedPoll': { webId: poll.webId, setAt: new Date() } } },
      );
      await NamedPollModel.updateMany(
        { procedureId: procedure.procedureId, webId: { $ne: poll.webId } },
        { $set: { procedureId: null } },
      );
      await NamedPollModel.updateOne({ webId: poll.webId }, { $set: { procedureId: procedure.procedureId } });
      applied.push(poll.webId);
    }
  }

  console.log(`\n${skipped} Änderungs-/Entschließungsanträge und Einsprüche übersprungen`);
  if (apply) {
    console.log(`${applied.length} zugeordnet. Jetzt importieren: ONLY_WEB_IDS=${applied.join(',')} pnpm start`);
  } else {
    console.log('Nur Bericht. Mit --apply werden die eindeutigen Treffer (→) zugeordnet.');
  }
};

(async () => {
  if (!process.env.DB_URL) {
    throw new Error('you have to set environment variable: DB_URL');
  }
  await mongoConnect(process.env.DB_URL);
  await run();
  process.exit(0);
})();
