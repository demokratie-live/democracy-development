import { getServerSession } from 'next-auth';
import { REMOVE_VOTE_RESULTS } from '../../../graphql/mutations/removeVoteResults';
import { getApolloClient } from '../../../lib/apolloClient';
import { authOptions } from '../auth/[...nextauth]';

/** Removes a wrongly entered result of a vote by show of hands. */
const removeVoteResults = async (req, res) => {
  const session = await getServerSession(req, res, authOptions);
  if (!session?.user) {
    return res.status(401).send('not authorized');
  }

  const { procedureId } = req.body ?? {};
  if (!procedureId) {
    return res.status(400).send('procedureId nötig');
  }

  const client = getApolloClient(undefined, {
    headers: {
      'bio-auth-token': process.env.BIO_EDIT_TOKEN,
    },
  });
  try {
    await client.mutate({
      mutation: REMOVE_VOTE_RESULTS,
      variables: { procedureId: String(procedureId) },
      context: {
        headers: {
          'bio-auth-token': process.env.BIO_EDIT_TOKEN,
        },
      },
    });
  } catch (e) {
    console.log(e?.graphQLErrors?.[0] ?? e);
    return res.status(500).send(e?.graphQLErrors?.[0]?.message ?? e?.message ?? 'save failed');
  }

  res.end();
};

export default removeVoteResults;
