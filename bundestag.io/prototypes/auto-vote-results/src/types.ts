// Ausschnitte der bundestag.io-Typen, soweit der Prototyp sie liest.

export type ApiVote = 'YES' | 'NO' | 'ABSTINATION';

export type ApiProcedure = {
  procedureId: string;
  title: string;
  type: string;
  namedVote?: boolean | null;
  importantDocuments?: { type: string; editor?: string | null; number: string }[] | null;
  history?: { initiator?: string | null }[] | null;
  customData?: {
    voteResults?: {
      decisionText?: string | null;
      votingDocument?: string | null;
      votingRecommendation?: boolean | null;
      partyVotes?: { party: string; main: ApiVote }[] | null;
    } | null;
  } | null;
};

export type ApiConferenceWeek = {
  sessions?:
    | {
        date?: string | null;
        session?: string | null;
        tops?:
          | {
              top?: string | null;
              topic?: { procedureIds?: string[] | null }[] | null;
              status?: { line?: string | null }[] | null;
            }[]
          | null;
      }[]
    | null;
};
