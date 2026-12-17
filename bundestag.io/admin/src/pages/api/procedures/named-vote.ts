import { getServerSession } from 'next-auth';
import { REMOVE_NAMED_VOTE, RESTORE_NAMED_VOTE } from '../../../graphql/mutations/namedVote';
import { getApolloClient } from '../../../lib/apolloClient';
import { authOptions } from '../auth/[...nextauth]';

const MUTATIONS = { remove: REMOVE_NAMED_VOTE, restore: RESTORE_NAMED_VOTE };

/** Marks a procedure as no named vote (action "remove") or lifts that (action "restore"). */
const namedVote = async (req, res) => {
  const session = await getServerSession(req, res, authOptions);
  if (!session?.user) {
    return res.status(401).send('not authorized');
  }

  const { procedureId, action } = req.body ?? {};
  if (!procedureId || !Object.hasOwn(MUTATIONS, action)) {
    return res.status(400).send('procedureId und action (remove oder restore) nötig');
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

export default namedVote;
