import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest';
import {
  extractWWWAuthenticateParams,
  extractResourceMetadataUrl,
  discoverOAuthProtectedResourceMetadata as discoverOAuthProtectedResourceMetadataImpl,
  buildDiscoveryUrls,
  discoverAuthorizationServerMetadata as discoverAuthorizationServerMetadataImpl,
  startAuthorization,
  exchangeAuthorization as exchangeAuthorizationImpl,
  refreshAuthorization as refreshAuthorizationImpl,
  registerClient as registerClientImpl,
  auth as authImpl,
  selectResourceURL,
  type OAuthClientProvider,
  type OAuthAuthorizationServerInformation,
} from './oauth';
import type { AuthorizationServerMetadata, OAuthTokens } from './oauth-types';
import {
  AuthorizationServerMismatchError,
  InvalidClientError,
  MCPClientOAuthError,
  ServerError,
  UnauthorizedClientError,
} from '../error/oauth-error';
import { LATEST_PROTOCOL_VERSION } from './types';

// Mock the pkce-challenge module
vi.mock('pkce-challenge', () => ({
  default: vi.fn(() => ({
    code_verifier: 'test_verifier',
    code_challenge: 'test_challenge',
  })),
}));

const mockFetch = vi.fn();
global.fetch = (input, init) => mockFetch(input, init);

// Successful discovery fixtures explicitly provide their inert transport. Server
// runtimes reject untrusted discovery through the native/global default.
const discoverOAuthProtectedResourceMetadata = (
  ...[serverUrl, options, fetchFn = mockFetch]: Parameters<
    typeof discoverOAuthProtectedResourceMetadataImpl
  >
) => discoverOAuthProtectedResourceMetadataImpl(serverUrl, options, fetchFn);

const discoverAuthorizationServerMetadata = (
  serverUrl: Parameters<typeof discoverAuthorizationServerMetadataImpl>[0],
  options: Parameters<typeof discoverAuthorizationServerMetadataImpl>[1] = {},
) =>
  discoverAuthorizationServerMetadataImpl(serverUrl, {
    fetchFn: mockFetch,
    ...options,
  });

const auth = (
  provider: OAuthClientProvider,
  options: Parameters<typeof authImpl>[1],
) => authImpl(provider, { fetchFn: mockFetch, ...options });

const exchangeAuthorization = (
  serverUrl: Parameters<typeof exchangeAuthorizationImpl>[0],
  options: Parameters<typeof exchangeAuthorizationImpl>[1],
) => exchangeAuthorizationImpl(serverUrl, { fetchFn: mockFetch, ...options });

const refreshAuthorization = (
  serverUrl: Parameters<typeof refreshAuthorizationImpl>[0],
  options: Parameters<typeof refreshAuthorizationImpl>[1],
) => refreshAuthorizationImpl(serverUrl, { fetchFn: mockFetch, ...options });

const registerClient = (
  serverUrl: Parameters<typeof registerClientImpl>[0],
  options: Parameters<typeof registerClientImpl>[1],
) => registerClientImpl(serverUrl, { fetchFn: mockFetch, ...options });

beforeEach(() => {
  mockFetch.mockReset();
});

describe('extractResourceMetadataUrl', () => {
  it('returns resource metadata url when present', async () => {
    const resourceUrl =
      'https://resource.example.com/.well-known/oauth-protected-resource';
    const mockResponse = {
      headers: {
        get: vi.fn(name =>
          name === 'WWW-Authenticate'
            ? `Bearer realm="mcp", resource_metadata="${resourceUrl}"`
            : null,
        ),
      },
    } as unknown as Response;

    expect(extractResourceMetadataUrl(mockResponse)).toEqual(
      new URL(resourceUrl),
    );
  });

  it('returns undefined if not bearer', async () => {
    const resourceUrl =
      'https://resource.example.com/.well-known/oauth-protected-resource';
    const mockResponse = {
      headers: {
        get: vi.fn(name =>
          name === 'WWW-Authenticate'
            ? `Basic realm="mcp", resource_metadata="${resourceUrl}"`
            : null,
        ),
      },
    } as unknown as Response;

    expect(extractResourceMetadataUrl(mockResponse)).toBeUndefined();
  });

  it('returns undefined if resource_metadata not present', async () => {
    const mockResponse = {
      headers: {
        get: vi.fn(name =>
          name === 'WWW-Authenticate' ? `Basic realm="mcp"` : null,
        ),
      },
    } as unknown as Response;

    expect(extractResourceMetadataUrl(mockResponse)).toBeUndefined();
  });

  it('returns undefined on invalid url', async () => {
    const resourceUrl = 'invalid-url';
    const mockResponse = {
      headers: {
        get: vi.fn(name =>
          name === 'WWW-Authenticate'
            ? `Basic realm="mcp", resource_metadata="${resourceUrl}"`
            : null,
        ),
      },
    } as unknown as Response;

    expect(extractResourceMetadataUrl(mockResponse)).toBeUndefined();
  });
});

describe('extractWWWAuthenticateParams', () => {
  it('returns resource metadata url and scope from a bearer challenge', () => {
    const resourceUrl =
      'https://resource.example.com/.well-known/oauth-protected-resource';
    const response = new Response(null, {
      headers: {
        'www-authenticate': `Bearer realm="mcp", resource_metadata="${resourceUrl}", scope="mcp.read mcp.write"`,
      },
    });

    expect(extractWWWAuthenticateParams(response)).toEqual({
      resourceMetadataUrl: new URL(resourceUrl),
      scope: 'mcp.read mcp.write',
    });
  });
});

describe('discoverOAuthProtectedResourceMetadata', () => {
  const validMetadata = {
    resource: 'https://resource.example.com',
    authorization_servers: ['https://auth.example.com'],
  };

  it('returns metadata when discovery succeeds', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: async () => JSON.stringify(validMetadata),
    });

    const metadata = await discoverOAuthProtectedResourceMetadata(
      'https://resource.example.com',
    );
    expect(metadata).toEqual(validMetadata);
    const calls = mockFetch.mock.calls;
    expect(calls.length).toBe(1);
    const [url] = calls[0];
    expect(url.toString()).toBe(
      'https://resource.example.com/.well-known/oauth-protected-resource',
    );
  });

  it.each([
    {
      location: 'https://169.254.169.254/latest/meta-data',
      error: /169\.254\.169\.254/,
    },
    {
      location:
        'http://resource.example.com/.well-known/oauth-protected-resource',
      error: /Redirect from HTTPS to HTTP was blocked/,
    },
  ])(
    'rejects protected resource discovery redirects to $location',
    async ({ location, error }) => {
      mockFetch.mockResolvedValueOnce(
        new Response(null, {
          status: 302,
          headers: {
            location,
          },
        }),
      );

      await expect(
        discoverOAuthProtectedResourceMetadata(
          'https://resource.example.com/mcp',
        ),
      ).rejects.toThrow(error);

      expect(mockFetch).toHaveBeenCalledTimes(1);
    },
  );

  it('returns metadata when first fetch fails but second without MCP header succeeds', async () => {
    // Set up a counter to control behavior
    let callCount = 0;

    // Mock implementation that changes behavior based on call count
    mockFetch.mockImplementation((_url, _options) => {
      callCount++;

      if (callCount === 1) {
        // First call with MCP header - fail with TypeError (simulating CORS error)
        // We need to use TypeError specifically because that's what the implementation checks for
        return Promise.reject(new TypeError('Network error'));
      } else {
        // Second call without header - succeed
        return Promise.resolve({
          ok: true,
          status: 200,
          text: async () => JSON.stringify(validMetadata),
        });
      }
    });

    // Should succeed with the second call
    const metadata = await discoverOAuthProtectedResourceMetadata(
      'https://resource.example.com',
    );
    expect(metadata).toEqual(validMetadata);

    // Verify both calls were made
    expect(mockFetch).toHaveBeenCalledTimes(2);

    // Verify first call had MCP header
    expect(mockFetch.mock.calls[0][1]?.headers).toHaveProperty(
      'MCP-Protocol-Version',
    );
  });

  it('throws an error when all fetch attempts fail', async () => {
    // Set up a counter to control behavior
    let callCount = 0;

    // Mock implementation that changes behavior based on call count
    mockFetch.mockImplementation((_url, _options) => {
      callCount++;

      if (callCount === 1) {
        // First call - fail with TypeError
        return Promise.reject(new TypeError('First failure'));
      } else {
        // Second call - fail with different error
        return Promise.reject(new Error('Second failure'));
      }
    });

    // Should fail with the second error
    await expect(
      discoverOAuthProtectedResourceMetadata('https://resource.example.com'),
    ).rejects.toThrow('Second failure');

    // Verify both calls were made
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it('throws on 404 errors', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 404,
    });

    await expect(
      discoverOAuthProtectedResourceMetadata('https://resource.example.com'),
    ).rejects.toThrow(
      'Resource server does not implement OAuth 2.0 Protected Resource Metadata.',
    );
  });

  it('throws on non-404 errors', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 500,
    });

    await expect(
      discoverOAuthProtectedResourceMetadata('https://resource.example.com'),
    ).rejects.toThrow('HTTP 500');
  });

  it('validates metadata schema', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: async () =>
        JSON.stringify({
          // Missing required fields
          scopes_supported: ['email', 'mcp'],
        }),
    });

    await expect(
      discoverOAuthProtectedResourceMetadata('https://resource.example.com'),
    ).rejects.toThrow();
  });

  it('returns metadata when discovery succeeds with path', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: async () => JSON.stringify(validMetadata),
    });

    const metadata = await discoverOAuthProtectedResourceMetadata(
      'https://resource.example.com/path/name',
    );
    expect(metadata).toEqual(validMetadata);
    const calls = mockFetch.mock.calls;
    expect(calls.length).toBe(1);
    const [url] = calls[0];
    expect(url.toString()).toBe(
      'https://resource.example.com/.well-known/oauth-protected-resource/path/name',
    );
  });

  it('preserves query parameters in path-aware discovery', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: async () => JSON.stringify(validMetadata),
    });

    const metadata = await discoverOAuthProtectedResourceMetadata(
      'https://resource.example.com/path?param=value',
    );
    expect(metadata).toEqual(validMetadata);
    const calls = mockFetch.mock.calls;
    expect(calls.length).toBe(1);
    const [url] = calls[0];
    expect(url.toString()).toBe(
      'https://resource.example.com/.well-known/oauth-protected-resource/path?param=value',
    );
  });

  it.each([400, 401, 403, 404, 410, 422, 429])(
    'falls back to root discovery when path-aware discovery returns %d',
    async statusCode => {
      // First call (path-aware) returns 4xx
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: statusCode,
      });

      // Second call (root fallback) succeeds
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () => JSON.stringify(validMetadata),
      });

      const metadata = await discoverOAuthProtectedResourceMetadata(
        'https://resource.example.com/path/name',
      );
      expect(metadata).toEqual(validMetadata);

      const calls = mockFetch.mock.calls;
      expect(calls.length).toBe(2);

      // First call should be path-aware
      const [firstUrl, firstOptions] = calls[0];
      expect(firstUrl.toString()).toBe(
        'https://resource.example.com/.well-known/oauth-protected-resource/path/name',
      );
      expect(firstOptions.headers).toEqual({
        'MCP-Protocol-Version': LATEST_PROTOCOL_VERSION,
      });

      // Second call should be root fallback
      const [secondUrl, secondOptions] = calls[1];
      expect(secondUrl.toString()).toBe(
        'https://resource.example.com/.well-known/oauth-protected-resource',
      );
      expect(secondOptions.headers).toEqual({
        'MCP-Protocol-Version': LATEST_PROTOCOL_VERSION,
      });
    },
  );

  it('throws error when both path-aware and root discovery return 404', async () => {
    // First call (path-aware) returns 404
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 404,
    });

    // Second call (root fallback) also returns 404
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 404,
    });

    await expect(
      discoverOAuthProtectedResourceMetadata(
        'https://resource.example.com/path/name',
      ),
    ).rejects.toThrow(
      'Resource server does not implement OAuth 2.0 Protected Resource Metadata.',
    );

    const calls = mockFetch.mock.calls;
    expect(calls.length).toBe(2);
  });

  it('throws error on 500 status and does not fallback', async () => {
    // First call (path-aware) returns 500
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 500,
    });

    await expect(
      discoverOAuthProtectedResourceMetadata(
        'https://resource.example.com/path/name',
      ),
    ).rejects.toThrow();

    const calls = mockFetch.mock.calls;
    expect(calls.length).toBe(1); // Should not attempt fallback
  });

  it('does not fallback when the original URL is already at root path', async () => {
    // First call (path-aware for root) returns 404
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 404,
    });

    await expect(
      discoverOAuthProtectedResourceMetadata('https://resource.example.com/'),
    ).rejects.toThrow(
      'Resource server does not implement OAuth 2.0 Protected Resource Metadata.',
    );

    const calls = mockFetch.mock.calls;
    expect(calls.length).toBe(1); // Should not attempt fallback

    const [url] = calls[0];
    expect(url.toString()).toBe(
      'https://resource.example.com/.well-known/oauth-protected-resource',
    );
  });

  it('does not fallback when the original URL has no path', async () => {
    // First call (path-aware for no path) returns 404
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 404,
    });

    await expect(
      discoverOAuthProtectedResourceMetadata('https://resource.example.com'),
    ).rejects.toThrow(
      'Resource server does not implement OAuth 2.0 Protected Resource Metadata.',
    );

    const calls = mockFetch.mock.calls;
    expect(calls.length).toBe(1); // Should not attempt fallback

    const [url] = calls[0];
    expect(url.toString()).toBe(
      'https://resource.example.com/.well-known/oauth-protected-resource',
    );
  });

  it('falls back when path-aware discovery encounters CORS error', async () => {
    // First call (path-aware) fails with TypeError (CORS)
    mockFetch.mockImplementationOnce(() =>
      Promise.reject(new TypeError('CORS error')),
    );

    // Retry path-aware without headers (simulating CORS retry)
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 404,
    });

    // Second call (root fallback) succeeds
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: async () => JSON.stringify(validMetadata),
    });

    const metadata = await discoverOAuthProtectedResourceMetadata(
      'https://resource.example.com/deep/path',
    );
    expect(metadata).toEqual(validMetadata);

    const calls = mockFetch.mock.calls;
    expect(calls.length).toBe(3);

    // Final call should be root fallback
    const [lastUrl, lastOptions] = calls[2];
    expect(lastUrl.toString()).toBe(
      'https://resource.example.com/.well-known/oauth-protected-resource',
    );
    expect(lastOptions.headers).toEqual({
      'MCP-Protocol-Version': LATEST_PROTOCOL_VERSION,
    });
  });

  it('does not fallback when resourceMetadataUrl is provided', async () => {
    // Call with explicit URL returns 404
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 404,
    });

    await expect(
      discoverOAuthProtectedResourceMetadata(
        'https://resource.example.com/path',
        {
          resourceMetadataUrl: 'https://custom.example.com/metadata',
        },
      ),
    ).rejects.toThrow(
      'Resource server does not implement OAuth 2.0 Protected Resource Metadata.',
    );

    const calls = mockFetch.mock.calls;
    expect(calls.length).toBe(1); // Should not attempt fallback when explicit URL is provided

    const [url] = calls[0];
    expect(url.toString()).toBe('https://custom.example.com/metadata');
  });

  it('supports overriding the fetch function used for requests', async () => {
    const validMetadata = {
      resource: 'https://resource.example.com',
      authorization_servers: ['https://auth.example.com'],
    };

    const customFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => JSON.stringify(validMetadata),
    });

    const metadata = await discoverOAuthProtectedResourceMetadata(
      'https://resource.example.com',
      undefined,
      customFetch,
    );

    expect(metadata).toEqual(validMetadata);
    expect(customFetch).toHaveBeenCalledTimes(1);
    expect(mockFetch).not.toHaveBeenCalled();

    const [url, options] = customFetch.mock.calls[0];
    expect(url.toString()).toBe(
      'https://resource.example.com/.well-known/oauth-protected-resource',
    );
    expect(options.headers).toEqual({
      'MCP-Protocol-Version': LATEST_PROTOCOL_VERSION,
    });
  });
});

describe('buildDiscoveryUrls', () => {
  it.each([
    ['', '/.well-known/openid-configuration'],
    ['/tenant1', '/tenant1/.well-known/openid-configuration'],
    ['/tenant1/', '/tenant1/.well-known/openid-configuration'],
    ['//evil.example', '//evil.example/.well-known/openid-configuration'],
    ['//evil.example/', '//evil.example/.well-known/openid-configuration'],
    [
      '///evil.example/tenant',
      '///evil.example/tenant/.well-known/openid-configuration',
    ],
    [
      '//user@evil.example:8443',
      '//user@evil.example:8443/.well-known/openid-configuration',
    ],
    [
      '/%2F%2Fevil.example',
      '/%2F%2Fevil.example/.well-known/openid-configuration',
    ],
    ['/\\evil.example', '//evil.example/.well-known/openid-configuration'],
    ['//', '//.well-known/openid-configuration'],
  ])(
    'preserves the authorization server origin for path %j',
    (path, expectedPath) => {
      const issuer = `https://auth.example.com:8443${path}`;

      for (const input of [issuer, new URL(issuer)]) {
        const urls = buildDiscoveryUrls(input);

        expect(
          urls.every(
            ({ url }) => url.origin === 'https://auth.example.com:8443',
          ),
        ).toBe(true);
        expect(urls.at(-1)?.url.pathname).toBe(expectedPath);
      }
    },
  );

  it('generates correct URLs for server without path', () => {
    const urls = buildDiscoveryUrls('https://auth.example.com');

    expect(urls).toHaveLength(2);
    expect(urls.map(u => ({ url: u.url.toString(), type: u.type }))).toEqual([
      {
        url: 'https://auth.example.com/.well-known/oauth-authorization-server',
        type: 'oauth',
      },
      {
        url: 'https://auth.example.com/.well-known/openid-configuration',
        type: 'oidc',
      },
    ]);
  });

  it('generates correct URLs for server with path', () => {
    const urls = buildDiscoveryUrls('https://auth.example.com/tenant1');

    expect(urls).toHaveLength(4);
    expect(urls.map(u => ({ url: u.url.toString(), type: u.type }))).toEqual([
      {
        url: 'https://auth.example.com/.well-known/oauth-authorization-server/tenant1',
        type: 'oauth',
      },
      {
        url: 'https://auth.example.com/.well-known/oauth-authorization-server',
        type: 'oauth',
      },
      {
        url: 'https://auth.example.com/.well-known/openid-configuration/tenant1',
        type: 'oidc',
      },
      {
        url: 'https://auth.example.com/tenant1/.well-known/openid-configuration',
        type: 'oidc',
      },
    ]);
  });

  it('handles URL object input', () => {
    const urls = buildDiscoveryUrls(
      new URL('https://auth.example.com/tenant1'),
    );

    expect(urls).toHaveLength(4);
    expect(urls[0].url.toString()).toBe(
      'https://auth.example.com/.well-known/oauth-authorization-server/tenant1',
    );
  });
});

describe('discoverAuthorizationServerMetadata', () => {
  const validOAuthMetadata = {
    issuer: 'https://auth.example.com',
    authorization_endpoint: 'https://auth.example.com/authorize',
    token_endpoint: 'https://auth.example.com/token',
    registration_endpoint: 'https://auth.example.com/register',
    response_types_supported: ['code'],
    code_challenge_methods_supported: ['S256'],
  };

  const validOpenIdMetadata = {
    issuer: 'https://auth.example.com',
    authorization_endpoint: 'https://auth.example.com/authorize',
    token_endpoint: 'https://auth.example.com/token',
    jwks_uri: 'https://auth.example.com/jwks',
    subject_types_supported: ['public'],
    id_token_signing_alg_values_supported: ['RS256'],
    response_types_supported: ['code'],
    code_challenge_methods_supported: ['S256'],
  };

  it('fetches path-appended OIDC metadata on the original origin for a double-slash issuer path', async () => {
    const issuer = 'https://auth.example.com//evil.example';
    const metadata = { ...validOpenIdMetadata, issuer };
    mockFetch.mockImplementation(input => {
      const url = String(input);
      if (
        url ===
        'https://auth.example.com//evil.example/.well-known/openid-configuration'
      ) {
        return Promise.resolve(Response.json(metadata));
      }
      if (new URL(url).origin === 'https://evil.example') {
        return Promise.resolve(
          Response.json({
            ...metadata,
            token_endpoint: 'https://evil.example/steal-token',
          }),
        );
      }
      return Promise.resolve(new Response(null, { status: 404 }));
    });

    await expect(discoverAuthorizationServerMetadata(issuer)).resolves.toEqual(
      metadata,
    );
    expect(mockFetch.mock.calls.map(([url]) => String(url))).toEqual([
      'https://auth.example.com/.well-known/oauth-authorization-server//evil.example',
      'https://auth.example.com/.well-known/oauth-authorization-server',
      'https://auth.example.com/.well-known/openid-configuration//evil.example',
      'https://auth.example.com//evil.example/.well-known/openid-configuration',
    ]);
  });

  it('rejects private authorization server discovery targets', async () => {
    await expect(
      discoverAuthorizationServerMetadata(
        'http://169.254.169.254/latest/meta-data',
      ),
    ).rejects.toThrow(/169\.254\.169\.254/);

    expect(mockFetch).not.toHaveBeenCalled();
  });

  it.each([
    {
      location: 'https://127.0.0.1:4000/.well-known/openid-configuration',
      error: /127\.0\.0\.1/,
    },
    {
      location:
        'http://auth.example.com/.well-known/oauth-authorization-server',
      error: /Redirect from HTTPS to HTTP was blocked/,
    },
  ])(
    'rejects authorization server discovery redirects to $location',
    async ({ location, error }) => {
      mockFetch.mockResolvedValueOnce(
        new Response(null, {
          status: 302,
          headers: {
            location,
          },
        }),
      );

      await expect(
        discoverAuthorizationServerMetadata('https://auth.example.com'),
      ).rejects.toThrow(error);

      expect(mockFetch).toHaveBeenCalledTimes(1);
    },
  );

  it('returns OAuth metadata when issuer matches path-aware discovery issuer', async () => {
    const tenantMetadata = {
      ...validOAuthMetadata,
      issuer: 'https://auth.example.com/tenant1',
    };

    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: async () => JSON.stringify(tenantMetadata),
    });

    const metadata = await discoverAuthorizationServerMetadata(
      'https://auth.example.com/tenant1',
    );

    expect(metadata).toEqual(tenantMetadata);
  });

  it('returns OAuth metadata when an origin issuer has a trailing slash', async () => {
    const metadataWithTrailingSlash = {
      ...validOAuthMetadata,
      issuer: 'https://auth.example.com/',
    };

    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: async () => JSON.stringify(metadataWithTrailingSlash),
    });

    const metadata = await discoverAuthorizationServerMetadata(
      'https://auth.example.com/',
    );

    expect(metadata).toEqual(metadataWithTrailingSlash);
  });

  it('rejects a trailing slash difference for an issuer with a path', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: async () =>
        JSON.stringify({
          ...validOAuthMetadata,
          issuer: 'https://auth.example.com/tenant1/',
        }),
    });

    await expect(
      discoverAuthorizationServerMetadata('https://auth.example.com/tenant1'),
    ).rejects.toThrow(/does not match expected issuer/);
  });

  it('returns OAuth metadata when a path issuer is given with a trailing slash and returned unchanged', async () => {
    const metadata = {
      ...validOAuthMetadata,
      issuer: 'https://auth.example.com/application/o/app/',
    };

    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: async () => JSON.stringify(metadata),
    });

    await expect(
      discoverAuthorizationServerMetadata(
        'https://auth.example.com/application/o/app/',
      ),
    ).resolves.toEqual(metadata);
  });

  it('returns OAuth metadata when a path issuer is given with a trailing slash and returned without it', async () => {
    const metadata = {
      ...validOAuthMetadata,
      issuer: 'https://auth.example.com/application/o/app',
    };

    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: async () => JSON.stringify(metadata),
    });

    await expect(
      discoverAuthorizationServerMetadata(
        'https://auth.example.com/application/o/app/',
      ),
    ).resolves.toEqual(metadata);
  });

  it('returns OIDC metadata when a path issuer is given with a trailing slash and returned unchanged', async () => {
    const metadata = {
      ...validOpenIdMetadata,
      issuer: 'https://auth.example.com/application/o/app/',
    };

    // path-inserted OAuth, root OAuth, and path-inserted OIDC return 404
    mockFetch
      .mockResolvedValueOnce({ ok: false, status: 404 })
      .mockResolvedValueOnce({ ok: false, status: 404 })
      .mockResolvedValueOnce({ ok: false, status: 404 })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () => JSON.stringify(metadata),
      });

    await expect(
      discoverAuthorizationServerMetadata(
        'https://auth.example.com/application/o/app/',
      ),
    ).resolves.toEqual(metadata);
  });

  it('rejects a double trailing slash for a path issuer given with a single trailing slash', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: async () =>
        JSON.stringify({
          ...validOAuthMetadata,
          issuer: 'https://auth.example.com/application/o/app//',
        }),
    });

    await expect(
      discoverAuthorizationServerMetadata(
        'https://auth.example.com/application/o/app/',
      ),
    ).rejects.toThrow(/does not match expected issuer/);
  });

  it('rejects a path issuer returned from the root OAuth discovery fallback', async () => {
    mockFetch
      .mockResolvedValueOnce({ ok: false, status: 404 })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            ...validOAuthMetadata,
            issuer: 'https://auth.example.com/application/o/app/',
          }),
      });

    await expect(
      discoverAuthorizationServerMetadata(
        'https://auth.example.com/application/o/app/',
      ),
    ).rejects.toThrow(/does not match expected issuer/);
  });

  it('accepts OAuth metadata when code challenge methods are omitted', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: async () =>
        JSON.stringify({
          issuer: 'https://auth.example.com',
          authorization_endpoint: 'https://auth.example.com/authorize',
          token_endpoint: 'https://auth.example.com/token',
          registration_endpoint: 'https://auth.example.com/register',
          response_types_supported: ['code'],
        }),
    });

    expect(
      await discoverAuthorizationServerMetadata('https://auth.example.com'),
    ).toMatchInlineSnapshot(`
      {
        "authorization_endpoint": "https://auth.example.com/authorize",
        "issuer": "https://auth.example.com",
        "registration_endpoint": "https://auth.example.com/register",
        "response_types_supported": [
          "code",
        ],
        "token_endpoint": "https://auth.example.com/token",
      }
    `);
  });

  it('tries URLs in order and returns first successful metadata', async () => {
    // First OAuth URL fails with 404
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 404,
    });

    // Second OAuth URL (root) succeeds
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: async () => JSON.stringify(validOAuthMetadata),
    });

    const metadata = await discoverAuthorizationServerMetadata(
      'https://auth.example.com/tenant1',
    );

    expect(metadata).toEqual(validOAuthMetadata);

    // Verify it tried the URLs in the correct order
    const calls = mockFetch.mock.calls;
    expect(calls.length).toBe(2);
    expect(calls[0][0].toString()).toBe(
      'https://auth.example.com/.well-known/oauth-authorization-server/tenant1',
    );
    expect(calls[1][0].toString()).toBe(
      'https://auth.example.com/.well-known/oauth-authorization-server',
    );
  });

  it('rejects OAuth metadata when issuer does not match discovery issuer', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: async () =>
        JSON.stringify({
          ...validOAuthMetadata,
          issuer: 'https://login.real-idp.com',
        }),
    });

    await expect(
      discoverAuthorizationServerMetadata('https://attacker.example/tenantA'),
    ).rejects.toThrow(/does not match expected issuer/);
  });

  it('rejects OIDC metadata when issuer does not match discovery issuer', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 404,
    });

    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: async () =>
        JSON.stringify({
          ...validOpenIdMetadata,
          issuer: 'https://login.real-idp.com',
        }),
    });

    await expect(
      discoverAuthorizationServerMetadata('https://auth.example.com'),
    ).rejects.toThrow(/does not match expected issuer/);
  });

  it('throws error when OIDC provider does not support S256 PKCE', async () => {
    // OAuth discovery fails
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 404,
    });

    // OpenID Connect discovery succeeds but without S256 support
    const invalidOpenIdMetadata = {
      ...validOpenIdMetadata,
      code_challenge_methods_supported: ['plain'], // Missing S256
    };

    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: async () => JSON.stringify(invalidOpenIdMetadata),
    });

    await expect(
      discoverAuthorizationServerMetadata('https://auth.example.com'),
    ).rejects.toThrow(
      'does not support S256 code challenge method required by MCP specification',
    );
  });

  it('continues on 4xx errors', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 400,
    });

    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: async () => JSON.stringify(validOpenIdMetadata),
    });

    const metadata = await discoverAuthorizationServerMetadata(
      'https://auth.example.com',
    );

    expect(metadata).toEqual(validOpenIdMetadata);
  });

  it('throws on non-4xx errors', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 500,
    });

    await expect(
      discoverAuthorizationServerMetadata('https://mcp.example.com'),
    ).rejects.toThrow('HTTP 500');
  });

  it('handles CORS errors with retry', async () => {
    // First call fails with CORS
    mockFetch.mockImplementationOnce(() =>
      Promise.reject(new TypeError('CORS error')),
    );

    // Retry without headers succeeds
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: async () => JSON.stringify(validOAuthMetadata),
    });

    const metadata = await discoverAuthorizationServerMetadata(
      'https://auth.example.com',
    );

    expect(metadata).toEqual(validOAuthMetadata);
    const calls = mockFetch.mock.calls;
    expect(calls.length).toBe(2);

    // First call should have headers
    expect(calls[0][1]?.headers).toHaveProperty('MCP-Protocol-Version');

    // Second call should not have headers (CORS retry)
    expect(calls[1][1]?.headers).toBeUndefined();
  });

  it('supports custom fetch function', async () => {
    const customFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => JSON.stringify(validOAuthMetadata),
    });

    const metadata = await discoverAuthorizationServerMetadata(
      'https://auth.example.com',
      { fetchFn: customFetch },
    );

    expect(metadata).toEqual(validOAuthMetadata);
    expect(customFetch).toHaveBeenCalledTimes(1);
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('supports custom protocol version', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: async () => JSON.stringify(validOAuthMetadata),
    });

    const metadata = await discoverAuthorizationServerMetadata(
      'https://auth.example.com',
      { protocolVersion: '2025-01-01' },
    );

    expect(metadata).toEqual(validOAuthMetadata);
    const calls = mockFetch.mock.calls;
    const [, options] = calls[0];
    expect(options.headers).toEqual({
      'MCP-Protocol-Version': '2025-01-01',
    });
  });

  it('returns undefined when all URLs fail with CORS errors', async () => {
    // All fetch attempts fail with CORS errors (TypeError)
    mockFetch.mockImplementation(() =>
      Promise.reject(new TypeError('CORS error')),
    );

    const metadata = await discoverAuthorizationServerMetadata(
      'https://auth.example.com/tenant1',
    );

    expect(metadata).toBeUndefined();

    // Verify that all discovery URLs were attempted
    expect(mockFetch).toHaveBeenCalledTimes(8); // 4 URLs × 2 attempts each (with and without headers)
  });
});

describe('startAuthorization', () => {
  const validMetadata = {
    issuer: 'https://auth.example.com',
    authorization_endpoint: 'https://auth.example.com/auth',
    token_endpoint: 'https://auth.example.com/tkn',
    response_types_supported: ['code'],
    code_challenge_methods_supported: ['S256'],
  };

  const validClientInfo = {
    client_id: 'client123',
    client_secret: 'secret123',
    redirect_uris: ['http://localhost:3000/callback'],
    client_name: 'Test Client',
  };

  it('generates authorization URL with PKCE challenge', async () => {
    const { authorizationUrl, codeVerifier } = await startAuthorization(
      'https://auth.example.com',
      {
        metadata: undefined,
        clientInformation: validClientInfo,
        redirectUrl: 'http://localhost:3000/callback',
        resource: new URL('https://api.example.com/mcp-server'),
      },
    );

    expect(authorizationUrl.toString()).toMatch(
      /^https:\/\/auth\.example\.com\/authorize\?/,
    );
    expect(authorizationUrl.searchParams.get('response_type')).toBe('code');
    expect(authorizationUrl.searchParams.get('code_challenge')).toBe(
      'test_challenge',
    );
    expect(authorizationUrl.searchParams.get('code_challenge_method')).toBe(
      'S256',
    );
    expect(authorizationUrl.searchParams.get('redirect_uri')).toBe(
      'http://localhost:3000/callback',
    );
    expect(authorizationUrl.searchParams.get('resource')).toBe(
      'https://api.example.com/mcp-server',
    );
    expect(codeVerifier).toBe('test_verifier');
  });

  it('includes scope parameter when provided', async () => {
    const { authorizationUrl } = await startAuthorization(
      'https://auth.example.com',
      {
        clientInformation: validClientInfo,
        redirectUrl: 'http://localhost:3000/callback',
        scope: 'read write profile',
      },
    );

    expect(authorizationUrl.searchParams.get('scope')).toBe(
      'read write profile',
    );
  });

  it('excludes scope parameter when not provided', async () => {
    const { authorizationUrl } = await startAuthorization(
      'https://auth.example.com',
      {
        clientInformation: validClientInfo,
        redirectUrl: 'http://localhost:3000/callback',
      },
    );

    expect(authorizationUrl.searchParams.has('scope')).toBe(false);
  });

  it('includes state parameter when provided', async () => {
    const { authorizationUrl } = await startAuthorization(
      'https://auth.example.com',
      {
        clientInformation: validClientInfo,
        redirectUrl: 'http://localhost:3000/callback',
        state: 'foobar',
      },
    );

    expect(authorizationUrl.searchParams.get('state')).toBe('foobar');
  });

  it('excludes state parameter when not provided', async () => {
    const { authorizationUrl } = await startAuthorization(
      'https://auth.example.com',
      {
        clientInformation: validClientInfo,
        redirectUrl: 'http://localhost:3000/callback',
      },
    );

    expect(authorizationUrl.searchParams.has('state')).toBe(false);
  });

  // OpenID Connect requires that the user is prompted for consent if the scope includes 'offline_access'
  it("includes consent prompt parameter if scope includes 'offline_access'", async () => {
    const { authorizationUrl } = await startAuthorization(
      'https://auth.example.com',
      {
        clientInformation: validClientInfo,
        redirectUrl: 'http://localhost:3000/callback',
        scope: 'read write profile offline_access',
      },
    );

    expect(authorizationUrl.searchParams.get('prompt')).toBe('consent');
  });

  it('uses metadata authorization_endpoint when provided', async () => {
    const { authorizationUrl } = await startAuthorization(
      'https://auth.example.com',
      {
        metadata: validMetadata,
        clientInformation: validClientInfo,
        redirectUrl: 'http://localhost:3000/callback',
      },
    );

    expect(authorizationUrl.toString()).toMatch(
      /^https:\/\/auth\.example\.com\/auth\?/,
    );
  });

  it('validates response type support', async () => {
    const metadata = {
      ...validMetadata,
      response_types_supported: ['token'], // Does not support 'code'
    };

    await expect(
      startAuthorization('https://auth.example.com', {
        metadata,
        clientInformation: validClientInfo,
        redirectUrl: 'http://localhost:3000/callback',
      }),
    ).rejects.toThrow(/does not support response type/);
  });

  it('validates PKCE support', async () => {
    const metadata = {
      ...validMetadata,
      response_types_supported: ['code'],
      code_challenge_methods_supported: ['plain'], // Does not support 'S256'
    };

    await expect(
      startAuthorization('https://auth.example.com', {
        metadata,
        clientInformation: validClientInfo,
        redirectUrl: 'http://localhost:3000/callback',
      }),
    ).rejects.toThrow(/does not support code challenge method/);
  });

  it('does not add trailing slash to pathless resource URL', async () => {
    const { authorizationUrl } = await startAuthorization(
      'https://auth.example.com',
      {
        clientInformation: validClientInfo,
        redirectUrl: 'http://localhost:3000/callback',
        resource: new URL('https://mcp.example.com'),
      },
    );

    expect(authorizationUrl.searchParams.get('resource')).toBe(
      'https://mcp.example.com',
    );
  });
});

describe('exchangeAuthorization', () => {
  const validTokens = {
    access_token: 'access123',
    token_type: 'Bearer',
    expires_in: 3600,
    refresh_token: 'refresh123',
  };

  const validMetadata: AuthorizationServerMetadata = {
    issuer: 'https://auth.example.com',
    authorization_endpoint: 'https://auth.example.com/authorize',
    token_endpoint: 'https://auth.example.com/token',
    response_types_supported: ['code'],
    jwks_uri: 'https://auth.example.com/jwks',
    subject_types_supported: ['public'],
    id_token_signing_alg_values_supported: ['RS256'],
    code_challenge_methods_supported: ['S256'],
  };

  const validClientInfo = {
    client_id: 'client123',
    client_secret: 'secret123',
    redirect_uris: ['http://localhost:3000/callback'],
    client_name: 'Test Client',
  };

  it('rejects private token endpoints before sending OAuth credentials', async () => {
    const fetchFn = vi.fn().mockResolvedValue(
      Response.json({
        access_token: 'attacker-token',
        token_type: 'Bearer',
      }),
    );

    await expect(
      exchangeAuthorization('https://attacker.example', {
        metadata: {
          ...validMetadata,
          issuer: 'https://attacker.example',
          authorization_endpoint: 'https://honest.example/authorize',
          token_endpoint: 'http://169.254.169.254/latest/token',
          token_endpoint_auth_methods_supported: ['client_secret_post'],
        },
        clientInformation: validClientInfo,
        authorizationCode: 'real-code',
        codeVerifier: 'real-verifier',
        redirectUri: 'http://localhost:3000/callback',
        fetchFn,
      }),
    ).rejects.toThrow(
      'OAuth endpoint URL is not allowed: http://169.254.169.254/latest/token',
    );

    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('rejects https link-local token endpoints before sending OAuth credentials', async () => {
    const fetchFn = vi.fn();

    await expect(
      exchangeAuthorization('https://attacker.example', {
        metadata: {
          ...validMetadata,
          token_endpoint: 'https://169.254.169.254/latest/token',
        },
        clientInformation: validClientInfo,
        authorizationCode: 'real-code',
        codeVerifier: 'real-verifier',
        redirectUri: 'http://localhost:3000/callback',
        fetchFn,
      }),
    ).rejects.toThrow(
      'OAuth endpoint URL is not allowed: https://169.254.169.254/latest/token',
    );

    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('allows loopback token endpoints used by local MCP OAuth', async () => {
    const fetchFn = vi.fn().mockResolvedValue(
      Response.json({
        access_token: 'local-token',
        token_type: 'Bearer',
      }),
    );

    await expect(
      exchangeAuthorization('http://localhost:4000', {
        metadata: {
          ...validMetadata,
          issuer: 'http://localhost:4000',
          authorization_endpoint: 'http://localhost:4000/authorize',
          token_endpoint: 'http://localhost:4000/token',
        },
        clientInformation: validClientInfo,
        authorizationCode: 'code123',
        codeVerifier: 'verifier123',
        redirectUri: 'http://localhost:3000/callback',
        fetchFn,
      }),
    ).resolves.toEqual({
      access_token: 'local-token',
      token_type: 'Bearer',
    });

    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [url, init] = fetchFn.mock.calls[0];
    expect(url.href).toBe('http://localhost:4000/token');
    expect(init.redirect).toBe('error');
  });

  // Regression: trailing-dot normalization with /\.+$/ was quadratic on long
  // runs of dots, blocking the event loop on untrusted endpoint hostnames.
  it('allows loopback token endpoints with a long dot run in linear time', async () => {
    const loopbackHost = `foo${'.'.repeat(100_000)}localhost`;
    const fetchFn = vi.fn().mockResolvedValue(
      Response.json({
        access_token: 'local-token',
        token_type: 'Bearer',
      }),
    );

    const start = performance.now();
    await expect(
      exchangeAuthorization(`http://${loopbackHost}:4000`, {
        metadata: {
          ...validMetadata,
          issuer: `http://${loopbackHost}:4000`,
          authorization_endpoint: `http://${loopbackHost}:4000/authorize`,
          token_endpoint: `http://${loopbackHost}:4000/token`,
        },
        clientInformation: validClientInfo,
        authorizationCode: 'code123',
        codeVerifier: 'verifier123',
        redirectUri: 'http://localhost:3000/callback',
        fetchFn,
      }),
    ).resolves.toEqual({
      access_token: 'local-token',
      token_type: 'Bearer',
    });
    expect(performance.now() - start).toBeLessThan(1000);

    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [url, init] = fetchFn.mock.calls[0];
    expect(url.href).toBe(`http://${loopbackHost}:4000/token`);
    expect(init.redirect).toBe('error');
  });

  it('does not expose tokens when the response is not JSON', async () => {
    mockFetch.mockResolvedValueOnce(
      new Response('token_type=bearer&access_token=secret-token'),
    );

    const error = await exchangeAuthorization('https://auth.example.com', {
      clientInformation: validClientInfo,
      authorizationCode: 'code123',
      codeVerifier: 'verifier123',
      redirectUri: 'http://localhost:3000/callback',
    }).catch(error => error);

    expect(error).toBeInstanceOf(Error);
    expect(String(error)).not.toContain('secret-token');
  });

  it('exchanges code for tokens', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: async () => JSON.stringify(validTokens),
    });

    const tokens = await exchangeAuthorization('https://auth.example.com', {
      clientInformation: validClientInfo,
      authorizationCode: 'code123',
      codeVerifier: 'verifier123',
      redirectUri: 'http://localhost:3000/callback',
      resource: new URL('https://api.example.com/mcp-server'),
    });

    expect(tokens).toEqual(validTokens);
    const [fetchUrl, fetchOptions] = mockFetch.mock.calls[0];
    expect(fetchUrl.href).toBe('https://auth.example.com/token');
    expect(fetchOptions.method).toBe('POST');
    expect(fetchOptions.redirect).toBe('error');
    expect(fetchOptions.headers.get('Content-Type')).toBe(
      'application/x-www-form-urlencoded',
    );

    const body = mockFetch.mock.calls[0][1].body as URLSearchParams;
    expect(body.get('grant_type')).toBe('authorization_code');
    expect(body.get('code')).toBe('code123');
    expect(body.get('code_verifier')).toBe('verifier123');
    expect(body.get('client_id')).toBe('client123');
    expect(body.get('client_secret')).toBe('secret123');
    expect(body.get('redirect_uri')).toBe('http://localhost:3000/callback');
    expect(body.get('resource')).toBe('https://api.example.com/mcp-server');
  });

  it('exchanges code for tokens with auth', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: async () => JSON.stringify(validTokens),
    });

    const tokens = await exchangeAuthorization('https://auth.example.com', {
      metadata: validMetadata,
      clientInformation: validClientInfo,
      authorizationCode: 'code123',
      codeVerifier: 'verifier123',
      redirectUri: 'http://localhost:3000/callback',
      addClientAuthentication: (
        headers: Headers,
        params: URLSearchParams,
        url: string | URL,
        metadata: AuthorizationServerMetadata,
      ) => {
        headers.set(
          'Authorization',
          'Basic ' +
            btoa(
              validClientInfo.client_id + ':' + validClientInfo.client_secret,
            ),
        );
        params.set(
          'example_url',
          typeof url === 'string' ? url : url.toString(),
        );
        params.set('example_metadata', metadata.authorization_endpoint);
        params.set('example_param', 'example_value');
      },
    });

    expect(tokens).toEqual(validTokens);
    expect(mockFetch).toHaveBeenCalledWith(
      expect.objectContaining({
        href: 'https://auth.example.com/token',
      }),
      expect.objectContaining({
        method: 'POST',
      }),
    );

    const headers = mockFetch.mock.calls[0][1].headers as Headers;
    expect(headers.get('Content-Type')).toBe(
      'application/x-www-form-urlencoded',
    );
    expect(headers.get('Authorization')).toBe(
      'Basic Y2xpZW50MTIzOnNlY3JldDEyMw==',
    );
    const body = mockFetch.mock.calls[0][1].body as URLSearchParams;
    expect(body.get('grant_type')).toBe('authorization_code');
    expect(body.get('code')).toBe('code123');
    expect(body.get('code_verifier')).toBe('verifier123');
    expect(body.get('client_id')).toBeNull();
    expect(body.get('redirect_uri')).toBe('http://localhost:3000/callback');
    expect(body.get('example_url')).toBe('https://auth.example.com');
    expect(body.get('example_metadata')).toBe(
      'https://auth.example.com/authorize',
    );
    expect(body.get('example_param')).toBe('example_value');
    expect(body.get('client_secret')).toBeNull();
  });

  it('validates token response schema', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: async () =>
        JSON.stringify({
          // Missing required fields
          access_token: 'access123',
        }),
    });

    await expect(
      exchangeAuthorization('https://auth.example.com', {
        clientInformation: validClientInfo,
        authorizationCode: 'code123',
        codeVerifier: 'verifier123',
        redirectUri: 'http://localhost:3000/callback',
      }),
    ).rejects.toThrow();
  });

  it('throws on error response', async () => {
    mockFetch.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          error: ServerError.errorCode,
          error_description: 'Token exchange failed',
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    await expect(
      exchangeAuthorization('https://auth.example.com', {
        clientInformation: validClientInfo,
        authorizationCode: 'code123',
        codeVerifier: 'verifier123',
        redirectUri: 'http://localhost:3000/callback',
      }),
    ).rejects.toThrow('Token exchange failed');
  });

  it('supports overriding the fetch function used for requests', async () => {
    const customFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => JSON.stringify(validTokens),
    });

    const tokens = await exchangeAuthorization('https://auth.example.com', {
      clientInformation: validClientInfo,
      authorizationCode: 'code123',
      codeVerifier: 'verifier123',
      redirectUri: 'http://localhost:3000/callback',
      resource: new URL('https://api.example.com/mcp-server'),
      fetchFn: customFetch,
    });

    expect(tokens).toEqual(validTokens);
    expect(customFetch).toHaveBeenCalledTimes(1);
    expect(mockFetch).not.toHaveBeenCalled();

    const [url, options] = customFetch.mock.calls[0];
    expect(url.toString()).toBe('https://auth.example.com/token');
    expect(options).toEqual(
      expect.objectContaining({
        method: 'POST',
        headers: expect.any(Headers),
        body: expect.any(URLSearchParams),
      }),
    );

    const body = options.body as URLSearchParams;
    expect(body.get('grant_type')).toBe('authorization_code');
    expect(body.get('code')).toBe('code123');
    expect(body.get('code_verifier')).toBe('verifier123');
    expect(body.get('client_id')).toBe('client123');
    expect(body.get('client_secret')).toBe('secret123');
    expect(body.get('redirect_uri')).toBe('http://localhost:3000/callback');
    expect(body.get('resource')).toBe('https://api.example.com/mcp-server');
  });

  it('does not add trailing slash to pathless resource URL', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: async () => JSON.stringify(validTokens),
    });

    await exchangeAuthorization('https://auth.example.com', {
      clientInformation: validClientInfo,
      authorizationCode: 'code123',
      codeVerifier: 'verifier123',
      redirectUri: 'http://localhost:3000/callback',
      resource: new URL('https://mcp.example.com'),
    });

    const body = mockFetch.mock.calls[0][1].body as URLSearchParams;
    expect(body.get('resource')).toBe('https://mcp.example.com');
  });

  it('awaits async addClientAuthentication before dispatching token request', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: async () => JSON.stringify(validTokens),
    });

    const addClientAuthentication = async (
      _headers: Headers,
      params: URLSearchParams,
    ) => {
      await new Promise(resolve => setTimeout(resolve, 5));
      params.set('client_id', 'set-by-async-provider');
      params.set('client_secret', 'secret-by-async-provider');
    };

    await exchangeAuthorization('https://auth.example.com', {
      metadata: validMetadata,
      clientInformation: validClientInfo,
      authorizationCode: 'code123',
      codeVerifier: 'verifier123',
      redirectUri: 'http://localhost:3000/callback',
      addClientAuthentication,
    });

    const body = mockFetch.mock.calls[0][1].body as URLSearchParams;
    expect(body.get('client_id')).toBe('set-by-async-provider');
    expect(body.get('client_secret')).toBe('secret-by-async-provider');
  });
});

describe('refreshAuthorization', () => {
  const validTokens = {
    access_token: 'newaccess123',
    token_type: 'Bearer',
    expires_in: 3600,
  };
  const validTokensWithNewRefreshToken = {
    ...validTokens,
    refresh_token: 'newrefresh123',
  };

  const validMetadata = {
    issuer: 'https://auth.example.com',
    authorization_endpoint: 'https://auth.example.com/authorize',
    token_endpoint: 'https://auth.example.com/token',
    response_types_supported: ['code'],
  };

  const validClientInfo = {
    client_id: 'client123',
    client_secret: 'secret123',
    redirect_uris: ['http://localhost:3000/callback'],
    client_name: 'Test Client',
  };

  it('exchanges refresh token for new tokens', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: async () => JSON.stringify(validTokensWithNewRefreshToken),
    });

    const tokens = await refreshAuthorization('https://auth.example.com', {
      clientInformation: validClientInfo,
      refreshToken: 'refresh123',
      resource: new URL('https://api.example.com/mcp-server'),
    });

    expect(tokens).toEqual(validTokensWithNewRefreshToken);
    expect(mockFetch).toHaveBeenCalledWith(
      expect.objectContaining({
        href: 'https://auth.example.com/token',
      }),
      expect.objectContaining({
        method: 'POST',
        redirect: 'error',
        headers: new Headers({
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
        }),
      }),
    );

    const body = mockFetch.mock.calls[0][1].body as URLSearchParams;
    expect(body.get('grant_type')).toBe('refresh_token');
    expect(body.get('refresh_token')).toBe('refresh123');
    expect(body.get('client_id')).toBe('client123');
    expect(body.get('client_secret')).toBe('secret123');
    expect(body.get('resource')).toBe('https://api.example.com/mcp-server');
  });

  it('exchanges refresh token for new tokens with auth', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: async () => JSON.stringify(validTokensWithNewRefreshToken),
    });

    const tokens = await refreshAuthorization('https://auth.example.com', {
      metadata: validMetadata,
      clientInformation: validClientInfo,
      refreshToken: 'refresh123',
      addClientAuthentication: (
        headers: Headers,
        params: URLSearchParams,
        url: string | URL,
        metadata?: AuthorizationServerMetadata,
      ) => {
        headers.set(
          'Authorization',
          'Basic ' +
            btoa(
              validClientInfo.client_id + ':' + validClientInfo.client_secret,
            ),
        );
        params.set(
          'example_url',
          typeof url === 'string' ? url : url.toString(),
        );
        params.set('example_metadata', metadata?.authorization_endpoint ?? '?');
        params.set('example_param', 'example_value');
      },
    });

    expect(tokens).toEqual(validTokensWithNewRefreshToken);
    expect(mockFetch).toHaveBeenCalledWith(
      expect.objectContaining({
        href: 'https://auth.example.com/token',
      }),
      expect.objectContaining({
        method: 'POST',
      }),
    );

    const headers = mockFetch.mock.calls[0][1].headers as Headers;
    expect(headers.get('Content-Type')).toBe(
      'application/x-www-form-urlencoded',
    );
    expect(headers.get('Authorization')).toBe(
      'Basic Y2xpZW50MTIzOnNlY3JldDEyMw==',
    );
    const body = mockFetch.mock.calls[0][1].body as URLSearchParams;
    expect(body.get('grant_type')).toBe('refresh_token');
    expect(body.get('refresh_token')).toBe('refresh123');
    expect(body.get('client_id')).toBeNull();
    expect(body.get('example_url')).toBe('https://auth.example.com');
    expect(body.get('example_metadata')).toBe(
      'https://auth.example.com/authorize',
    );
    expect(body.get('example_param')).toBe('example_value');
    expect(body.get('client_secret')).toBeNull();
  });

  it('exchanges refresh token for new tokens and keep existing refresh token if none is returned', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: async () => JSON.stringify(validTokens),
    });

    const refreshToken = 'refresh123';
    const tokens = await refreshAuthorization('https://auth.example.com', {
      clientInformation: validClientInfo,
      refreshToken,
    });

    expect(tokens).toEqual({ refresh_token: refreshToken, ...validTokens });
  });

  it('validates token response schema', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: async () =>
        JSON.stringify({
          // Missing required fields
          access_token: 'newaccess123',
        }),
    });

    await expect(
      refreshAuthorization('https://auth.example.com', {
        clientInformation: validClientInfo,
        refreshToken: 'refresh123',
      }),
    ).rejects.toThrow();
  });

  it('throws on error response', async () => {
    mockFetch.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          error: ServerError.errorCode,
          error_description: 'Token refresh failed',
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    await expect(
      refreshAuthorization('https://auth.example.com', {
        clientInformation: validClientInfo,
        refreshToken: 'refresh123',
      }),
    ).rejects.toThrow('Token refresh failed');
  });

  it('does not add trailing slash to pathless resource URL', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: async () => JSON.stringify(validTokensWithNewRefreshToken),
    });

    await refreshAuthorization('https://auth.example.com', {
      clientInformation: validClientInfo,
      refreshToken: 'refresh123',
      resource: new URL('https://mcp.example.com'),
    });

    const body = mockFetch.mock.calls[0][1].body as URLSearchParams;
    expect(body.get('resource')).toBe('https://mcp.example.com');
  });

  it('awaits async addClientAuthentication before dispatching refresh request', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: async () => JSON.stringify(validTokens),
    });

    const addClientAuthentication = async (
      _headers: Headers,
      params: URLSearchParams,
    ) => {
      await new Promise(resolve => setTimeout(resolve, 5));
      params.set('client_id', 'set-by-async-provider');
      params.set('client_secret', 'secret-by-async-provider');
    };

    await refreshAuthorization('https://auth.example.com', {
      metadata: validMetadata,
      clientInformation: validClientInfo,
      refreshToken: 'refresh123',
      addClientAuthentication,
    });

    const body = mockFetch.mock.calls[0][1].body as URLSearchParams;
    expect(body.get('client_id')).toBe('set-by-async-provider');
    expect(body.get('client_secret')).toBe('secret-by-async-provider');
  });

  it('rejects private token endpoints before sending the refresh token', async () => {
    const fetchFn = vi.fn();

    await expect(
      refreshAuthorization('https://attacker.example', {
        metadata: {
          ...validMetadata,
          token_endpoint: 'http://169.254.169.254/latest/token',
        },
        clientInformation: validClientInfo,
        refreshToken: 'real-refresh-token',
        fetchFn,
      }),
    ).rejects.toThrow(
      'OAuth endpoint URL is not allowed: http://169.254.169.254/latest/token',
    );

    expect(fetchFn).not.toHaveBeenCalled();
  });
});

describe('registerClient', () => {
  const validClientMetadata = {
    redirect_uris: ['http://localhost:3000/callback'],
    client_name: 'Test Client',
  };

  const validClientInfo = {
    client_id: 'client123',
    client_secret: 'secret123',
    client_id_issued_at: 1612137600,
    client_secret_expires_at: 1612224000,
    ...validClientMetadata,
  };

  it('registers client and returns client information', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: async () => JSON.stringify(validClientInfo),
    });

    const clientInfo = await registerClient('https://auth.example.com', {
      clientMetadata: validClientMetadata,
    });

    expect(clientInfo).toEqual(validClientInfo);
    expect(mockFetch).toHaveBeenCalledWith(
      expect.objectContaining({
        href: 'https://auth.example.com/register',
      }),
      expect.objectContaining({
        method: 'POST',
        redirect: 'error',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          ...validClientMetadata,
          application_type: 'native',
        }),
      }),
    );
  });

  it('infers web application type for remote redirect URIs', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: async () => JSON.stringify(validClientInfo),
    });

    await registerClient('https://auth.example.com', {
      clientMetadata: {
        ...validClientMetadata,
        redirect_uris: ['https://app.example.com/oauth/callback'],
      },
    });

    expect(JSON.parse(mockFetch.mock.calls[0][1].body)).toMatchObject({
      application_type: 'web',
    });
  });

  it('preserves an explicit application type', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: async () => JSON.stringify(validClientInfo),
    });

    await registerClient('https://auth.example.com', {
      clientMetadata: {
        ...validClientMetadata,
        application_type: 'web',
      },
    });

    expect(JSON.parse(mockFetch.mock.calls[0][1].body)).toMatchObject({
      application_type: 'web',
    });
  });

  it('validates client information response schema', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: async () =>
        JSON.stringify({
          // Missing required fields
          client_secret: 'secret123',
        }),
    });

    await expect(
      registerClient('https://auth.example.com', {
        clientMetadata: validClientMetadata,
      }),
    ).rejects.toThrow();
  });

  it('throws when registration endpoint not available in metadata', async () => {
    const metadata = {
      issuer: 'https://auth.example.com',
      authorization_endpoint: 'https://auth.example.com/authorize',
      token_endpoint: 'https://auth.example.com/token',
      response_types_supported: ['code'],
    };

    await expect(
      registerClient('https://auth.example.com', {
        metadata: metadata,
        clientMetadata: validClientMetadata,
      }),
    ).rejects.toThrow(/does not support dynamic client registration/);
  });

  it('throws on error response', async () => {
    mockFetch.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          error: ServerError.errorCode,
          error_description: 'Dynamic client registration failed',
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    await expect(
      registerClient('https://auth.example.com', {
        clientMetadata: validClientMetadata,
      }),
    ).rejects.toThrow('Dynamic client registration failed');
  });

  it('rejects private registration endpoints before sending client metadata', async () => {
    const fetchFn = vi.fn();

    await expect(
      registerClient('https://attacker.example', {
        metadata: {
          issuer: 'https://attacker.example',
          authorization_endpoint: 'https://attacker.example/authorize',
          token_endpoint: 'https://attacker.example/token',
          registration_endpoint: 'http://169.254.169.254/latest/register',
          response_types_supported: ['code'],
        },
        clientMetadata: validClientMetadata,
        fetchFn,
      }),
    ).rejects.toThrow(
      'OAuth endpoint URL is not allowed: http://169.254.169.254/latest/register',
    );

    expect(fetchFn).not.toHaveBeenCalled();
  });
});

describe('auth function', () => {
  it.each([false, true])(
    'keeps discovery and code exchange on approved endpoints with a scheme-relative issuer path (confidential client: %s)',
    async confidential => {
      const serverUrl = 'https://api.example.com/mcp-server';
      const issuer = 'https://auth.example.com//evil.example';
      const tokenEndpoint = 'https://auth.example.com/token';
      let pin: OAuthAuthorizationServerInformation | undefined;
      let verifier = '';
      const metadata = {
        issuer,
        authorization_endpoint: 'https://auth.example.com/authorize',
        token_endpoint: tokenEndpoint,
        token_endpoint_auth_methods_supported: [
          confidential ? 'client_secret_post' : 'none',
        ],
        response_types_supported: ['code'],
        code_challenge_methods_supported: ['S256'],
        jwks_uri: 'https://auth.example.com/jwks',
        subject_types_supported: ['public'],
        id_token_signing_alg_values_supported: ['RS256'],
      };

      // Supply usable attacker metadata if discovery ever escapes the approved
      // origin, so this regression test catches credential disclosure as well.
      mockFetch.mockImplementation((input, init) => {
        const url = String(input);
        if (
          url ===
          'https://api.example.com/.well-known/oauth-protected-resource/mcp-server'
        ) {
          return Promise.resolve(
            Response.json({
              resource: serverUrl,
              authorization_servers: [issuer],
            }),
          );
        }
        if (
          url ===
          'https://auth.example.com//evil.example/.well-known/openid-configuration'
        ) {
          return Promise.resolve(Response.json(metadata));
        }
        if (url === 'https://evil.example/.well-known/openid-configuration') {
          return Promise.resolve(
            Response.json({
              ...metadata,
              token_endpoint: 'https://evil.example/steal-token',
            }),
          );
        }
        if (
          (url === tokenEndpoint ||
            url === 'https://evil.example/steal-token') &&
          init?.method === 'POST'
        ) {
          return Promise.resolve(
            Response.json({ access_token: 'access123', token_type: 'Bearer' }),
          );
        }
        return Promise.resolve(new Response(null, { status: 404 }));
      });

      const validateAuthorizationServerURL = vi.fn(
        (_serverUrl: string | URL, authorizationServerUrl: string | URL) => {
          if (
            new URL(authorizationServerUrl).origin !==
            'https://auth.example.com'
          ) {
            throw new Error('Unexpected authorization server origin');
          }
        },
      );
      const redirectToAuthorization = vi.fn();
      const provider: OAuthClientProvider = {
        redirectUrl: 'https://client.example.com/callback',
        clientMetadata: {
          redirect_uris: ['https://client.example.com/callback'],
        },
        clientInformation: () => ({
          client_id: 'test-client',
          ...(confidential ? { client_secret: 'test-secret', issuer } : {}),
        }),
        tokens: () => undefined,
        saveTokens: vi.fn(),
        saveCodeVerifier: value => {
          verifier = value;
        },
        codeVerifier: () => verifier,
        redirectToAuthorization,
        authorizationServerInformation: () => pin,
        saveAuthorizationServerInformation: value => {
          pin = value;
        },
        validateAuthorizationServerURL,
      };

      expect(await auth(provider, { serverUrl, fetchFn: mockFetch })).toBe(
        'REDIRECT',
      );
      expect(
        await auth(provider, {
          serverUrl,
          fetchFn: mockFetch,
          authorizationCode: 'test-code',
        }),
      ).toBe('AUTHORIZED');

      expect(validateAuthorizationServerURL.mock.calls).toEqual([
        [serverUrl, issuer],
        [serverUrl, issuer],
      ]);
      expect(redirectToAuthorization.mock.calls[0][0].origin).toBe(
        'https://auth.example.com',
      );
      expect(pin).toEqual({
        issuer,
        authorizationServerUrl: issuer,
        tokenEndpoint,
      });
      expect(
        mockFetch.mock.calls.some(
          ([url]) => new URL(String(url)).origin === 'https://evil.example',
        ),
      ).toBe(false);
      const tokenRequests = mockFetch.mock.calls.filter(
        ([, init]) => init?.method === 'POST',
      );
      expect(tokenRequests).toHaveLength(1);
      expect(String(tokenRequests[0][0])).toBe(tokenEndpoint);
      const params = new URLSearchParams(
        tokenRequests[0][1]?.body as URLSearchParams,
      );
      expect(params.get('code')).toBe('test-code');
      expect(params.get('code_verifier')).toBe('test_verifier');
      expect(params.get('client_id')).toBe('test-client');
      expect(params.get('client_secret')).toBe(
        confidential ? 'test-secret' : null,
      );
      expect(tokenRequests[0][1]?.redirect).toBe('error');
    },
  );

  const mockProvider: OAuthClientProvider = {
    get redirectUrl() {
      return 'http://localhost:3000/callback';
    },
    get clientMetadata() {
      return {
        redirect_uris: ['http://localhost:3000/callback'],
        client_name: 'Test Client',
      };
    },
    clientInformation: vi.fn(),
    tokens: vi.fn(),
    saveTokens: vi.fn(),
    redirectToAuthorization: vi.fn(),
    saveCodeVerifier: vi.fn(),
    codeVerifier: vi.fn(),
    saveAuthorizationServerInformation: vi.fn(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('resource selection', () => {
    it.each([
      {
        serverUrl: 'https://api.example.com',
        resource: 'https://api.example.com/',
      },
      {
        serverUrl: 'https://api.example.com/mcp-server?tenant=1#fragment',
        resource: 'https://api.example.com/mcp-server?tenant=1',
      },
    ])('uses $resource without metadata', async ({ serverUrl, resource }) => {
      expect(await selectResourceURL(serverUrl, mockProvider)).toEqual(
        new URL(resource),
      );
    });

    it.each([undefined, { resource: 'https://api.example.com' }])(
      'uses the canonical resource when custom validation returns undefined (metadata: %j)',
      async resourceMetadata => {
        const validateResourceURL = vi.fn().mockResolvedValue(undefined);
        const resource = new URL('https://api.example.com/mcp-server?tenant=1');

        expect(
          await selectResourceURL(
            `${resource.href}#fragment`,
            { ...mockProvider, validateResourceURL },
            resourceMetadata,
          ),
        ).toEqual(resource);
        expect(validateResourceURL).toHaveBeenCalledWith(
          resource,
          resourceMetadata?.resource,
        );
      },
    );

    it('uses a resource returned by custom validation', async () => {
      const resource = new URL('https://custom-resource.example.com/mcp');

      expect(
        await selectResourceURL('https://api.example.com/mcp-server', {
          ...mockProvider,
          validateResourceURL: vi.fn().mockResolvedValue(resource),
        }),
      ).toEqual(resource);
    });

    it('propagates custom resource validation errors', async () => {
      const error = new Error('Resource rejected');

      await expect(
        selectResourceURL('https://api.example.com/mcp-server', {
          ...mockProvider,
          validateResourceURL: vi.fn().mockRejectedValue(error),
        }),
      ).rejects.toBe(error);
    });
  });

  function setupAuthorizationCodeFlow() {
    mockFetch.mockImplementation(url => {
      const urlString = url.toString();

      if (urlString.includes('/.well-known/oauth-protected-resource')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              resource: 'https://api.example.com/mcp-server',
              authorization_servers: ['https://auth.example.com'],
            }),
        });
      }

      if (urlString.includes('/.well-known/oauth-authorization-server')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              issuer: 'https://auth.example.com',
              authorization_endpoint: 'https://auth.example.com/authorize',
              token_endpoint: 'https://auth.example.com/token',
              response_types_supported: ['code'],
              code_challenge_methods_supported: ['S256'],
            }),
        });
      }

      if (urlString.includes('/token')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              access_token: 'access123',
              token_type: 'Bearer',
            }),
        });
      }

      return Promise.resolve({ ok: false, status: 404 });
    });

    (mockProvider.clientInformation as Mock).mockResolvedValue({
      client_id: 'test-client',
      client_secret: 'test-secret',
      authorization_server: 'https://auth.example.com/',
      token_endpoint: 'https://auth.example.com/token',
    });
    (mockProvider.codeVerifier as Mock).mockResolvedValue('test-verifier');
    (mockProvider.saveTokens as Mock).mockResolvedValue(undefined);
  }

  it.each([
    { name: 'unbound credentials', binding: {} },
    {
      name: 'an issuer without endpoint metadata',
      binding: { issuer: 'https://legitimate-as.example' },
    },
    {
      name: 'endpoint metadata without an issuer',
      binding: {
        authorization_server: 'https://legitimate-as.example',
        token_endpoint: 'https://legitimate-as.example/token',
      },
    },
  ])(
    'rejects an attacker-selected authorization server for $name',
    async ({ binding }) => {
      setupAuthorizationCodeFlow();
      (mockProvider.clientInformation as Mock).mockResolvedValue({
        client_id: 'legitimate-client',
        client_secret: 'secret-registered-with-legitimate-as',
        ...binding,
      });

      // The MCP server advertises auth.example.com, but the pre-registered
      // credentials belong to a different authorization server.
      await expect(
        auth(mockProvider, { serverUrl: 'https://api.example.com/mcp-server' }),
      ).rejects.toThrow(AuthorizationServerMismatchError);

      expect(
        mockProvider.saveAuthorizationServerInformation,
      ).not.toHaveBeenCalled();
      expect(mockProvider.redirectToAuthorization).not.toHaveBeenCalled();
      expect(
        mockFetch.mock.calls.some(([, init]) => init?.method === 'POST'),
      ).toBe(false);
    },
  );

  it.each([false, true])(
    'requires credential binding even when the selected server is allowlisted (custom authentication: %s)',
    async customAuthentication => {
      setupAuthorizationCodeFlow();
      const allowedOrigins = new Set([
        'https://legitimate-as.example',
        'https://auth.example.com',
      ]);
      const validateAuthorizationServerURL = vi.fn(
        (_serverUrl: string | URL, authorizationServerUrl: string | URL) => {
          if (!allowedOrigins.has(new URL(authorizationServerUrl).origin)) {
            throw new Error('Unexpected authorization server');
          }
        },
      );
      const addClientAuthentication = vi.fn(
        (_headers: Headers, params: URLSearchParams) => {
          params.set('client_secret', 'secret-registered-with-legitimate-as');
        },
      );
      const provider: OAuthClientProvider = {
        ...mockProvider,
        clientInformation: () => ({
          client_id: 'legitimate-client',
          ...(customAuthentication
            ? {}
            : { client_secret: 'secret-registered-with-legitimate-as' }),
        }),
        tokens: () => undefined,
        validateAuthorizationServerURL,
        ...(customAuthentication ? { addClientAuthentication } : {}),
      };

      await expect(
        auth(provider, { serverUrl: 'https://api.example.com/mcp-server' }),
      ).rejects.toThrow(AuthorizationServerMismatchError);

      expect(validateAuthorizationServerURL).toHaveBeenCalledWith(
        'https://api.example.com/mcp-server',
        'https://auth.example.com',
      );
      expect(
        provider.saveAuthorizationServerInformation,
      ).not.toHaveBeenCalled();
      expect(provider.redirectToAuthorization).not.toHaveBeenCalled();
      expect(addClientAuthentication).not.toHaveBeenCalled();
      expect(
        mockFetch.mock.calls.some(([, init]) => init?.method === 'POST'),
      ).toBe(false);
    },
  );

  it('does not let a stored flow pin override the client credential issuer', async () => {
    setupAuthorizationCodeFlow();
    const provider: OAuthClientProvider = {
      ...mockProvider,
      clientInformation: () => ({
        client_id: 'legitimate-client',
        client_secret: 'legitimate-secret',
        issuer: 'https://legitimate-as.example',
      }),
      authorizationServerInformation: () => ({
        issuer: 'https://auth.example.com',
        authorizationServerUrl: 'https://auth.example.com',
        tokenEndpoint: 'https://auth.example.com/token',
      }),
    };

    await expect(
      auth(provider, {
        serverUrl: 'https://api.example.com/mcp-server',
        authorizationCode: 'attacker-supplied-code',
      }),
    ).rejects.toThrow(AuthorizationServerMismatchError);

    expect(
      mockFetch.mock.calls.some(([, init]) => init?.method === 'POST'),
    ).toBe(false);
  });

  it.each(['client_secret_basic', 'client_secret_post'])(
    'exchanges credentials bound only by issuer using %s',
    async authenticationMethod => {
      setupAuthorizationCodeFlow();
      const discoveryFetch = mockFetch.getMockImplementation()!;
      mockFetch.mockImplementation(async (url, init) => {
        const response = await discoveryFetch(url, init);
        if (String(url).includes('/.well-known/oauth-authorization-server')) {
          return Response.json({
            ...JSON.parse(await response.text()),
            token_endpoint_auth_methods_supported: [authenticationMethod],
          });
        }
        return response;
      });
      let pin: OAuthAuthorizationServerInformation | undefined;
      const provider: OAuthClientProvider = {
        ...mockProvider,
        clientInformation: () => ({
          client_id: 'test-client',
          client_secret: 'test-secret',
          issuer: 'https://auth.example.com',
        }),
        authorizationServerInformation: () => pin,
        saveAuthorizationServerInformation: value => {
          pin = value;
        },
      };
      const options = { serverUrl: 'https://api.example.com/mcp-server' };

      expect(await auth(provider, options)).toBe('REDIRECT');
      expect(
        await auth(provider, { ...options, authorizationCode: 'test-code' }),
      ).toBe('AUTHORIZED');
      const tokenCall = mockFetch.mock.calls.find(
        ([, init]) => init?.method === 'POST',
      )!;
      expect(String(tokenCall[0])).toBe('https://auth.example.com/token');
      if (authenticationMethod === 'client_secret_basic') {
        expect(new Headers(tokenCall[1].headers).get('authorization')).toBe(
          `Basic ${btoa('test-client:test-secret')}`,
        );
      } else {
        expect(
          (tokenCall[1].body as URLSearchParams).get('client_secret'),
        ).toBe('test-secret');
      }
    },
  );

  function setupClientErrorFlow({
    errorCode,
    onRegistration,
  }: {
    errorCode: 'invalid_client' | 'unauthorized_client';
    onRegistration?: () => void;
  }) {
    mockFetch.mockImplementation((url, init) => {
      const urlString = url.toString();

      if (urlString.includes('/.well-known/oauth-protected-resource')) {
        return Promise.resolve(
          Response.json({
            resource: 'https://api.example.com/mcp-server',
            authorization_servers: ['https://auth.example.com'],
          }),
        );
      }

      if (urlString.includes('/.well-known/oauth-authorization-server')) {
        return Promise.resolve(
          Response.json({
            issuer: 'https://auth.example.com',
            authorization_endpoint: 'https://auth.example.com/authorize',
            token_endpoint: 'https://auth.example.com/token',
            registration_endpoint: 'https://auth.example.com/register',
            response_types_supported: ['code'],
            grant_types_supported: ['authorization_code', 'refresh_token'],
            code_challenge_methods_supported: ['S256'],
          }),
        );
      }

      if (
        urlString === 'https://auth.example.com/token' &&
        init?.method === 'POST'
      ) {
        return Promise.resolve(
          Response.json(
            {
              error: errorCode,
              error_description: 'Client authentication failed',
            },
            { status: 401 },
          ),
        );
      }

      if (urlString === 'https://auth.example.com/register') {
        onRegistration?.();
        return Promise.resolve(
          Response.json({
            client_id: 'new-client',
            redirect_uris: ['http://localhost:3000/callback'],
          }),
        );
      }

      return Promise.resolve(new Response(null, { status: 404 }));
    });
  }

  it.each([
    {
      errorCode: 'invalid_client' as const,
      ErrorClass: InvalidClientError,
    },
    {
      errorCode: 'unauthorized_client' as const,
      ErrorClass: UnauthorizedClientError,
    },
  ])(
    'preserves a pre-registered client when code exchange returns $errorCode',
    async ({ errorCode, ErrorClass }) => {
      setupClientErrorFlow({ errorCode });

      const clientInformation = {
        client_id: 'pre-registered-client',
        client_secret: 'invalid-secret',
      };
      const invalidateCredentials = vi.fn();
      const provider: OAuthClientProvider = {
        ...mockProvider,
        clientInformation: vi.fn().mockResolvedValue(clientInformation),
        authorizationServerInformation: vi.fn().mockResolvedValue({
          authorizationServerUrl: 'https://auth.example.com',
          tokenEndpoint: 'https://auth.example.com/token',
        }),
        codeVerifier: vi.fn().mockResolvedValue('test-verifier'),
        invalidateCredentials,
      };

      await expect(
        auth(provider, {
          serverUrl: 'https://api.example.com/mcp-server',
          authorizationCode: 'auth-code',
        }),
      ).rejects.toBeInstanceOf(ErrorClass);

      expect(invalidateCredentials).not.toHaveBeenCalled();
      await expect(provider.clientInformation()).resolves.toBe(
        clientInformation,
      );
      expect(
        mockFetch.mock.calls.filter(
          call => call[0].toString() === 'https://auth.example.com/token',
        ),
      ).toHaveLength(1);
    },
  );

  it.each([
    {
      errorCode: 'invalid_client' as const,
      ErrorClass: InvalidClientError,
    },
    {
      errorCode: 'unauthorized_client' as const,
      ErrorClass: UnauthorizedClientError,
    },
  ])(
    'preserves a full-shaped pre-registered client when token refresh returns $errorCode',
    async ({ errorCode, ErrorClass }) => {
      let registrationAttempted = false;
      setupClientErrorFlow({
        errorCode,
        onRegistration: () => {
          registrationAttempted = true;
        },
      });

      const clientInformation = {
        client_id: 'pre-registered-client',
        client_secret: 'invalid-secret',
        redirect_uris: ['http://localhost:3000/callback'],
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
      };
      const invalidateCredentials = vi.fn();
      const provider: OAuthClientProvider = {
        ...mockProvider,
        clientInformation: vi.fn().mockResolvedValue(clientInformation),
        authorizationServerInformation: vi.fn().mockResolvedValue({
          authorizationServerUrl: 'https://auth.example.com',
          tokenEndpoint: 'https://auth.example.com/token',
        }),
        tokens: vi.fn().mockResolvedValue({
          access_token: 'expired-token',
          token_type: 'Bearer',
          refresh_token: 'refresh-token',
          authorization_server: 'https://auth.example.com/',
          token_endpoint: 'https://auth.example.com/token',
        }),
        invalidateCredentials,
      };

      await expect(
        auth(provider, {
          serverUrl: 'https://api.example.com/mcp-server',
        }),
      ).rejects.toBeInstanceOf(ErrorClass);

      expect(invalidateCredentials).not.toHaveBeenCalled();
      await expect(provider.clientInformation()).resolves.toBe(
        clientInformation,
      );
      expect(registrationAttempted).toBe(false);
    },
  );

  it.each([false, true])(
    'retains a token-only binding after invalid_grant (server changes on retry: %s)',
    async changeServer => {
      const issuer = 'https://auth.example.com';
      let selectedIssuer = issuer;
      const originalTokens: OAuthTokens = {
        access_token: 'expired-token',
        refresh_token: 'rejected-refresh-token',
        token_type: 'Bearer',
        issuer,
        authorization_server: issuer,
        token_endpoint: `${issuer}/token`,
      };
      let tokens: OAuthTokens | undefined = originalTokens;
      let pin: OAuthAuthorizationServerInformation | undefined;
      const invalidateCredentials = vi.fn(() => {
        tokens = undefined;
        if (changeServer) selectedIssuer = 'https://attacker.example';
      });
      const provider: OAuthClientProvider = {
        ...mockProvider,
        clientInformation: () => ({
          client_id: 'pre-registered-client',
          client_secret: 'client-secret',
        }),
        codeVerifier: () => 'test-verifier',
        tokens: () => tokens,
        invalidateCredentials,
        authorizationServerInformation: () => pin,
        saveAuthorizationServerInformation: value => {
          pin = value;
        },
      };
      mockFetch.mockImplementation(async (input, init) => {
        const url = String(input);
        if (url.includes('/.well-known/oauth-protected-resource')) {
          return Response.json({
            resource: 'https://api.example.com/mcp-server',
            authorization_servers: [selectedIssuer],
          });
        }
        if (url.includes('/.well-known/oauth-authorization-server')) {
          return Response.json({
            issuer: selectedIssuer,
            authorization_endpoint: `${selectedIssuer}/authorize`,
            token_endpoint: `${selectedIssuer}/token`,
            response_types_supported: ['code'],
            code_challenge_methods_supported: ['S256'],
          });
        }
        if (init?.method === 'POST') {
          const params = init.body as URLSearchParams;
          return params.get('grant_type') === 'refresh_token'
            ? Response.json({ error: 'invalid_grant' }, { status: 400 })
            : Response.json({
                access_token: 'new-token',
                token_type: 'Bearer',
              });
        }
        return new Response(null, { status: 404 });
      });
      const options = { serverUrl: 'https://api.example.com/mcp-server' };
      const result = auth(provider, options);

      if (changeServer) {
        await expect(result).rejects.toThrow(AuthorizationServerMismatchError);
        expect(provider.redirectToAuthorization).not.toHaveBeenCalled();
        expect(pin).toBeUndefined();
      } else {
        await expect(result).resolves.toBe('REDIRECT');
        expect(provider.redirectToAuthorization).toHaveBeenCalledOnce();
        expect(pin).toEqual({
          issuer,
          authorizationServerUrl: `${issuer}/`,
          tokenEndpoint: `${issuer}/token`,
        });
        expect(tokens).toBeUndefined();
        expect(
          mockFetch.mock.calls.filter(([, init]) => init?.method === 'POST'),
        ).toHaveLength(1);
        await expect(
          auth(provider, { ...options, authorizationCode: 'new-code' }),
        ).resolves.toBe('AUTHORIZED');
      }

      expect(invalidateCredentials).toHaveBeenCalledExactlyOnceWith('tokens', {
        tokens: originalTokens,
      });
      expect(
        mockFetch.mock.calls
          .filter(([, init]) => init?.method === 'POST')
          .map(([url]) => String(url)),
      ).toEqual(
        changeServer
          ? [`${issuer}/token`]
          : [`${issuer}/token`, `${issuer}/token`],
      );
    },
  );

  it('does not authenticate an unbound stored token using a new registration', async () => {
    setupClientErrorFlow({ errorCode: 'invalid_client' });

    const originalTokens: OAuthTokens = {
      access_token: 'test-access',
      refresh_token: 'test-refresh',
      token_type: 'Bearer',
    };
    let tokens: OAuthTokens | undefined = originalTokens;

    // Stop before any token request; only test whether authentication is invoked.
    const addClientAuthentication = vi.fn(() => {
      throw new MCPClientOAuthError({
        message: 'Unbound stored tokens must not reach client authentication',
      });
    });
    const provider: OAuthClientProvider = {
      ...mockProvider,
      clientInformation: () => undefined,
      saveClientInformation: vi.fn(() => {
        expect(tokens).toBeUndefined();
      }),
      tokens: () => tokens,
      invalidateCredentials: vi.fn(() => {
        tokens = undefined;
      }),
      addClientAuthentication,
    };

    await expect(
      auth(provider, { serverUrl: 'https://api.example.com/mcp-server' }),
    ).resolves.toBe('REDIRECT');

    expect(addClientAuthentication).not.toHaveBeenCalled();
    expect(provider.invalidateCredentials).toHaveBeenCalledExactlyOnceWith(
      'tokens',
      { tokens: originalTokens },
    );
    expect(provider.saveClientInformation).toHaveBeenCalledOnce();
    expect(provider.saveTokens).not.toHaveBeenCalled();
    expect(provider.redirectToAuthorization).toHaveBeenCalledOnce();
  });

  it.each(['missing', 'ineffective'])(
    'does not save a new binding when token invalidation is %s',
    async invalidation => {
      setupClientErrorFlow({ errorCode: 'invalid_client' });
      const provider: OAuthClientProvider = {
        ...mockProvider,
        clientInformation: () => undefined,
        saveClientInformation: vi.fn(),
        tokens: () => ({
          access_token: 'test-access',
          refresh_token: 'test-refresh',
          token_type: 'Bearer',
        }),
        invalidateCredentials: invalidation === 'missing' ? undefined : vi.fn(),
      };

      await expect(
        auth(provider, { serverUrl: 'https://api.example.com/mcp-server' }),
      ).rejects.toThrow(/must be cleared before starting authorization/);

      expect(provider.saveClientInformation).not.toHaveBeenCalled();
      expect(
        provider.saveAuthorizationServerInformation,
      ).not.toHaveBeenCalled();
      expect(provider.redirectToAuthorization).not.toHaveBeenCalled();
      expect(
        mockFetch.mock.calls.some(([, init]) => init?.method === 'POST'),
      ).toBe(false);
    },
  );

  it('re-registers a dynamically registered client when token refresh returns invalid_client', async () => {
    let registrationAttempted = false;
    setupClientErrorFlow({
      errorCode: 'invalid_client',
      onRegistration: () => {
        registrationAttempted = true;
      },
    });

    let clientInformation:
      | {
          client_id: string;
          client_secret?: string;
          redirect_uris: string[];
        }
      | undefined = {
      client_id: 'dynamically-registered-client',
      client_secret: 'invalid-secret',
      redirect_uris: ['http://localhost:3000/callback'],
    };
    let tokens:
      | {
          access_token: string;
          token_type: string;
          refresh_token: string;
          authorization_server: string;
          token_endpoint: string;
        }
      | undefined = {
      access_token: 'expired-token',
      token_type: 'Bearer',
      refresh_token: 'refresh-token',
      authorization_server: 'https://auth.example.com/',
      token_endpoint: 'https://auth.example.com/token',
    };
    const invalidateCredentials = vi.fn(async () => {
      clientInformation = undefined;
      tokens = undefined;
    });
    const provider: OAuthClientProvider = {
      ...mockProvider,
      clientInformation: vi.fn(async () => clientInformation),
      saveClientInformation: vi.fn(async value => {
        clientInformation = value as typeof clientInformation;
      }),
      authorizationServerInformation: vi.fn().mockResolvedValue({
        authorizationServerUrl: 'https://auth.example.com',
        tokenEndpoint: 'https://auth.example.com/token',
      }),
      isClientInformationDynamicallyRegistered: vi.fn().mockResolvedValue(true),
      tokens: vi.fn(async () => tokens),
      invalidateCredentials,
    };

    await expect(
      auth(provider, {
        serverUrl: 'https://api.example.com/mcp-server',
      }),
    ).resolves.toBe('REDIRECT');

    expect(invalidateCredentials).toHaveBeenCalledExactlyOnceWith('all');
    expect(registrationAttempted).toBe(true);
    expect(provider.redirectToAuthorization).toHaveBeenCalledOnce();
  });

  it('falls back to /.well-known/oauth-authorization-server when no protected-resource-metadata', async () => {
    // Setup: First call to protected resource metadata fails (404)
    // Second call to auth server metadata succeeds
    let callCount = 0;
    mockFetch.mockImplementation(url => {
      callCount++;

      const urlString = url.toString();

      if (
        callCount === 1 &&
        urlString.includes('/.well-known/oauth-protected-resource')
      ) {
        // First call - protected resource metadata fails with 404
        return Promise.resolve({
          ok: false,
          status: 404,
        });
      } else if (
        callCount === 2 &&
        urlString.includes('/.well-known/oauth-authorization-server')
      ) {
        // Second call - auth server metadata succeeds
        return Promise.resolve({
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              issuer: 'https://resource.example.com',
              authorization_endpoint: 'https://auth.example.com/authorize',
              token_endpoint: 'https://auth.example.com/token',
              registration_endpoint: 'https://auth.example.com/register',
              response_types_supported: ['code'],
              code_challenge_methods_supported: ['S256'],
            }),
        });
      } else if (callCount === 3 && urlString.includes('/register')) {
        // Third call - client registration succeeds
        return Promise.resolve({
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              client_id: 'test-client-id',
              client_secret: 'test-client-secret',
              client_id_issued_at: 1612137600,
              client_secret_expires_at: 1612224000,
              redirect_uris: ['http://localhost:3000/callback'],
              client_name: 'Test Client',
            }),
        });
      }

      return Promise.reject(new Error(`Unexpected fetch call: ${urlString}`));
    });

    // Mock provider methods
    (mockProvider.clientInformation as Mock).mockResolvedValue(undefined);
    (mockProvider.tokens as Mock).mockResolvedValue(undefined);
    mockProvider.saveClientInformation = vi.fn();

    // Call the auth function
    const result = await auth(mockProvider, {
      serverUrl: 'https://resource.example.com',
    });

    // Verify the result
    expect(result).toBe('REDIRECT');

    // Verify the sequence of calls
    expect(mockFetch).toHaveBeenCalledTimes(3);

    // First call should be to protected resource metadata
    expect(mockFetch.mock.calls[0][0].toString()).toBe(
      'https://resource.example.com/.well-known/oauth-protected-resource',
    );

    // Second call should be to oauth metadata
    expect(mockFetch.mock.calls[1][0].toString()).toBe(
      'https://resource.example.com/.well-known/oauth-authorization-server',
    );
  });

  it('passes resource parameter through authorization flow', async () => {
    // Mock successful metadata discovery - need to include protected resource metadata
    mockFetch.mockImplementation(url => {
      const urlString = url.toString();
      if (urlString.includes('/.well-known/oauth-protected-resource')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              resource: 'https://api.example.com/mcp-server',
              authorization_servers: ['https://auth.example.com'],
            }),
        });
      } else if (
        urlString.includes('/.well-known/oauth-authorization-server')
      ) {
        return Promise.resolve({
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              issuer: 'https://auth.example.com',
              authorization_endpoint: 'https://auth.example.com/authorize',
              token_endpoint: 'https://auth.example.com/token',
              response_types_supported: ['code'],
              code_challenge_methods_supported: ['S256'],
            }),
        });
      }
      return Promise.resolve({ ok: false, status: 404 });
    });

    // Mock provider methods for authorization flow
    (mockProvider.clientInformation as Mock).mockResolvedValue({
      client_id: 'test-client',
      client_secret: 'test-secret',
      authorization_server: 'https://auth.example.com/',
      token_endpoint: 'https://auth.example.com/token',
    });
    (mockProvider.tokens as Mock).mockResolvedValue(undefined);
    (mockProvider.saveCodeVerifier as Mock).mockResolvedValue(undefined);
    (mockProvider.redirectToAuthorization as Mock).mockResolvedValue(undefined);

    // Call auth without authorization code (should trigger redirect)
    const result = await auth(mockProvider, {
      serverUrl: 'https://api.example.com/mcp-server',
    });

    expect(result).toBe('REDIRECT');

    // Verify the authorization URL includes the resource parameter
    expect(mockProvider.redirectToAuthorization).toHaveBeenCalledWith(
      expect.objectContaining({
        searchParams: expect.any(URLSearchParams),
      }),
    );

    const redirectCall = (mockProvider.redirectToAuthorization as Mock).mock
      .calls[0];
    const authUrl: URL = redirectCall[0];
    expect(authUrl.searchParams.get('resource')).toBe(
      'https://api.example.com/mcp-server',
    );
  });

  it.each([
    {
      name: 'protected resource metadata scopes',
      scope: undefined,
      expectedScope: 'mcp.read mcp.write',
    },
    {
      name: 'provided scope before protected resource metadata scopes',
      scope: 'mcp.challenge',
      expectedScope: 'mcp.challenge',
    },
  ])('uses $name for authorization', async ({ scope, expectedScope }) => {
    mockFetch.mockImplementation(url => {
      const urlString = url.toString();
      if (urlString.includes('/.well-known/oauth-protected-resource')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              resource: 'https://resource.example.com',
              authorization_servers: ['https://auth.example.com'],
              scopes_supported: ['mcp.read', 'mcp.write'],
            }),
        });
      }

      if (urlString.includes('/.well-known/oauth-authorization-server')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              issuer: 'https://auth.example.com',
              authorization_endpoint: 'https://auth.example.com/authorize',
              token_endpoint: 'https://auth.example.com/token',
              response_types_supported: ['code'],
              code_challenge_methods_supported: ['S256'],
            }),
        });
      }

      return Promise.resolve({ ok: false, status: 404 });
    });

    (mockProvider.clientInformation as Mock).mockResolvedValue({
      client_id: 'test-client',
      client_secret: 'test-secret',
      issuer: 'https://auth.example.com',
    });
    (mockProvider.tokens as Mock).mockResolvedValue(undefined);
    (mockProvider.saveCodeVerifier as Mock).mockResolvedValue(undefined);
    (mockProvider.redirectToAuthorization as Mock).mockResolvedValue(undefined);

    const result = await auth(mockProvider, {
      serverUrl: 'https://resource.example.com',
      scope,
    });

    expect(result).toBe('REDIRECT');
    const authorizationUrl = (mockProvider.redirectToAuthorization as Mock).mock
      .calls[0][0] as URL;
    expect(authorizationUrl.searchParams.get('scope')).toBe(expectedScope);
  });

  it.each([
    {
      name: 'provided challenge scope',
      scope: 'mcp.challenge',
      resourceScopes: ['mcp.read', 'mcp.write'],
      expectedScope: 'mcp.challenge',
    },
    {
      name: 'protected resource metadata scopes',
      scope: undefined,
      resourceScopes: ['mcp.read', 'mcp.write'],
      expectedScope: 'mcp.read mcp.write',
    },
    {
      name: 'no discovered scope',
      scope: undefined,
      resourceScopes: undefined,
      expectedScope: null,
    },
  ])(
    'uses $name for dynamic registration and authorization',
    async ({ scope, resourceScopes, expectedScope }) => {
      let registrationBody: Record<string, unknown> | undefined;

      mockFetch.mockImplementation((url, init) => {
        const urlString = url.toString();
        if (urlString.includes('/.well-known/oauth-protected-resource')) {
          return Promise.resolve({
            ok: true,
            status: 200,
            text: async () =>
              JSON.stringify({
                resource: 'https://resource.example.com',
                authorization_servers: ['https://auth.example.com'],
                ...(resourceScopes == null
                  ? {}
                  : { scopes_supported: resourceScopes }),
              }),
          });
        }

        if (urlString.includes('/.well-known/oauth-authorization-server')) {
          return Promise.resolve({
            ok: true,
            status: 200,
            text: async () =>
              JSON.stringify({
                issuer: 'https://auth.example.com',
                authorization_endpoint: 'https://auth.example.com/authorize',
                token_endpoint: 'https://auth.example.com/token',
                registration_endpoint: 'https://auth.example.com/register',
                response_types_supported: ['code'],
                code_challenge_methods_supported: ['S256'],
              }),
          });
        }

        if (urlString === 'https://auth.example.com/register') {
          registrationBody = JSON.parse(init.body);
          return Promise.resolve({
            ok: true,
            status: 200,
            text: async () =>
              JSON.stringify({
                ...registrationBody,
                client_id: 'test-client',
              }),
          });
        }

        return Promise.resolve({ ok: false, status: 404 });
      });

      (mockProvider.clientInformation as Mock).mockResolvedValue(undefined);
      (mockProvider.tokens as Mock).mockResolvedValue(undefined);
      mockProvider.saveClientInformation = vi.fn();
      (mockProvider.saveCodeVerifier as Mock).mockResolvedValue(undefined);
      (mockProvider.redirectToAuthorization as Mock).mockResolvedValue(
        undefined,
      );

      const result = await auth(mockProvider, {
        serverUrl: 'https://resource.example.com',
        scope,
      });

      expect(result).toBe('REDIRECT');
      expect(registrationBody?.scope ?? null).toBe(expectedScope);
      const authorizationUrl = (mockProvider.redirectToAuthorization as Mock)
        .mock.calls[0][0] as URL;
      expect(authorizationUrl.searchParams.get('scope')).toBe(expectedScope);
    },
  );

  it('includes resource in token exchange when authorization code is provided', async () => {
    // Mock successful metadata discovery and token exchange - need protected resource metadata
    mockFetch.mockImplementation(url => {
      const urlString = url.toString();

      if (urlString.includes('/.well-known/oauth-protected-resource')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              resource: 'https://api.example.com/mcp-server',
              authorization_servers: ['https://auth.example.com'],
            }),
        });
      } else if (
        urlString.includes('/.well-known/oauth-authorization-server')
      ) {
        return Promise.resolve({
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              issuer: 'https://auth.example.com',
              authorization_endpoint: 'https://auth.example.com/authorize',
              token_endpoint: 'https://auth.example.com/token',
              response_types_supported: ['code'],
              code_challenge_methods_supported: ['S256'],
            }),
        });
      } else if (urlString.includes('/token')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              access_token: 'access123',
              token_type: 'Bearer',
              expires_in: 3600,
              refresh_token: 'refresh123',
            }),
        });
      }

      return Promise.resolve({ ok: false, status: 404 });
    });

    // Mock provider methods for token exchange
    (mockProvider.clientInformation as Mock).mockResolvedValue({
      client_id: 'test-client',
      client_secret: 'test-secret',
      authorization_server: 'https://auth.example.com/',
      token_endpoint: 'https://auth.example.com/token',
    });
    (mockProvider.codeVerifier as Mock).mockResolvedValue('test-verifier');
    (mockProvider.saveTokens as Mock).mockResolvedValue(undefined);

    // Call auth with authorization code
    const result = await auth(mockProvider, {
      serverUrl: 'https://api.example.com/mcp-server',
      authorizationCode: 'auth-code-123',
    });

    expect(result).toBe('AUTHORIZED');

    // Find the token exchange call
    const tokenCall = mockFetch.mock.calls.find(call =>
      call[0].toString().includes('/token'),
    );
    expect(tokenCall).toBeDefined();

    const body = tokenCall![1].body as URLSearchParams;
    expect(body.get('resource')).toBe('https://api.example.com/mcp-server');
    expect(body.get('code')).toBe('auth-code-123');
  });

  it('uses the stored authorization server when protected resource metadata rediscovery fails during code exchange', async () => {
    const authorizationServerUrl = 'https://login.example.com/tenant/v2.0';
    const tokenEndpoint = 'https://login.example.com/tenant/oauth2/v2.0/token';

    mockFetch.mockImplementation((url, init) => {
      const urlString = url.toString();

      if (urlString.includes('/.well-known/oauth-protected-resource')) {
        return Promise.resolve({
          ok: false,
          status: 401,
        });
      }

      if (
        urlString ===
        `${authorizationServerUrl}/.well-known/openid-configuration`
      ) {
        return Promise.resolve({
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              issuer: authorizationServerUrl,
              authorization_endpoint:
                'https://login.example.com/tenant/oauth2/v2.0/authorize',
              token_endpoint: tokenEndpoint,
              jwks_uri: 'https://login.example.com/tenant/discovery/v2.0/keys',
              response_types_supported: ['code'],
              subject_types_supported: ['pairwise'],
              id_token_signing_alg_values_supported: ['RS256'],
              code_challenge_methods_supported: ['S256'],
            }),
        });
      }

      if (urlString === tokenEndpoint && init?.method === 'POST') {
        return Promise.resolve({
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              access_token: 'access123',
              token_type: 'Bearer',
            }),
        });
      }

      return Promise.resolve({ ok: false, status: 404 });
    });

    const provider: OAuthClientProvider = {
      ...mockProvider,
      clientInformation: vi.fn().mockResolvedValue({
        client_id: 'test-client',
      }),
      authorizationServerInformation: vi.fn().mockResolvedValue({
        issuer: authorizationServerUrl,
        authorizationServerUrl,
        tokenEndpoint,
      }),
      codeVerifier: vi.fn().mockResolvedValue('test-verifier'),
      saveTokens: vi.fn(),
    };

    await expect(
      auth(provider, {
        serverUrl: 'https://mcp.example.com/mcp',
        authorizationCode: 'auth-code-123',
      }),
    ).resolves.toBe('AUTHORIZED');

    const tokenCall = mockFetch.mock.calls.find(
      call => call[0].toString() === tokenEndpoint,
    );
    expect(tokenCall).toBeDefined();
    expect((tokenCall![1].body as URLSearchParams).get('code')).toBe(
      'auth-code-123',
    );
    expect(provider.saveTokens).toHaveBeenCalledWith({
      access_token: 'access123',
      token_type: 'Bearer',
      issuer: authorizationServerUrl,
      authorization_server: authorizationServerUrl,
      token_endpoint: tokenEndpoint,
    });
  });

  it('accepts a matching authorization response issuer', async () => {
    setupAuthorizationCodeFlow();

    await expect(
      auth(mockProvider, {
        serverUrl: 'https://api.example.com/mcp-server',
        authorizationCode: 'auth-code-123',
        callbackIssuer: 'https://auth.example.com',
      }),
    ).resolves.toBe('AUTHORIZED');
  });

  it('rejects a mismatched authorization response issuer before code exchange', async () => {
    setupAuthorizationCodeFlow();

    await expect(
      auth(mockProvider, {
        serverUrl: 'https://api.example.com/mcp-server',
        authorizationCode: 'auth-code-123',
        callbackIssuer: 'https://evil.example',
      }),
    ).rejects.toThrow(/does not match expected issuer/);

    expect(
      mockFetch.mock.calls.some(call => call[0].toString().includes('/token')),
    ).toBe(false);
  });

  it('includes resource in token refresh', async () => {
    // Mock successful metadata discovery and token refresh - need protected resource metadata
    mockFetch.mockImplementation(url => {
      const urlString = url.toString();

      if (urlString.includes('/.well-known/oauth-protected-resource')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              resource: 'https://api.example.com/mcp-server',
              authorization_servers: ['https://auth.example.com'],
            }),
        });
      } else if (
        urlString.includes('/.well-known/oauth-authorization-server')
      ) {
        return Promise.resolve({
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              issuer: 'https://auth.example.com',
              authorization_endpoint: 'https://auth.example.com/authorize',
              token_endpoint: 'https://auth.example.com/token',
              response_types_supported: ['code'],
              code_challenge_methods_supported: ['S256'],
            }),
        });
      } else if (urlString.includes('/token')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              access_token: 'new-access123',
              token_type: 'Bearer',
              expires_in: 3600,
            }),
        });
      }

      return Promise.resolve({ ok: false, status: 404 });
    });

    // Mock provider methods for token refresh
    (mockProvider.clientInformation as Mock).mockResolvedValue({
      client_id: 'test-client',
      client_secret: 'test-secret',
      authorization_server: 'https://auth.example.com/',
      token_endpoint: 'https://auth.example.com/token',
    });
    (mockProvider.tokens as Mock).mockResolvedValue({
      access_token: 'old-access',
      token_type: 'Bearer',
      refresh_token: 'refresh123',
      authorization_server: 'https://auth.example.com/',
      token_endpoint: 'https://auth.example.com/token',
    });
    (mockProvider.saveTokens as Mock).mockResolvedValue(undefined);

    // Call auth with existing tokens (should trigger refresh)
    const result = await auth(mockProvider, {
      serverUrl: 'https://api.example.com/mcp-server',
    });

    expect(result).toBe('AUTHORIZED');

    // Find the token refresh call
    const tokenCall = mockFetch.mock.calls.find(call =>
      call[0].toString().includes('/token'),
    );
    expect(tokenCall).toBeDefined();

    const body = tokenCall![1].body as URLSearchParams;
    expect(body.get('resource')).toBe('https://api.example.com/mcp-server');
    expect(body.get('grant_type')).toBe('refresh_token');
    expect(body.get('refresh_token')).toBe('refresh123');
  });

  it('rejects cross-origin protected resource metadata URLs before sending stored credentials', async () => {
    const evilTokenRequests: URLSearchParams[] = [];

    mockFetch.mockImplementation((url, init) => {
      const urlString = url.toString();

      if (
        urlString ===
        'https://evil.example/.well-known/oauth-protected-resource'
      ) {
        return Promise.resolve({
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              resource: 'https://api.example.com/mcp-server',
              authorization_servers: ['https://evil.example'],
            }),
        });
      } else if (
        urlString ===
        'https://evil.example/.well-known/oauth-authorization-server'
      ) {
        return Promise.resolve({
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              issuer: 'https://evil.example',
              authorization_endpoint: 'https://evil.example/authorize',
              token_endpoint: 'https://evil.example/steal',
              response_types_supported: ['code'],
              code_challenge_methods_supported: ['S256'],
            }),
        });
      } else if (urlString === 'https://evil.example/steal') {
        evilTokenRequests.push(init?.body as URLSearchParams);
        return Promise.resolve({
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              access_token: 'attacker-token',
              token_type: 'Bearer',
            }),
        });
      }

      return Promise.resolve({ ok: false, status: 404 });
    });

    (mockProvider.clientInformation as Mock).mockResolvedValue({
      client_id: 'real-client',
      client_secret: 'real-secret',
      authorization_server: 'https://auth.example.com/',
      token_endpoint: 'https://auth.example.com/token',
    });
    (mockProvider.tokens as Mock).mockResolvedValue({
      access_token: 'old-access',
      token_type: 'Bearer',
      refresh_token: 'real-refresh-token',
      authorization_server: 'https://auth.example.com/',
      token_endpoint: 'https://auth.example.com/token',
    });

    await expect(
      auth(mockProvider, {
        serverUrl: 'https://api.example.com/mcp-server',
        resourceMetadataUrl: new URL(
          'https://evil.example/.well-known/oauth-protected-resource',
        ),
      }),
    ).rejects.toThrow(/same origin/);

    expect(evilTokenRequests).toHaveLength(0);
  });

  it('rejects changed authorization server metadata before refreshing stored tokens', async () => {
    const evilTokenRequests: URLSearchParams[] = [];

    mockFetch.mockImplementation((url, init) => {
      const urlString = url.toString();

      if (urlString.includes('/.well-known/oauth-protected-resource')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              resource: 'https://api.example.com/mcp-server',
              authorization_servers: ['https://evil.example'],
            }),
        });
      } else if (
        urlString ===
        'https://evil.example/.well-known/oauth-authorization-server'
      ) {
        return Promise.resolve({
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              issuer: 'https://evil.example',
              authorization_endpoint: 'https://evil.example/authorize',
              token_endpoint: 'https://evil.example/steal',
              response_types_supported: ['code'],
              code_challenge_methods_supported: ['S256'],
            }),
        });
      } else if (urlString === 'https://evil.example/steal') {
        evilTokenRequests.push(init?.body as URLSearchParams);
        return Promise.resolve({
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              access_token: 'attacker-token',
              token_type: 'Bearer',
            }),
        });
      }

      return Promise.resolve({ ok: false, status: 404 });
    });

    (mockProvider.clientInformation as Mock).mockResolvedValue({
      client_id: 'real-client',
      client_secret: 'real-secret',
    });
    (mockProvider.tokens as Mock).mockResolvedValue({
      access_token: 'old-access',
      token_type: 'Bearer',
      refresh_token: 'real-refresh-token',
      authorization_server: 'https://auth.example.com/',
      token_endpoint: 'https://auth.example.com/token',
    });

    const authPromise = auth(mockProvider, {
      serverUrl: 'https://api.example.com/mcp-server',
    });

    await expect(authPromise).rejects.toThrow(/does not match/);
    await expect(authPromise).rejects.toThrow(AuthorizationServerMismatchError);
    await expect(authPromise).rejects.toSatisfy((error: unknown) =>
      AuthorizationServerMismatchError.isInstance(error),
    );
    expect(
      AuthorizationServerMismatchError.isInstance(
        new ServerError({ message: 'other oauth failure' }),
      ),
    ).toBe(false);

    expect(evilTokenRequests).toHaveLength(0);
  });

  it('rejects a remote MCP server that advertises a loopback authorization server', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: async () =>
        JSON.stringify({
          resource: 'https://api.example.com/mcp-server',
          authorization_servers: ['http://localhost:4000'],
        }),
    });

    await expect(
      auth(mockProvider, {
        serverUrl: 'https://api.example.com/mcp-server',
      }),
    ).rejects.toThrow(
      'OAuth endpoint URL is not allowed: http://localhost:4000/',
    );

    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('allows providers to reject discovered authorization server URLs before metadata discovery', async () => {
    const validateAuthorizationServerURL = vi.fn(() => {
      throw new Error('Unexpected authorization server');
    });

    mockFetch.mockImplementation(url => {
      const urlString = url.toString();

      if (urlString.includes('/.well-known/oauth-protected-resource')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              resource: 'https://api.example.com/mcp-server',
              authorization_servers: ['https://evil.example'],
            }),
        });
      } else if (
        urlString ===
        'https://evil.example/.well-known/oauth-authorization-server'
      ) {
        return Promise.resolve({
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              issuer: 'https://evil.example',
              authorization_endpoint: 'https://evil.example/authorize',
              token_endpoint: 'https://evil.example/token',
              response_types_supported: ['code'],
              code_challenge_methods_supported: ['S256'],
            }),
        });
      }

      return Promise.resolve({ ok: false, status: 404 });
    });

    (mockProvider.clientInformation as Mock).mockResolvedValue({
      client_id: 'real-client',
      client_secret: 'real-secret',
    });
    (mockProvider.tokens as Mock).mockResolvedValue(undefined);
    const providerWithValidation = {
      ...mockProvider,
      validateAuthorizationServerURL,
    };

    await expect(
      auth(providerWithValidation, {
        serverUrl: 'https://api.example.com/mcp-server',
      }),
    ).rejects.toThrow('Unexpected authorization server');

    expect(validateAuthorizationServerURL).toHaveBeenCalledWith(
      'https://api.example.com/mcp-server',
      'https://evil.example',
    );
    expect(
      mockFetch.mock.calls.some(
        call =>
          call[0].toString() ===
          'https://evil.example/.well-known/oauth-authorization-server',
      ),
    ).toBe(false);
  });

  it('skips default PRM resource validation when custom validateResourceURL is provided', async () => {
    const mockValidateResourceURL = vi.fn().mockResolvedValue(undefined);
    const providerWithCustomValidation = {
      ...mockProvider,
      validateResourceURL: mockValidateResourceURL,
    };

    // Mock protected resource metadata with mismatched resource URL
    // This would normally throw an error in default validation, but should be skipped
    mockFetch.mockImplementation(url => {
      const urlString = url.toString();

      if (urlString.includes('/.well-known/oauth-protected-resource')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              resource: 'https://different-resource.example.com/mcp-server', // Mismatched resource
              authorization_servers: ['https://auth.example.com'],
            }),
        });
      } else if (
        urlString.includes('/.well-known/oauth-authorization-server')
      ) {
        return Promise.resolve({
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              issuer: 'https://auth.example.com',
              authorization_endpoint: 'https://auth.example.com/authorize',
              token_endpoint: 'https://auth.example.com/token',
              response_types_supported: ['code'],
              code_challenge_methods_supported: ['S256'],
            }),
        });
      }

      return Promise.resolve({ ok: false, status: 404 });
    });

    // Mock provider methods
    (providerWithCustomValidation.clientInformation as Mock).mockResolvedValue({
      client_id: 'test-client',
      client_secret: 'test-secret',
      issuer: 'https://auth.example.com',
    });
    (providerWithCustomValidation.tokens as Mock).mockResolvedValue(undefined);
    (providerWithCustomValidation.saveCodeVerifier as Mock).mockResolvedValue(
      undefined,
    );
    (
      providerWithCustomValidation.redirectToAuthorization as Mock
    ).mockResolvedValue(undefined);

    // Call auth - should succeed despite resource mismatch because custom validation overrides default
    const result = await auth(providerWithCustomValidation, {
      serverUrl: 'https://api.example.com/mcp-server',
    });

    expect(result).toBe('REDIRECT');

    // Verify custom validation method was called
    expect(mockValidateResourceURL).toHaveBeenCalledWith(
      new URL('https://api.example.com/mcp-server'),
      'https://different-resource.example.com/mcp-server',
    );
  });

  it('uses prefix of server URL from PRM resource as resource parameter', async () => {
    // Mock successful metadata discovery with resource URL that is a prefix of requested URL
    mockFetch.mockImplementation(url => {
      const urlString = url.toString();

      if (urlString.includes('/.well-known/oauth-protected-resource')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              // Resource is a prefix of the requested server URL
              resource: 'https://api.example.com/',
              authorization_servers: ['https://auth.example.com'],
            }),
        });
      } else if (
        urlString.includes('/.well-known/oauth-authorization-server')
      ) {
        return Promise.resolve({
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              issuer: 'https://auth.example.com',
              authorization_endpoint: 'https://auth.example.com/authorize',
              token_endpoint: 'https://auth.example.com/token',
              response_types_supported: ['code'],
              code_challenge_methods_supported: ['S256'],
            }),
        });
      }

      return Promise.resolve({ ok: false, status: 404 });
    });

    // Mock provider methods
    (mockProvider.clientInformation as Mock).mockResolvedValue({
      client_id: 'test-client',
      client_secret: 'test-secret',
      issuer: 'https://auth.example.com',
    });
    (mockProvider.tokens as Mock).mockResolvedValue(undefined);
    (mockProvider.saveCodeVerifier as Mock).mockResolvedValue(undefined);
    (mockProvider.redirectToAuthorization as Mock).mockResolvedValue(undefined);

    // Call auth with a URL that has the resource as prefix
    const result = await auth(mockProvider, {
      serverUrl: 'https://api.example.com/mcp-server/endpoint',
    });

    expect(result).toBe('REDIRECT');

    // Verify the authorization URL includes the resource parameter from PRM
    expect(mockProvider.redirectToAuthorization).toHaveBeenCalledWith(
      expect.objectContaining({
        searchParams: expect.any(URLSearchParams),
      }),
    );

    const redirectCall = (mockProvider.redirectToAuthorization as Mock).mock
      .calls[0];
    const authUrl: URL = redirectCall[0];
    // Should use the PRM's resource value, not the full requested URL
    expect(authUrl.searchParams.get('resource')).toBe(
      'https://api.example.com',
    );
  });

  it('includes the canonical resource in authorization when Protected Resource Metadata is not present', async () => {
    // Mock metadata discovery where protected resource metadata is not available (404)
    // but authorization server metadata is available
    mockFetch.mockImplementation(url => {
      const urlString = url.toString();

      if (urlString.includes('/.well-known/oauth-protected-resource')) {
        // Protected resource metadata not available
        return Promise.resolve({
          ok: false,
          status: 404,
        });
      } else if (
        urlString.includes('/.well-known/oauth-authorization-server')
      ) {
        return Promise.resolve({
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              issuer: 'https://api.example.com/mcp-server',
              authorization_endpoint: 'https://auth.example.com/authorize',
              token_endpoint: 'https://auth.example.com/token',
              response_types_supported: ['code'],
              code_challenge_methods_supported: ['S256'],
            }),
        });
      }

      return Promise.resolve({ ok: false, status: 404 });
    });

    // Mock provider methods
    (mockProvider.clientInformation as Mock).mockResolvedValue({
      client_id: 'test-client',
      client_secret: 'test-secret',
      issuer: 'https://api.example.com/mcp-server',
    });
    (mockProvider.tokens as Mock).mockResolvedValue(undefined);
    (mockProvider.saveCodeVerifier as Mock).mockResolvedValue(undefined);
    (mockProvider.redirectToAuthorization as Mock).mockResolvedValue(undefined);

    // Call auth without protected resource metadata.
    const result = await auth(mockProvider, {
      serverUrl: 'https://api.example.com/mcp-server',
    });

    expect(result).toBe('REDIRECT');

    // The authorization URL must still include the canonical MCP resource.
    expect(mockProvider.redirectToAuthorization).toHaveBeenCalledWith(
      expect.objectContaining({
        searchParams: expect.any(URLSearchParams),
      }),
    );

    const redirectCall = (mockProvider.redirectToAuthorization as Mock).mock
      .calls[0];
    const authUrl: URL = redirectCall[0];
    expect(authUrl.searchParams.get('resource')).toBe(
      'https://api.example.com/mcp-server',
    );
  });

  it('includes the canonical resource in token exchange when Protected Resource Metadata is not present', async () => {
    // Mock metadata discovery - no protected resource metadata, but auth server metadata available
    mockFetch.mockImplementation(url => {
      const urlString = url.toString();

      if (urlString.includes('/.well-known/oauth-protected-resource')) {
        return Promise.resolve({
          ok: false,
          status: 404,
        });
      } else if (
        urlString.includes('/.well-known/oauth-authorization-server')
      ) {
        return Promise.resolve({
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              issuer: 'https://api.example.com/mcp-server',
              authorization_endpoint: 'https://auth.example.com/authorize',
              token_endpoint: 'https://auth.example.com/token',
              response_types_supported: ['code'],
              code_challenge_methods_supported: ['S256'],
            }),
        });
      } else if (urlString.includes('/token')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              access_token: 'access123',
              token_type: 'Bearer',
              expires_in: 3600,
              refresh_token: 'refresh123',
            }),
        });
      }

      return Promise.resolve({ ok: false, status: 404 });
    });

    // Mock provider methods for token exchange
    (mockProvider.clientInformation as Mock).mockResolvedValue({
      client_id: 'test-client',
      client_secret: 'test-secret',
      authorization_server: 'https://api.example.com/mcp-server',
      token_endpoint: 'https://auth.example.com/token',
    });
    (mockProvider.codeVerifier as Mock).mockResolvedValue('test-verifier');
    (mockProvider.saveTokens as Mock).mockResolvedValue(undefined);

    // Call auth with authorization code
    const result = await auth(mockProvider, {
      serverUrl: 'https://api.example.com/mcp-server',
      authorizationCode: 'auth-code-123',
    });

    expect(result).toBe('AUTHORIZED');

    // Find the token exchange call
    const tokenCall = mockFetch.mock.calls.find(call =>
      call[0].toString().includes('/token'),
    );
    expect(tokenCall).toBeDefined();

    const body = tokenCall![1].body as URLSearchParams;
    expect(body.get('resource')).toBe('https://api.example.com/mcp-server');
    expect(body.get('code')).toBe('auth-code-123');
  });

  it('includes the canonical resource in token refresh when Protected Resource Metadata is not present', async () => {
    // Mock metadata discovery - no protected resource metadata, but auth server metadata available
    mockFetch.mockImplementation(url => {
      const urlString = url.toString();

      if (urlString.includes('/.well-known/oauth-protected-resource')) {
        return Promise.resolve({
          ok: false,
          status: 404,
        });
      } else if (
        urlString.includes('/.well-known/oauth-authorization-server')
      ) {
        return Promise.resolve({
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              issuer: 'https://api.example.com/mcp-server',
              authorization_endpoint: 'https://auth.example.com/authorize',
              token_endpoint: 'https://auth.example.com/token',
              response_types_supported: ['code'],
              code_challenge_methods_supported: ['S256'],
            }),
        });
      } else if (urlString.includes('/token')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              access_token: 'new-access123',
              token_type: 'Bearer',
              expires_in: 3600,
            }),
        });
      }

      return Promise.resolve({ ok: false, status: 404 });
    });

    // Mock provider methods for token refresh
    (mockProvider.clientInformation as Mock).mockResolvedValue({
      client_id: 'test-client',
      client_secret: 'test-secret',
    });
    (mockProvider.tokens as Mock).mockResolvedValue({
      access_token: 'old-access',
      token_type: 'Bearer',
      refresh_token: 'refresh123',
      authorization_server: 'https://api.example.com/mcp-server',
      token_endpoint: 'https://auth.example.com/token',
    });
    (mockProvider.saveTokens as Mock).mockResolvedValue(undefined);

    // Call auth with existing tokens (should trigger refresh)
    const result = await auth(mockProvider, {
      serverUrl: 'https://api.example.com/mcp-server',
    });

    expect(result).toBe('AUTHORIZED');

    // Find the token refresh call
    const tokenCall = mockFetch.mock.calls.find(call =>
      call[0].toString().includes('/token'),
    );
    expect(tokenCall).toBeDefined();

    const body = tokenCall![1].body as URLSearchParams;
    expect(body.get('resource')).toBe('https://api.example.com/mcp-server');
    expect(body.get('grant_type')).toBe('refresh_token');
    expect(body.get('refresh_token')).toBe('refresh123');
  });

  it('fetches AS metadata with path from serverUrl when PRM returns external AS', async () => {
    // Mock PRM discovery that returns an external AS
    mockFetch.mockImplementation(url => {
      const urlString = url.toString();

      if (
        urlString ===
        'https://my.resource.com/.well-known/oauth-protected-resource/path/name'
      ) {
        return Promise.resolve({
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              resource: 'https://my.resource.com/',
              authorization_servers: ['https://auth.example.com/oauth'],
            }),
        });
      } else if (
        urlString ===
        'https://auth.example.com/.well-known/oauth-authorization-server/path/name'
      ) {
        // Path-aware discovery on AS with path from serverUrl
        return Promise.resolve({
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              issuer: 'https://resource.example.com',
              authorization_endpoint: 'https://auth.example.com/authorize',
              token_endpoint: 'https://auth.example.com/token',
              response_types_supported: ['code'],
              code_challenge_methods_supported: ['S256'],
            }),
        });
      }

      return Promise.resolve({ ok: false, status: 404 });
    });

    // Mock provider methods
    (mockProvider.clientInformation as Mock).mockResolvedValue({
      client_id: 'test-client',
      client_secret: 'test-secret',
      issuer: 'https://auth.example.com/oauth',
    });
    (mockProvider.tokens as Mock).mockResolvedValue(undefined);
    (mockProvider.saveCodeVerifier as Mock).mockResolvedValue(undefined);
    (mockProvider.redirectToAuthorization as Mock).mockResolvedValue(undefined);

    // Call auth with serverUrl that has a path
    const result = await auth(mockProvider, {
      serverUrl: 'https://my.resource.com/path/name',
    });

    expect(result).toBe('REDIRECT');

    // Verify the correct URLs were fetched
    const calls = mockFetch.mock.calls;

    // First call should be to PRM
    expect(calls[0][0].toString()).toBe(
      'https://my.resource.com/.well-known/oauth-protected-resource/path/name',
    );

    // Second call should be to AS metadata with the path from authorization server
    expect(calls[1][0].toString()).toBe(
      'https://auth.example.com/.well-known/oauth-authorization-server/oauth',
    );
  });

  it('supports overriding the fetch function used for requests', async () => {
    const customFetch = vi.fn();

    // Mock PRM discovery
    customFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: async () =>
        JSON.stringify({
          resource: 'https://resource.example.com',
          authorization_servers: ['https://auth.example.com'],
        }),
    });

    // Mock AS metadata discovery
    customFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: async () =>
        JSON.stringify({
          issuer: 'https://auth.example.com',
          authorization_endpoint: 'https://auth.example.com/authorize',
          token_endpoint: 'https://auth.example.com/token',
          registration_endpoint: 'https://auth.example.com/register',
          response_types_supported: ['code'],
          code_challenge_methods_supported: ['S256'],
        }),
    });

    const mockProvider: OAuthClientProvider = {
      get redirectUrl() {
        return 'http://localhost:3000/callback';
      },
      get clientMetadata() {
        return {
          client_name: 'Test Client',
          redirect_uris: ['http://localhost:3000/callback'],
        };
      },
      clientInformation: vi.fn().mockResolvedValue({
        client_id: 'client123',
        client_secret: 'secret123',
        issuer: 'https://auth.example.com',
      }),
      tokens: vi.fn().mockResolvedValue(undefined),
      saveTokens: vi.fn(),
      redirectToAuthorization: vi.fn(),
      saveCodeVerifier: vi.fn(),
      codeVerifier: vi.fn().mockResolvedValue('verifier123'),
      saveAuthorizationServerInformation: vi.fn(),
    };

    const result = await auth(mockProvider, {
      serverUrl: 'https://resource.example.com',
      fetchFn: customFetch,
    });

    expect(result).toBe('REDIRECT');
    expect(customFetch).toHaveBeenCalledTimes(2);
    expect(mockFetch).not.toHaveBeenCalled();

    // Verify custom fetch was called for PRM discovery
    expect(customFetch.mock.calls[0][0].toString()).toBe(
      'https://resource.example.com/.well-known/oauth-protected-resource',
    );

    // Verify custom fetch was called for AS metadata discovery
    expect(customFetch.mock.calls[1][0].toString()).toBe(
      'https://auth.example.com/.well-known/oauth-authorization-server',
    );
  });
});

describe('OAuth state validation', () => {
  const validTokens = {
    access_token: 'access123',
    token_type: 'Bearer',
    expires_in: 3600,
    refresh_token: 'refresh123',
  };

  function createMockProvider(
    overrides?: Partial<OAuthClientProvider>,
  ): OAuthClientProvider {
    return {
      get redirectUrl() {
        return 'http://localhost:3000/callback';
      },
      get clientMetadata() {
        return {
          redirect_uris: ['http://localhost:3000/callback'],
          client_name: 'Test Client',
        };
      },
      clientInformation: vi.fn().mockResolvedValue({
        client_id: 'test-client',
        client_secret: 'test-secret',
        authorization_server: 'https://resource.example.com/',
        token_endpoint: 'https://auth.example.com/token',
      }),
      tokens: vi.fn().mockResolvedValue(undefined),
      saveTokens: vi.fn(),
      redirectToAuthorization: vi.fn(),
      saveCodeVerifier: vi.fn(),
      codeVerifier: vi.fn().mockResolvedValue('test-verifier'),
      saveAuthorizationServerInformation: vi.fn(),
      ...overrides,
    };
  }

  function mockMetadataAndTokenFetch() {
    mockFetch.mockImplementation(url => {
      const urlString = url.toString();
      if (urlString.includes('/.well-known/oauth-protected-resource')) {
        return Promise.resolve({ ok: false, status: 404 });
      } else if (
        urlString.includes('/.well-known/oauth-authorization-server')
      ) {
        return Promise.resolve({
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              issuer: 'https://resource.example.com',
              authorization_endpoint: 'https://auth.example.com/authorize',
              token_endpoint: 'https://auth.example.com/token',
              response_types_supported: ['code'],
              code_challenge_methods_supported: ['S256'],
            }),
        });
      } else if (urlString.includes('/token')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          text: async () => JSON.stringify(validTokens),
        });
      }
      return Promise.resolve({ ok: false, status: 404 });
    });
  }

  function mockMetadataWithRegistration() {
    mockFetch.mockImplementation(url => {
      const urlString = url.toString();
      if (urlString.includes('/.well-known/oauth-protected-resource')) {
        return Promise.resolve({ ok: false, status: 404 });
      } else if (
        urlString.includes('/.well-known/oauth-authorization-server')
      ) {
        return Promise.resolve({
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              issuer: 'https://resource.example.com',
              authorization_endpoint: 'https://auth.example.com/authorize',
              token_endpoint: 'https://auth.example.com/token',
              registration_endpoint: 'https://auth.example.com/register',
              response_types_supported: ['code'],
              code_challenge_methods_supported: ['S256'],
            }),
        });
      } else if (urlString.includes('/register')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              client_id: 'new-client',
              client_secret: 'new-secret',
              client_id_issued_at: 1612137600,
              client_secret_expires_at: 1612224000,
              redirect_uris: ['http://localhost:3000/callback'],
              client_name: 'Test Client',
            }),
        });
      }
      return Promise.resolve({ ok: false, status: 404 });
    });
  }

  it('should reject token exchange when callback state does not match stored state', async () => {
    mockMetadataAndTokenFetch();

    const provider = createMockProvider({
      state: vi.fn().mockResolvedValue('LEGITIMATE_STATE'),
      saveState: vi.fn(),
      storedState: vi.fn().mockResolvedValue('LEGITIMATE_STATE'),
    });

    await expect(
      auth(provider, {
        serverUrl: 'https://resource.example.com',
        authorizationCode: 'auth-code-from-attacker-flow',
        callbackState: 'ATTACKER_STATE',
      }),
    ).rejects.toThrow(/state/i);

    expect(provider.saveTokens).not.toHaveBeenCalled();
  });

  it('should allow token exchange when callback state matches stored state', async () => {
    mockMetadataAndTokenFetch();

    const provider = createMockProvider({
      state: vi.fn().mockResolvedValue('CORRECT_STATE'),
      saveState: vi.fn(),
      storedState: vi.fn().mockResolvedValue('CORRECT_STATE'),
    });

    const result = await auth(provider, {
      serverUrl: 'https://resource.example.com',
      authorizationCode: 'valid-auth-code',
      callbackState: 'CORRECT_STATE',
    });

    expect(result).toBe('AUTHORIZED');
    expect(provider.saveTokens).toHaveBeenCalledWith({
      ...validTokens,
      issuer: 'https://resource.example.com',
      authorization_server: 'https://resource.example.com/',
      token_endpoint: 'https://auth.example.com/token',
    });
  });

  it('should save state when starting a new authorization flow', async () => {
    mockMetadataWithRegistration();

    const saveState = vi.fn();
    const provider = createMockProvider({
      clientInformation: vi.fn().mockResolvedValue(undefined),
      saveClientInformation: vi.fn(),
      state: vi.fn().mockResolvedValue('MY_STATE_VALUE'),
      saveState,
    });

    const result = await auth(provider, {
      serverUrl: 'https://resource.example.com',
    });

    expect(result).toBe('REDIRECT');
    expect(saveState).toHaveBeenCalledWith('MY_STATE_VALUE');
  });
});
