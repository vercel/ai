'use client';

import type { ReactNode } from 'react';

/**
 * Starts the sign-in. This is a form instead of a link because
 * /api/auth/signin redirects to vercel.com, which needs a full page
 * navigation. The sign-in returns to the current path, which has the
 * selected models.
 */
export function SignInButton({
  chooseTeam = false,
  className,
  children,
}: {
  /** Shows the Vercel consent page again, so the user can choose a team. */
  chooseTeam?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    // Inline, so that the button can sit in a line of text.
    <form
      action="/api/auth/signin"
      className="inline"
      onSubmit={event => {
        // The playground changes the path without a navigation, so the path
        // is read when the user clicks.
        event.currentTarget.returnTo.value = window.location.pathname;
      }}
    >
      {chooseTeam && <input type="hidden" name="consent" value="1" />}
      <input type="hidden" name="returnTo" defaultValue="/" />
      <button type="submit" className={className}>
        {children}
      </button>
    </form>
  );
}
