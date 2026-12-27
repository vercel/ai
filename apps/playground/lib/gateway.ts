import {
  createGateway,
  GatewayAuthenticationError,
  GatewayError,
} from '@ai-sdk/gateway';
import type { Team } from './session';

/**
 * Creates an AI Gateway provider that acts as the signed-in user.
 *
 * The user's Vercel access token is the credential, so requests are billed to
 * the user's team instead of this app. `teamIdOrSlug` is required because the
 * token alone does not tell AI Gateway which team to use.
 */
export function createUserGateway({
  accessToken,
  team,
}: {
  accessToken: string;
  team: Team;
}) {
  return createGateway({ apiKey: accessToken, teamIdOrSlug: team.id });
}

function isAccessDenied(error: unknown): boolean {
  return (
    GatewayError.isInstance(error) &&
    (error.statusCode === 401 || error.statusCode === 403)
  );
}

/**
 * Finds the team that the user granted AI Gateway access to.
 *
 * The user chooses that team on the Vercel consent page, but neither the token
 * response nor the ID token names it. The Vercel API lists every team of the
 * user, so this asks AI Gateway for the credit balance of each team until one
 * accepts the access token.
 */
export async function resolveGrantedTeam(
  accessToken: string,
): Promise<Team | undefined> {
  const response = await fetch('https://api.vercel.com/v2/teams?limit=100', {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (!response.ok) {
    return undefined;
  }

  const {
    teams = [],
  }: { teams?: Array<{ id: string; name?: string; slug?: string }> } =
    await response.json();

  for (const { id, name, slug } of teams) {
    const team: Team = { id, name: name ?? id, slug };

    try {
      await createUserGateway({ accessToken, team }).getCredits();
      return team;
    } catch (error) {
      if (!isAccessDenied(error)) {
        throw error;
      }
    }
  }

  return undefined;
}

/**
 * AI Gateway links to dashboard pages through `vercel.com/d?to=…`, with a
 * `[team]` placeholder that makes the user choose a team. This replaces those
 * links with direct links to the pages of the given team.
 */
function linkToTeam(message: string, team: Team | undefined): string {
  const slug = team?.slug;
  if (!slug) return message;

  return message.replace(
    /https:\/\/vercel\.com\/d\?to=([^\s)]+)/g,
    (link, encodedPath: string) => {
      try {
        const path = decodeURIComponent(encodedPath);
        if (!path.startsWith('/[team]/')) return link;

        return `https://vercel.com/${encodeURIComponent(slug)}${path.slice('/[team]'.length)}`;
      } catch {
        return link;
      }
    },
  );
}

/** Turns an error from a model request into a message for the user. */
export function getErrorMessage(error: unknown, team?: Team): string {
  // Other 403 errors, such as a model that the team's plan cannot use, carry
  // a message from AI Gateway that tells the user what to do.
  if (GatewayAuthenticationError.isInstance(error)) {
    return 'AI Gateway did not accept your Vercel sign-in for this team. Switch to a team that can use AI Gateway, or sign in again.';
  }

  return error instanceof Error
    ? linkToTeam(error.message, team)
    : 'Something went wrong.';
}

/** Dashboard page where the team buys AI Gateway credits. */
export function getTopUpUrl(team: Team | undefined): string {
  const path = '/~/ai?modal=top-up';

  return team?.slug
    ? `https://vercel.com/${encodeURIComponent(team.slug)}${path}`
    : `https://vercel.com/d?to=${encodeURIComponent(`/[team]${path}`)}`;
}
