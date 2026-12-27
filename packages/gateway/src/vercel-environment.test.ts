import type * as Oidc from '@vercel/oidc';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  getVercelOidcToken,
  getVercelRequestId,
  getVercelRuntimeOidcToken,
} from './vercel-environment';

const SYMBOL_FOR_REQ_CONTEXT = Symbol.for('@vercel/request-context');

const loadOidc = vi.hoisted(() => vi.fn());
vi.mock('@vercel/oidc', async importOriginal => {
  loadOidc();
  return {
    ...(await importOriginal<typeof Oidc>()),
    getVercelOidcToken: vi
      .fn()
      .mockResolvedValueOnce('first')
      .mockResolvedValueOnce('second'),
  };
});

it('loads OIDC only for token lookups and resolves the token per request', async () => {
  await getVercelRequestId();
  getVercelRuntimeOidcToken();
  expect(loadOidc).not.toHaveBeenCalled();

  await expect(getVercelOidcToken()).resolves.toBe('first');
  await expect(getVercelOidcToken()).resolves.toBe('second');
});

describe('getVercelRequestId', () => {
  const originalSymbolValue = (globalThis as any)[SYMBOL_FOR_REQ_CONTEXT];

  beforeEach(() => {
    (globalThis as any)[SYMBOL_FOR_REQ_CONTEXT] = undefined;
  });

  afterEach(() => {
    if (originalSymbolValue) {
      (globalThis as any)[SYMBOL_FOR_REQ_CONTEXT] = originalSymbolValue;
    } else {
      (globalThis as any)[SYMBOL_FOR_REQ_CONTEXT] = undefined;
    }
  });

  it('should get request ID from request headers when available', async () => {
    (globalThis as any)[SYMBOL_FOR_REQ_CONTEXT] = {
      get: () => ({
        headers: {
          'x-vercel-id': 'req_1234567890abcdef',
        },
      }),
    };

    const requestId = await getVercelRequestId();
    expect(requestId).toBe('req_1234567890abcdef');
  });

  it('should return undefined when request ID header is not available', async () => {
    (globalThis as any)[SYMBOL_FOR_REQ_CONTEXT] = {
      get: () => ({ headers: {} }),
    };

    const requestId = await getVercelRequestId();
    expect(requestId).toBeUndefined();
  });

  it('should return undefined when no headers are available', async () => {
    (globalThis as any)[SYMBOL_FOR_REQ_CONTEXT] = {
      get: () => ({}),
    };

    const requestId = await getVercelRequestId();
    expect(requestId).toBeUndefined();
  });

  it('should handle missing request context gracefully', async () => {
    (globalThis as any)[SYMBOL_FOR_REQ_CONTEXT] = undefined;

    const requestId = await getVercelRequestId();
    expect(requestId).toBeUndefined();
  });

  it('should handle missing get method in request context', async () => {
    (globalThis as any)[SYMBOL_FOR_REQ_CONTEXT] = {};

    const requestId = await getVercelRequestId();
    expect(requestId).toBeUndefined();
  });
});

describe('getVercelRuntimeOidcToken', () => {
  const originalSymbolValue = (globalThis as any)[SYMBOL_FOR_REQ_CONTEXT];
  const originalEnv = process.env;

  beforeEach(() => {
    (globalThis as any)[SYMBOL_FOR_REQ_CONTEXT] = undefined;
    process.env = { ...originalEnv };
    delete process.env.VERCEL;
    delete process.env.VERCEL_OIDC_TOKEN;
  });

  afterEach(() => {
    (globalThis as any)[SYMBOL_FOR_REQ_CONTEXT] = originalSymbolValue;
    process.env = originalEnv;
  });

  it('prefers x-vercel-oidc-token from the Vercel request context', () => {
    process.env.VERCEL = '1';
    process.env.VERCEL_OIDC_TOKEN = 'env-oidc-token';
    (globalThis as any)[SYMBOL_FOR_REQ_CONTEXT] = {
      get: () => ({
        headers: {
          'x-vercel-oidc-token': '  req-oidc-token  ',
        },
      }),
    };

    expect(getVercelRuntimeOidcToken()).toBe('req-oidc-token');
  });

  it('falls back to VERCEL_OIDC_TOKEN when running on Vercel', () => {
    process.env.VERCEL = '1';
    process.env.VERCEL_OIDC_TOKEN = 'env-oidc-token';
    (globalThis as any)[SYMBOL_FOR_REQ_CONTEXT] = {
      get: () => ({ headers: { 'x-vercel-oidc-token': '   ' } }),
    };

    expect(getVercelRuntimeOidcToken()).toBe('env-oidc-token');
  });

  it('ignores VERCEL_OIDC_TOKEN outside Vercel when request context has no token', () => {
    process.env.VERCEL_OIDC_TOKEN = 'local-oidc-token';

    expect(getVercelRuntimeOidcToken()).toBeUndefined();
  });

  it('returns undefined when no runtime OIDC token is present', () => {
    process.env.VERCEL = '1';
    process.env.VERCEL_OIDC_TOKEN = '   ';

    expect(getVercelRuntimeOidcToken()).toBeUndefined();
  });
});
