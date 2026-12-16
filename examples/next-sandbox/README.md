# Next.js Sandbox Preview Example

Local Next.js app for exercising the AI SDK Sandbox V4 APIs (`experimental_createSandbox`, `experimental_getSandbox`, `experimental_listSandboxes`, `experimental_stopSandbox`, `experimental_resumeSandbox`, `experimental_deleteSandbox`, `workspace.run`, `workspace.readTextFile`, `workspace.writeFiles`, `setNetworkPolicy`, and `getPortEndpoint`) across `@ai-sdk/sandbox-just-bash` and `@ai-sdk/sandbox-vercel`.

Sandbox metadata and command history are stored locally in `.sandboxes/store.json`.

## Running Locally

From the monorepo root:

```bash
pnpm --filter @example/next-sandbox dev
```

Open [http://localhost:3000](http://localhost:3000).

- **`just-bash`** works immediately with no credentials (sandboxes live in server memory).
- **`vercel`** uses `VERCEL_OIDC_TOKEN` (e.g. `vercel env pull .env.local`) or `VERCEL_TOKEN` + `VERCEL_TEAM_ID` + `VERCEL_PROJECT_ID` in `.env.local`.
