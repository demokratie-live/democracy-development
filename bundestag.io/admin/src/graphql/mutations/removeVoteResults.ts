import { gql } from '@apollo/client';

export const REMOVE_VOTE_RESULTS = gql`
  mutation removeProcedureVoteResults($procedureId: String!) {
    removeProcedureVoteResults(procedureId: $procedureId) {
      procedureId
      customData {
        voteResultsRemovedAt
      }
    }
  }
`;
