import { gql } from '@apollo/client';

export const SET_NAMED_POLL = gql`
  mutation setProcedureNamedPoll($procedureId: String!, $webId: String) {
    setProcedureNamedPoll(procedureId: $procedureId, webId: $webId) {
      procedureId
      namedVote
      customData {
        namedPoll {
          webId
          setAt
          importedAt
          swap
        }
      }
    }
  }
`;
