import { getLanguageModels } from '@/lib/models';
import { getFreshSession } from '@/lib/session';

/**
 * Lists the language models with their eligibility for the user's team. The
 * page loads this when the access token had expired while it rendered,
 * because only Route Handlers can refresh the token.
 */
export async function GET() {
  const session = await getFreshSession();

  if (!session?.team) {
    return Response.json({ error: 'Not signed in.' }, { status: 401 });
  }

  return Response.json(await getLanguageModels(session.accessToken));
}
