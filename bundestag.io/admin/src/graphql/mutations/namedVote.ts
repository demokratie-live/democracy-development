import { gql } from '@apollo/client';

const FIELDS = `
  procedureId
  namedVote
  customData {
    namedVoteRemovedAt
  }
`;

export const REMOVE_NAMED_VOTE = gql`
  mutation removeProcedureNamedVote($procedureId: String!) {
    removeProcedureNamedVote(procedureId: $procedureId) {
      ${FIELDS}
    }
  }
`;

export const RESTORE_NAMED_VOTE = gql`
  mutation restoreProcedureNamedVote($procedureId: String!) {
    restoreProcedureNamedVote(procedureId: $procedureId) {
      ${FIELDS}
    }
  }
`;
