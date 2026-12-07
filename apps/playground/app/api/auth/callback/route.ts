import { type NextRequest, NextResponse } from 'next/server';
import { resolveGrantedTeam } from '@/lib/gateway';
import { writeSession } from '@/lib/session';
import {
  exchangeCode,
  getReturnPath,
  OAUTH_COOKIE,
  verifyIdToken,
} from '@/lib/vercel-oauth';

export async function GET(request: NextRequest) {
  const { origin, searchParams } = request.nextUrl;
  const pending = new URLSearchParams(request.cookies.get(OAUTH_COOKIE)?.value);

  const finish = (error?: string) => {
    const url = new URL(getReturnPath(pending.get('returnTo')), origin);
    if (error) url.searchParams.set('error', error);

    const response = NextResponse.redirect(url);
    response.cookies.delete({ name: OAUTH_COOKIE, path: '/api/auth' });
    return response;
  };

  // Vercel reports a failed or cancelled sign-in with an `error` parameter.
  const error = searchParams.get('error');
  if (error) {
    return finish(error);
  }

  const code = searchParams.get('code');
  const state = searchParams.get('state');
  const nonce = pending.get('nonce');
  const codeVerifier = pending.get('codeVerifier');

  if (
    !code ||
    !state ||
    !nonce ||
    !codeVerifier ||
    state !== pending.get('state')
  ) {
    return finish('invalid_state');
  }

  try {
    const tokens = await exchangeCode({
      code,
      codeVerifier,
      redirectUri: `${origin}/api/auth/callback`,
    });

    const [user, team] = await Promise.all([
      verifyIdToken(tokens.id_token, nonce),
      resolveGrantedTeam(tokens.access_token),
    ]);

    await writeSession({
      user,
      accessToken: tokens.access_token,
      refreshToken: tokens.refresh_token,
      expiresAt: Date.now() + tokens.expires_in * 1000,
      team,
    });
  } catch (error) {
    console.error('Sign in with Vercel failed:', error);
    return finish('sign_in_failed');
  }

  return finish();
}
