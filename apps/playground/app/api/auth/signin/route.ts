import { type NextRequest, NextResponse } from 'next/server';
import {
  createAuthorizationRequest,
  getReturnPath,
  OAUTH_COOKIE,
} from '@/lib/vercel-oauth';

export async function GET(request: NextRequest) {
  const { url, state, nonce, codeVerifier } = createAuthorizationRequest({
    redirectUri: `${request.nextUrl.origin}/api/auth/callback`,
    forceConsent: request.nextUrl.searchParams.has('consent'),
  });

  const response = NextResponse.redirect(url);
  const returnTo = getReturnPath(request.nextUrl.searchParams.get('returnTo'));

  // The callback needs these values to verify the response from Vercel.
  response.cookies.set(
    OAUTH_COOKIE,
    new URLSearchParams({ state, nonce, codeVerifier, returnTo }).toString(),
    {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/api/auth',
      maxAge: 10 * 60,
    },
  );

  return response;
}
