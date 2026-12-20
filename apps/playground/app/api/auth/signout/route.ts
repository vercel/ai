import { type NextRequest, NextResponse } from 'next/server';
import { clearSession, readSession } from '@/lib/session';
import { revokeToken } from '@/lib/vercel-oauth';

export async function POST(request: NextRequest) {
  const session = await readSession();

  if (session) {
    // Revoking is best effort: the user is signed out of this app either way.
    await revokeToken(session.accessToken).catch(error => {
      console.error('Could not revoke the Vercel access token:', error);
    });
  }

  await clearSession();

  return NextResponse.redirect(new URL('/', request.nextUrl.origin), 303);
}
