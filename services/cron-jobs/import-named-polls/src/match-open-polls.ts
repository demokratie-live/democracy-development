/**
 * Proposes hand assignments for named polls the import could not match to a procedure, and
 * applies the unambiguous ones on request.
 *
 *   DB_URL=… pnpm match-open-polls                       # report only, polls since WP 19 (2017-10-24)
 *   DB_URL=… pnpm match-open-polls --since 2021-10-26     # from a later date, here WP 20
 *   DB_URL=… pnpm match-open-polls --apply                # assign the unambiguous ones
 *
 * An assignment is the same as the one in the admin (customData.namedPoll). Only unambiguous matches are
 * applied: one procedure, which has no poll yet and no other open poll, and a direction that is
 * clear from the title: "Ablehnung …" was a vote on a recommendation to reject (result swapped),
 * other polls voted on the procedure's own document. Polls on a "Beschlussempfehlung …" and
 * procedures whose stored direction says otherwise are left for a person. Afterwards import the
 * assigned polls: ONLY_WEB_IDS=<ids from the output> pnpm start. The import keeps the direction
 * and text an editor entered before.
 */
import { NAMEDPOLL as NAMEDPOLL_DEFINITIONS } from '@democracy-deutschland/bundestag.io-definitions';
import { mongoConnect, NamedPollModel, ProcedureModel } from '@democracy-deutschland/bundestagio-common';
import { voteDirection, VotingDocument } from './vote-direction';
import { decideAssignment, OpenPollCandidate } from './open-poll-decision';

const DOCUMENT_IDS = /(\d{2}\/\d{2,6})/g;
const AMENDMENT = NAMEDPOLL_DEFINITIONS.TITLE.FIND_AENDERUNGSANTRAG_OR_ENTSCHLIESSUNGSANTRAG_OR_EINSPRUCH;
const AMENDMENT_DESCRIPTION =
  NAMEDPOLL_DEFINITIONS.DESCRIPTION.FIND_AENDERUNGSANTRAG_OR_ENTSCHLIESSUNGSANTRAG_OR_EINSPRUCH;

// --since=2021-10-26 or --since 2021-10-26
const arg = (name: string) => {
  const i = process.argv.findIndex((a) => a === `--${name}` || a.startsWith(`--${name}=`));
  if (i === -1) return '';
  return process.argv[i].includes('=') ? process.argv[i].split('=')[1] : (process.argv[i + 1] ?? '');
};

type Proposal = { webId: string; title: string; line: string; candidates: OpenPollCandidate[]; documentIds: string[] };

const run = async () => {
  const since = new Date(arg('since') || '2017-10-24');
  if (Number.isNaN(since.getTime())) {
    throw new Error(`--since: kein Datum: ${arg('since')}`);
  }
  const apply = process.argv.includes('--apply');

  const polls = await NamedPollModel.find({ procedureId: null, date: { $gte: since } })
    .sort({ date: 1 })
    .lean();
  let skipped = 0;
  const proposals: Proposal[] = [];

  for (const poll of polls) {
    const title = poll.title ?? '';
    const description = poll.description ?? '';
    if (title.search(AMENDMENT) !== -1 || description.search(AMENDMENT_DESCRIPTION) !== -1) {
      skipped += 1;
      continue;
    }
    const documentIds = [...new Set([...description.matchAll(DOCUMENT_IDS)].map((m) => m[1]))];
    const found = documentIds.length
      ? await ProcedureModel.find(
          {
            'customData.namedPoll.webId': null,
            importantDocuments: {
              $elemMatch: { type: { $in: ['Antrag', 'Gesetzentwurf'] }, number: { $in: documentIds } },
            },
          },
          { procedureId: 1, title: 1, type: 1, customData: 1 },
        ).lean()
      : [];
    const candidates: OpenPollCandidate[] = [];
    for (const procedure of found) {
      // a procedure the import already gave a poll keeps it
      if (await NamedPollModel.exists({ procedureId: procedure.procedureId })) continue;
      const results = procedure.customData?.voteResults;
      // what the import will do with this poll once it is assigned
      const direction = voteDirection(procedure, true, 0, 0, title);
      candidates.push({
        procedureId: procedure.procedureId,
        title: procedure.title,
        type: procedure.type,
        entered: Boolean(results && ((results.yes ?? 0) > 0 || (results.no ?? 0) > 0)),
        swapped:
          direction.votingDocument === VotingDocument.RecommendedDecision && direction.votingRecommendation === false,
      });
    }
    const day = poll.date ? new Date(poll.date).toISOString().slice(0, 10) : '?';
    proposals.push({
      webId: poll.webId,
      title,
      line: `${poll.webId}\t${day}\t${title.slice(0, 80)}`,
      candidates,
      documentIds,
    });
  }

  // a procedure with several open polls (e.g. budget: Einzelpläne and Haushaltsgesetz) is for a person to decide
  const pollsPerProcedure = new Map<string, number>();
  proposals.forEach(({ candidates }) =>
    candidates.forEach(({ procedureId }) =>
      pollsPerProcedure.set(procedureId, (pollsPerProcedure.get(procedureId) ?? 0) + 1),
    ),
  );

  console.log(`${polls.length} named polls without procedure since ${since.toISOString().slice(0, 10)}\n`);
  const applied: string[] = [];
  for (const { webId, title, line, candidates, documentIds } of proposals) {
    const { assign, message } = decideAssignment({
      title,
      candidates,
      documentIds,
      openPollsOnCandidate: candidates.length === 1 ? (pollsPerProcedure.get(candidates[0].procedureId) ?? 0) : 0,
    });
    console.log(`${line}\n\t${message}`);
    if (assign && apply) {
      await ProcedureModel.updateOne(
        { procedureId: assign.procedureId },
        { $set: { 'customData.namedPoll': { webId, setAt: new Date() } } },
      );
      await NamedPollModel.updateOne({ webId }, { $set: { procedureId: assign.procedureId } });
      applied.push(webId);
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
