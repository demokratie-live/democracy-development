import { getServerSession } from 'next-auth';
import { CLEAR_VOTE_DATE, RESTORE_VOTE_DATE } from '../../../graphql/mutations/voteDate';
import { getApolloClient } from '../../../lib/apolloClient';
import { authOptions } from '../auth/[...nextauth]';

const MUTATIONS = { clear: CLEAR_VOTE_DATE, restore: RESTORE_VOTE_DATE };

/** Removes a wrong vote date (action "clear") or puts it back (action "restore"). */
const voteDate = async (req, res) => {
  const session = await getServerSession(req, res, authOptions);
  if (!session?.user) {
    return res.status(401).send('not authorized');
  }

  const { procedureId, action } = req.body ?? {};
  if (!procedureId || !Object.hasOwn(MUTATIONS, action)) {
    return res.status(400).send('procedureId und action (clear oder restore) nötig');
  }

  const client = getApolloClient(undefined, {
    headers: {
      'bio-auth-token': process.env.BIO_EDIT_TOKEN,
    },
  });
  try {
    await client.mutate({
      mutation: MUTATIONS[action],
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

export default voteDate;
