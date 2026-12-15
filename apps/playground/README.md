# AI SDK Playground

A playground that compares AI models side by side. Users sign in with Vercel
and use their own [AI Gateway](https://vercel.com/docs/ai-gateway) account.

The app holds no AI Gateway credential of its own. Every model request is
authenticated with the Vercel access token of the signed-in user and billed to
the team that the user chooses.

## How the login works

The login is [Sign in with Vercel](https://vercel.com/docs/sign-in-with-vercel),
an OAuth 2.0 authorization code flow with PKCE and OpenID Connect. Two things
turn it into a login with the user's AI Gateway account:

- The Vercel App that users sign in to has the **AI Gateway** team permission
  with the access **Use**. On the consent page, the user chooses the team to
  grant it for.
- AI Gateway accepts the Vercel access token from that sign-in as its
  credential when the request names the team.

The steps:

1. `GET /api/auth/signin` creates a `state`, a `nonce`, and a PKCE code
   verifier. It stores them in a short-lived HTTP-only cookie and redirects to
   `https://vercel.com/oauth/authorize` with the scopes
   `openid email profile offline_access`. AI Gateway access is not a scope in
   this request. It comes from the permissions of the Vercel App.
2. The user signs in to Vercel, chooses a team, and approves. Vercel redirects
   to `/api/auth/callback` with a `code`.
3. The callback checks the `state`. It then sends the `code`, the code
   verifier, and the client secret to
   `https://api.vercel.com/login/oauth/token` and receives three tokens:
   - an access token (`vca_…`), valid for 1 hour
   - a refresh token (`vcr_…`), valid for 30 days and single use
   - an ID token
4. The callback verifies the ID token (signature, issuer, audience, expiry, and
   `nonce`) to learn who signed in.
5. The tokens do not name the team that the user chose. The callback lists the
   user's teams with `GET https://api.vercel.com/v2/teams` and asks AI Gateway
   for the credit balance of each team until one accepts the access token. That
   team is the granted team.
6. The user, the tokens, and the team are stored in an encrypted, HTTP-only
   cookie. The tokens never reach browser JavaScript.
7. Each model request creates an AI Gateway provider for the user:

   ```ts
   const gateway = createGateway({
     apiKey: session.accessToken, // the user's Vercel access token
     teamIdOrSlug: session.team.id, // sent as `x-vercel-ai-gateway-team`
   });
   ```

8. Before a request, the app exchanges the refresh token for new tokens if the
   access token expires within a minute.
9. Signing out revokes the access token, which also revokes the refresh token,
   and deletes the cookie.

## Vercel App

Users sign in to a
[Vercel App](https://vercel.com/docs/sign-in-with-vercel/manage-from-dashboard)
with these settings:

| Setting                     | Value                                                                                                                                                                          |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Authentication              | Enable `client_secret_post` and generate a client secret.                                                                                                                      |
| Authorization Callback URLs | `http://ai-sdk-playground.localhost/api/auth/callback`, without a port, which works for any port. For deployments on Vercel, select the project instead of adding each domain. |
| Permissions, scopes         | `openid`, `email`, `profile`, `offline_access`                                                                                                                                 |
| Permissions, team           | **AI Gateway** with the access **Use**, and **Team** with the access **Read Only**. The app lists the teams of the user to find the granted team.                              |
| Sign-In Access              | **Anyone with a Vercel account**                                                                                                                                               |

Team permissions for Sign in with Vercel are in private beta. See
[Scopes and Permissions](https://vercel.com/docs/sign-in-with-vercel/scopes-and-permissions).

## Local development

Use Node.js 22 or newer from the repository root. The app imports `ai`,
`@ai-sdk/gateway`, and `@ai-sdk/react` from this workspace, so build them
first:

```bash
pnpm install
pnpm exec turbo build --filter='ai-sdk-playground^...'
cp apps/playground/.env.local.example apps/playground/.env.local
```

Set the variables in `apps/playground/.env.local`:

| Variable                     | Value                                                                                   |
| ---------------------------- | --------------------------------------------------------------------------------------- |
| `VERCEL_OAUTH_CLIENT_ID`     | Client ID of the Vercel App.                                                            |
| `VERCEL_OAUTH_CLIENT_SECRET` | Client secret of the Vercel App.                                                        |
| `SESSION_SECRET`             | Random string that encrypts the session cookie, such as from `openssl rand -base64 32`. |

Start the app:

```bash
pnpm --filter ai-sdk-playground dev:site
```

Open `http://ai-sdk-playground.localhost:3000`. The `dev:site` and
`start:site` scripts start the server with this hostname. macOS and browsers
resolve names that end in `.localhost` to your own machine. If your system does
not, add the name to `/etc/hosts`.

Use this exact host instead of `localhost:3000`. The app derives the callback
URL from the hostname that the server was started with, and it must match a
callback URL of the Vercel App. The sign-in cookies also belong to this host.

The port does not matter. For `.localhost` hosts, Vercel ignores the port of
the callback URL, so a second server on `--port 3001` works with the same
callback URL.

Type-check the app with:

```bash
pnpm --filter ai-sdk-playground type-check:site
```

## Vercel project

The Vercel project must use:

- Root Directory: `apps/playground`
- Include source files outside the Root Directory: enabled
- Node.js: a version supported by the repository
- Environment variables: `VERCEL_OAUTH_CLIENT_ID`,
  `VERCEL_OAUTH_CLIENT_SECRET`, and `SESSION_SECRET`

The outside-root setting is required because the app depends on packages of
this workspace. The build command in `vercel.json` builds those packages before
it builds the app.

`vercel.json` also disables deployments for release branches. A release branch
that does not contain this app needs an `apps/playground/vercel.json` with
`"git": { "deploymentEnabled": false }`, as `apps/docs` has on those branches.
Without it, every push to that branch creates a failed deployment, because the
Root Directory is missing.

## Code map

| File                        | Purpose                                                                            |
| --------------------------- | ---------------------------------------------------------------------------------- |
| `lib/vercel-oauth.ts`       | Authorization URL, token exchange, refresh, revocation, and ID token verification. |
| `lib/session.ts`            | Encrypted session cookie and access token refresh.                                 |
| `lib/gateway.ts`            | AI Gateway provider for the signed-in user, and lookup of the granted team.        |
| `lib/models.ts`             | Model catalog with the eligibility of each model for the user's team.              |
| `app/api/auth/`             | Sign-in redirect, callback, and sign-out.                                          |
| `app/api/chat/route.ts`     | Streams a model response through the user's AI Gateway account.                    |
| `app/api/credits/route.ts`  | Credit balance of the granted team.                                                |
| `app/api/models/route.ts`   | Model catalog with eligibility, for when the page rendered with an expired token.  |
| `lib/markdown.ts`           | Renders model replies from markdown to HTML that cannot run code or load content.  |
| `components/model-info.tsx` | Model card with description, context, pricing, and a link to the model page.       |
| `components/playground.tsx` | Two model columns that receive the same prompt.                                    |

## Open points

- The app revokes tokens with `client_secret_post`. The
  [Vercel example](https://vercel.com/docs/sign-in-with-vercel/authorization-server-api#revoke-token-endpoint)
  uses `client_secret_basic`. A failed revocation is logged and does not block
  the sign-out.
