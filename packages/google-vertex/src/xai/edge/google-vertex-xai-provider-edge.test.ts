import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  createGoogleVertexXai,
  googleVertexXai,
} from './google-vertex-xai-provider-edge';
import { generateAuthToken } from '../../edge/google-vertex-auth-edge';

vi.mock('../../edge/google-vertex-auth-edge', () => ({
  generateAuthToken: vi.fn(),
}));

vi.mock('../google-vertex-xai-provider', () => ({
  createGoogleVertexXai: vi.fn(options => {
    const provider: any = vi.fn();
    provider.fetch = options.fetch;
    provider.headers = options.headers;
    return provider;
  }),
}));

vi.mock('@ai-sdk/provider-utils', () => ({
  resolve: vi.fn().mockImplementation(async value => {
    if (typeof value === 'function') return value();
    return value;
  }),
}));

describe('google-vertex-xai-provider-edge', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('should create provider with auth wrapper', async () => {
    const provider = createGoogleVertexXai({
      project: 'test-project',
    });

    expect(provider).toBeDefined();
    const { createGoogleVertexXai: baseCreateGoogleVertexXai } = vi.mocked(
      await import('../google-vertex-xai-provider'),
    );
    expect(baseCreateGoogleVertexXai).toHaveBeenCalledTimes(1);
    expect(baseCreateGoogleVertexXai.mock.calls[0][0]).toMatchInlineSnapshot(`
      {
        "fetch": [Function],
        "headers": undefined,
        "project": "test-project",
      }
    `);
  });

  it('should generate auth token and add to request headers', async () => {
    vi.mocked(generateAuthToken).mockResolvedValue('mock-auth-token');
    const mockFetch = vi.fn().mockResolvedValue(new Response('{}'));
    global.fetch = mockFetch;

    const provider = createGoogleVertexXai({
      project: 'test-project',
    });

    const customFetch = (provider as any).fetch;
    expect(customFetch).toBeDefined();

    await customFetch('https://example.com/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    });

    expect(vi.mocked(generateAuthToken).mock.calls).toMatchInlineSnapshot(`
      [
        [
          undefined,
        ],
      ]
    `);

    expect(mockFetch.mock.calls).toMatchInlineSnapshot(`
      [
        [
          "https://example.com/test",
          {
            "headers": {
              "Authorization": "Bearer mock-auth-token",
              "Content-Type": "application/json",
            },
            "method": "POST",
          },
        ],
      ]
    `);
  });

  it('should pass googleCredentials to generateAuthToken', async () => {
    vi.mocked(generateAuthToken).mockResolvedValue('mock-auth-token');
    const mockFetch = vi.fn().mockResolvedValue(new Response('{}'));
    global.fetch = mockFetch;

    const googleCredentials = {
      clientEmail: 'test@example.com',
      privateKey: 'test-key',
    };
    const provider = createGoogleVertexXai({
      project: 'test-project',
      googleCredentials,
    });

    const customFetch = (provider as any).fetch;
    await customFetch('https://example.com/test', {});

    expect(vi.mocked(generateAuthToken).mock.calls).toMatchInlineSnapshot(`
      [
        [
          {
            "clientEmail": "test@example.com",
            "privateKey": "test-key",
          },
        ],
      ]
    `);
  });

  it('should merge custom headers with auth header', async () => {
    vi.mocked(generateAuthToken).mockResolvedValue('mock-auth-token');
    const mockFetch = vi.fn().mockResolvedValue(new Response('{}'));
    global.fetch = mockFetch;

    const customHeaders = { 'X-Custom': 'header-value' };
    const provider = createGoogleVertexXai({
      project: 'test-project',
      headers: customHeaders,
    });

    const customFetch = (provider as any).fetch;
    await customFetch('https://example.com/test', {
      headers: { 'Content-Type': 'application/json' },
    });

    expect(mockFetch.mock.calls).toMatchInlineSnapshot(`
      [
        [
          "https://example.com/test",
          {
            "headers": {
              "Authorization": "Bearer mock-auth-token",
              "Content-Type": "application/json",
              "X-Custom": "header-value",
            },
          },
        ],
      ]
    `);
  });

  it('should use custom fetch when provided', async () => {
    vi.mocked(generateAuthToken).mockResolvedValue('mock-auth-token');
    const customFetch = vi.fn().mockResolvedValue(new Response('{}'));

    const provider = createGoogleVertexXai({
      project: 'test-project',
      fetch: customFetch,
    });

    const authFetch = (provider as any).fetch;
    await authFetch('https://example.com/test', {});

    expect(customFetch.mock.calls).toMatchInlineSnapshot(`
      [
        [
          "https://example.com/test",
          {
            "headers": {
              "Authorization": "Bearer mock-auth-token",
            },
          },
        ],
      ]
    `);
  });

  it('should export default googleVertexXai instance', () => {
    expect(googleVertexXai).toBeDefined();
    expect(typeof googleVertexXai).toBe('function');
  });

  it('should use custom generateAuthToken and skip the default', async () => {
    const customGenerate = vi
      .fn()
      .mockResolvedValueOnce('token-1')
      .mockResolvedValueOnce('token-2');
    const mockFetch = vi.fn().mockResolvedValue(new Response('{}'));

    const provider = createGoogleVertexXai({
      project: 'test-project',
      googleCredentials: {
        clientEmail: 'test@example.com',
        privateKey: 'test-key',
      },
      generateAuthToken: customGenerate,
      headers: { 'X-Custom': 'header-value' },
      fetch: mockFetch,
    });

    const authFetch = (provider as any).fetch;
    await authFetch('https://example.com/test', {});
    await authFetch('https://example.com/test', {});

    // called once per request, without caching the result:
    expect(customGenerate).toHaveBeenCalledTimes(2);
    expect(mockFetch.mock.calls.map(([, init]) => init.headers)).toEqual([
      { 'X-Custom': 'header-value', Authorization: 'Bearer token-1' },
      { 'X-Custom': 'header-value', Authorization: 'Bearer token-2' },
    ]);
    expect(generateAuthToken).not.toHaveBeenCalled();
  });

  it('should propagate errors from custom generateAuthToken', async () => {
    const mockFetch = vi.fn();

    const provider = createGoogleVertexXai({
      project: 'test-project',
      generateAuthToken: vi
        .fn()
        .mockRejectedValue(new Error('token mint failed')),
      fetch: mockFetch,
    });

    await expect(
      (provider as any).fetch('https://example.com/test', {}),
    ).rejects.toThrow('token mint failed');
    expect(mockFetch).not.toHaveBeenCalled();
  });
});
