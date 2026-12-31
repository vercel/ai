import { loadOptionalSetting } from '@ai-sdk/provider-utils';
import type { getContext } from '@vercel/oidc';
import { VERCEL_OIDC_TOKEN_HEADER } from './gateway-headers';

const SYMBOL_FOR_REQ_CONTEXT = Symbol.for('@vercel/request-context');

function getVercelRequestContextHeaders():
  | Record<string, string | undefined>
  | undefined {
  // Read the same request context as getContext() without loading OIDC for API keys.
  const globals: typeof globalThis & {
    [SYMBOL_FOR_REQ_CONTEXT]?: { get?: typeof getContext };
  } = globalThis;
  return globals[SYMBOL_FOR_REQ_CONTEXT]?.get?.()?.headers;
}

export async function getVercelOidcToken(): Promise<string> {
  // Only OIDC authentication needs the CLI refresh dependencies.
  const oidc = await import('@vercel/oidc');
  return oidc.getVercelOidcToken();
}

export async function getVercelRequestId(): Promise<string | undefined> {
  return getVercelRequestContextHeaders()?.['x-vercel-id'];
}

export function getVercelRuntimeOidcToken(): string | undefined {
  const requestToken =
    getVercelRequestContextHeaders()?.[VERCEL_OIDC_TOKEN_HEADER]?.trim();
  if (requestToken) {
    return requestToken;
  }

  if (
    loadOptionalSetting({
      settingValue: undefined,
      environmentVariableName: 'VERCEL',
    })
  ) {
    return (
      loadOptionalSetting({
        settingValue: undefined,
        environmentVariableName: 'VERCEL_OIDC_TOKEN',
      })?.trim() || undefined
    );
  }

  return undefined;
}
