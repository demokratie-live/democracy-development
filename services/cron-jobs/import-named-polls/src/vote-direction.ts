import { PROCEDURE as PROCEDURE_DEFINITIONS } from '@democracy-deutschland/bundestag.io-definitions';
import { IProcedure } from '@democracy-deutschland/bundestagio-common/dist/models/Procedure/schema';

export enum VotingDocument {
  MainDocument = 'mainDocument',
  RecommendedDecision = 'recommendedDecision',
}

type VoteDirection = {
  votingDocument: VotingDocument;
  votingRecommendation: boolean;
  decisionText: string;
};

type ProcedureForDirection = Pick<IProcedure, 'history' | 'currentStatus'> & {
  customData?: {
    voteResults?: {
      votingDocument?: string | null;
      votingRecommendation?: boolean | null;
      decisionText?: string | null;
    } | null;
  } | null;
};

/**
 * bundestag.de titles a poll on a committee's recommendation to reject a motion "Ablehnung eines
 * Antrags …" (also "Ablehnung des Antrags …", "Ablehnung der Streichung …"): yes means rejecting it.
 */
export const isPollOnRejection = (title: string) => /^Ablehnung\b/i.test(title.trim());

/**
 * Which document a named poll voted on, and whether its yes votes mean what the app shows as yes
 * (sync-procedures swaps yes and no for recommendedDecision + votingRecommendation false).
 *
 * A poll assigned by hand usually belongs to a procedure whose DIP history has no named vote, so
 * the history rules below would guess, and guess "swap". There the editor's choice counts
 * (admin: "Ergebnis umdrehen"). Without one the poll title decides: a poll on a recommendation to
 * reject ("Ablehnung …") is swapped, any other poll voted on the procedure's own document.
 */
export const voteDirection = (
  procedure: ProcedureForDirection,
  assignedByHand: boolean,
  yes: number,
  no: number,
  pollTitle = '',
): VoteDirection => {
  if (assignedByHand) {
    const current = procedure.customData?.voteResults;
    if (!current?.votingDocument && isPollOnRejection(pollTitle)) {
      return {
        votingDocument: VotingDocument.RecommendedDecision,
        votingRecommendation: false,
        decisionText: current?.decisionText ?? '',
      };
    }
    return {
      votingDocument:
        current?.votingDocument === VotingDocument.RecommendedDecision
          ? VotingDocument.RecommendedDecision
          : VotingDocument.MainDocument,
      votingRecommendation: current?.votingRecommendation ?? true,
      decisionText: current?.decisionText ?? '',
    };
  }

  // Polls the import matched itself: unchanged rules
  const direction: VoteDirection = {
    votingDocument: VotingDocument.MainDocument,
    votingRecommendation: false,
    decisionText: '',
  };
  const histories = procedure.history ?? [];

  const namedHistoryEntry = histories
    .find(
      (history) =>
        history.decision &&
        history.decision.find(
          (decision) =>
            decision.type && decision.type === PROCEDURE_DEFINITIONS.HISTORY.DECISION.TYPE.NAMENTLICHE_ABSTIMMUNG,
        ),
    )
    ?.decision.find(({ type }) => type === PROCEDURE_DEFINITIONS.HISTORY.DECISION.TYPE.NAMENTLICHE_ABSTIMMUNG);

  const votingRecommendationEntrys = histories.filter(
    ({ initiator }) =>
      initiator && initiator.search(PROCEDURE_DEFINITIONS.HISTORY.INITIATOR.FIND_BESCHLUSSEMPFEHLUNG_BERICHT) !== -1,
  );

  // Handle voting recommendations
  if (
    namedHistoryEntry?.comment?.search(
      PROCEDURE_DEFINITIONS.HISTORY.DECISION.COMMENT.FIND_BESCHLUSSEMPFEHLUNG_ABLEHNUNG,
    ) !== -1
  ) {
    direction.votingDocument = VotingDocument.RecommendedDecision;
  }

  votingRecommendationEntrys.forEach((entry) => {
    if (entry.abstract) {
      if (entry.abstract.search(PROCEDURE_DEFINITIONS.HISTORY.ABSTRACT.EMPFEHLUNG_VORLAGE_ANNAHME) !== -1) {
        direction.votingRecommendation = true;
      } else if (entry.abstract.search(PROCEDURE_DEFINITIONS.HISTORY.ABSTRACT.EMPFEHLUNG_VORLAGE_ABLEHNUNG) !== -1) {
        direction.votingRecommendation = false;
      }
    }
  });

  if (procedure.currentStatus === 'Abgelehnt' && direction.votingDocument === 'mainDocument' && yes > no) {
    direction.votingDocument = VotingDocument.RecommendedDecision;
  }

  return direction;
};
