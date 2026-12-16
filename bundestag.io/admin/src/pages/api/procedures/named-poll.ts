import { getServerSession } from 'next-auth';
import { SET_NAMED_POLL } from '../../../graphql/mutations/setNamedPoll';
import { getApolloClient } from '../../../lib/apolloClient';
import { authOptions } from '../auth/[...nextauth]';

/** Assigns a named poll of bundestag.de to a procedure (webId empty or null removes it). */
const setNamedPoll = async (req, res) => {
  const session = await getServerSession(req, res, authOptions);
  if (!session?.user) {
    return res.status(401).send('not authorized');
  }

  const { procedureId, webId } = req.body ?? {};
  if (!procedureId) {
    return res.status(400).send('procedureId fehlt');
  }

  const client = getApolloClient(undefined, {
    headers: {
      'bio-auth-token': process.env.BIO_EDIT_TOKEN,
    },
  });
  try {
    await client.mutate({
      mutation: SET_NAMED_POLL,
      variables: { procedureId: String(procedureId), webId: webId ? String(webId) : null },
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

export default setNamedPoll;
