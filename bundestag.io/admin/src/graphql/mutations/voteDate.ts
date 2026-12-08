import { gql } from '@apollo/client';

const FIELDS = `
  procedureId
  voteDate
  customData {
    clearedVoteDates
  }
`;

export const CLEAR_VOTE_DATE = gql`
  mutation clearProcedureVoteDate($procedureId: String!) {
    clearProcedureVoteDate(procedureId: $procedureId) {
      ${FIELDS}
    }
  }
`;

export const RESTORE_VOTE_DATE = gql`
  mutation restoreProcedureVoteDate($procedureId: String!) {
    restoreProcedureVoteDate(procedureId: $procedureId) {
      ${FIELDS}
    }
  }
`;
