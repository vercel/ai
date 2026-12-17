import type { getContext } from '@vercel/oidc';

const SYMBOL_FOR_REQ_CONTEXT = Symbol.for('@vercel/request-context');

export async function getVercelOidcToken(): Promise<string> {
  // Only OIDC authentication needs the CLI refresh dependencies.
  const oidc = await import('@vercel/oidc');
  return oidc.getVercelOidcToken();
}

export async function getVercelRequestId(): Promise<string | undefined> {
  // Read the same request context as getContext() without loading OIDC for API keys.
  const globals: typeof globalThis & {
    [SYMBOL_FOR_REQ_CONTEXT]?: { get?: typeof getContext };
  } = globalThis;
  return globals[SYMBOL_FOR_REQ_CONTEXT]?.get?.()?.headers?.['x-vercel-id'];
}
