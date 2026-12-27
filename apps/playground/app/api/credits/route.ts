import { createUserGateway } from '@/lib/gateway';
import { getFreshSession } from '@/lib/session';

/** Returns the AI Gateway credit balance of the team that pays for requests. */
export async function GET() {
  const session = await getFreshSession();

  if (!session?.team) {
    return Response.json({ error: 'Not signed in.' }, { status: 401 });
  }

  try {
    const credits = await createUserGateway({
      accessToken: session.accessToken,
      team: session.team,
    }).getCredits();

    return Response.json(credits);
  } catch (error) {
    console.error('Could not read the AI Gateway credit balance:', error);
    return Response.json({ error: 'Balance unavailable.' }, { status: 502 });
  }
}
