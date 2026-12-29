import { connection } from 'next/server';
import type { ReactNode } from 'react';
import { getEnv } from '@/lib/env';
import { getTopUpUrl } from '@/lib/gateway';
import {
  getDefaultModelIds,
  getLanguageModels,
  getModelIdsFromPath,
} from '@/lib/models';
import { readSession } from '@/lib/session';
import { Playground } from './playground';
import { PlaygroundPreview } from './playground-preview';
import { SignInButton } from './sign-in-button';

const SIGN_IN_ERRORS = new Map([
  ['access_denied', 'You cancelled the sign-in.'],
  ['invalid_state', 'The sign-in request expired. Try again.'],
]);

const buttonClassName =
  'rounded-md bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-700';

function SignOutButton() {
  return (
    <form action="/api/auth/signout" method="post" className="inline">
      <button
        type="submit"
        className="text-sm text-neutral-600 underline hover:text-neutral-900"
      >
        Sign out
      </button>
    </form>
  );
}

function Notice({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-start justify-center gap-4 p-6">
      <h1 className="text-2xl font-semibold">{title}</h1>
      {children}
    </main>
  );
}

/**
 * The playground, or the sign-in when the user is not signed in. The
 * selected models can come from the URL path, see lib/model-path.ts.
 */
export async function HomePage({
  error,
  modelPath,
}: {
  error?: string;
  modelPath?: string;
}) {
  // The page depends on environment variables and the session cookie, so it
  // must be rendered for each request instead of once at build time.
  await connection();

  if (!getEnv()) {
    return (
      <Notice title="Configuration required">
        <p>
          Set <code>VERCEL_OAUTH_CLIENT_ID</code>,{' '}
          <code>VERCEL_OAUTH_CLIENT_SECRET</code>, and{' '}
          <code>SESSION_SECRET</code> in <code>.env.local</code>. The README
          explains how to create the Vercel App.
        </p>
      </Notice>
    );
  }

  const session = await readSession();

  if (!session) {
    return (
      <main className="relative grid min-h-dvh place-items-center bg-neutral-100 p-4">
        <PlaygroundPreview />
        <div className="relative w-full max-w-md space-y-4 rounded-2xl border border-neutral-200 bg-white p-6 shadow-xl sm:p-8">
          <h1 className="text-2xl font-semibold tracking-tight">
            AI SDK Playground
          </h1>
          <p className="text-pretty text-neutral-600">
            Compare AI models side by side. Requests use your AI Gateway account
            and are billed to the team you choose.
          </p>
          {error && (
            <p role="alert" className="text-sm text-red-700">
              {SIGN_IN_ERRORS.get(error) ?? 'The sign-in failed. Try again.'}
            </p>
          )}
          <SignInButton
            className={`${buttonClassName} flex h-11 w-full items-center justify-center gap-2`}
          >
            <svg aria-hidden="true" width="16" height="14" viewBox="0 0 16 14">
              <path fill="currentColor" d="M8 0 16 14H0Z" />
            </svg>
            Sign in with Vercel
          </SignInButton>
        </div>
      </main>
    );
  }

  if (!session.team) {
    return (
      <Notice title="Team access required">
        <p>
          You are signed in as {session.user.name}, but this app has no access
          to AI Gateway for any of your teams. Choose a team on the Vercel
          consent page to continue.
        </p>
        <SignInButton chooseTeam className={buttonClassName}>
          Choose a team
        </SignInButton>
        <SignOutButton />
      </Notice>
    );
  }

  // Server Components cannot refresh the access token, because that rewrites
  // the session cookie. With an expired token, the page renders the public
  // catalog and the playground loads the eligibility from /api/models.
  const isTokenFresh = session.expiresAt - Date.now() > 60 * 1000;
  const models = await getLanguageModels(
    isTokenFresh ? session.accessToken : undefined,
  );

  const modelIdsFromPath = getModelIdsFromPath(models, modelPath);

  return (
    <div className="flex h-dvh flex-col">
      <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-neutral-200 px-4 py-3">
        <h1 className="font-semibold">AI SDK Playground</h1>
        <div className="text-sm">
          {session.user.name} (<SignOutButton />)
        </div>
      </header>
      <Playground
        models={models}
        initialModelIds={modelIdsFromPath ?? getDefaultModelIds(models)}
        hasModelsInUrl={modelIdsFromPath != null}
        teamName={session.team.name}
        topUpUrl={getTopUpUrl(session.team)}
      />
    </div>
  );
}
