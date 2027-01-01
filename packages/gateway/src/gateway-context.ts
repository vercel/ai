import { LoadAPIKeyError } from '@ai-sdk/provider';
import {
  loadOptionalSetting,
  resolve,
  withoutTrailingSlash,
  withUserAgentSuffix,
} from '@ai-sdk/provider-utils';
import { GatewayAuthenticationError } from './errors/gateway-authentication-error';
import {
  GATEWAY_AUTH_METHOD_HEADER,
  VERCEL_AI_GATEWAY_TEAM_HEADER,
  VERCEL_OIDC_TOKEN_HEADER,
} from './gateway-headers';
import type {
  GatewayProvider,
  GatewayProviderSettings,
} from './gateway-provider';
import {
  getVercelOidcToken,
  getVercelRequestId,
  getVercelRuntimeOidcToken,
} from './vercel-environment';
import { VERSION } from './version';

const AI_GATEWAY_PROTOCOL_VERSION = '0.0.1';
const DEFAULT_GATEWAY_ORIGIN = 'https://ai-gateway.vercel.sh';
const DEFAULT_GATEWAY_BASE_URL = `${DEFAULT_GATEWAY_ORIGIN}/v4/ai`;

function isDefaultGatewayOrigin(baseURL: string): boolean {
  try {
    return new URL(baseURL).origin === DEFAULT_GATEWAY_ORIGIN;
  } catch {
    return false;
  }
}

/**
 * Auth and request configuration shared by `createGateway` and the
 * per-model-type fallbacks in `@ai-sdk/gateway/internal`.
 */
export function createGatewayContext(options: GatewayProviderSettings) {
  const baseURL =
    withoutTrailingSlash(options.baseURL) ?? DEFAULT_GATEWAY_BASE_URL;
  const attachVercelOidcHeader = isDefaultGatewayOrigin(baseURL);

  const createAuthHeaders = (auth: {
    token: string;
    authMethod: 'api-key' | 'oidc';
  }) => {
    const oidcToken = attachVercelOidcHeader
      ? auth.authMethod === 'oidc'
        ? auth.token
        : getVercelRuntimeOidcToken()
      : undefined;

    return withUserAgentSuffix(
      {
        Authorization: `Bearer ${auth.token}`,
        'ai-gateway-protocol-version': AI_GATEWAY_PROTOCOL_VERSION,
        [GATEWAY_AUTH_METHOD_HEADER]: auth.authMethod,
        ...(oidcToken != null ? { [VERCEL_OIDC_TOKEN_HEADER]: oidcToken } : {}),
        ...(options.teamIdOrSlug != null
          ? { [VERCEL_AI_GATEWAY_TEAM_HEADER]: options.teamIdOrSlug }
          : {}),
        ...options.headers,
      },
      `ai-sdk-gateway/${VERSION}`,
    );
  };

  const getHeaders = async (
    onResolved?: (headers: Record<string, string | undefined>) => void,
  ) => {
    try {
      const headers = createAuthHeaders(await getGatewayAuthToken(options));
      onResolved?.(headers);
      return headers;
    } catch (error) {
      throw GatewayAuthenticationError.createContextualError({
        apiKeyProvided: false,
        oidcTokenProvided: false,
        statusCode: 401,
        cause: error,
      });
    }
  };

  const createO11yHeaders = () => {
    const deploymentId = loadOptionalSetting({
      settingValue: undefined,
      environmentVariableName: 'VERCEL_DEPLOYMENT_ID',
    });
    const environment = loadOptionalSetting({
      settingValue: undefined,
      environmentVariableName: 'VERCEL_ENV',
    });
    const region = loadOptionalSetting({
      settingValue: undefined,
      environmentVariableName: 'VERCEL_REGION',
    });
    const projectId = loadOptionalSetting({
      settingValue: undefined,
      environmentVariableName: 'VERCEL_PROJECT_ID',
    });

    return async () => {
      const requestId = await getVercelRequestId();
      return {
        ...(deploymentId && { 'ai-o11y-deployment-id': deploymentId }),
        ...(environment && { 'ai-o11y-environment': environment }),
        ...(region && { 'ai-o11y-region': region }),
        ...(requestId && { 'ai-o11y-request-id': requestId }),
        ...(projectId && { 'ai-o11y-project-id': projectId }),
      };
    };
  };

  const createModelConfig = () => ({
    provider: 'gateway',
    baseURL,
    headers: getHeaders,
    fetch: options.fetch,
    o11yHeaders: createO11yHeaders(),
  });

  return {
    baseURL,
    createAuthHeaders,
    getHeaders,
    createO11yHeaders,
    createModelConfig,
  };
}

let defaultGateway: GatewayProvider | undefined;
let defaultContext: ReturnType<typeof createGatewayContext> | undefined;

/** Records the public `gateway` singleton for `getDefaultGatewayOr`. */
export function registerDefaultGateway(
  provider: GatewayProvider,
): GatewayProvider {
  defaultGateway = provider;
  return provider;
}

/**
 * Returns the public `gateway` singleton when its module has been evaluated,
 * so overrides on it (such as test spies) keep working. Otherwise, for
 * example when a bundler dropped that module, nobody can have modified it and
 * a stand-in with only the requested methods is equivalent. Callers must only
 * read the methods they pass in.
 */
export function getDefaultGatewayOr<
  METHOD extends keyof GatewayProvider = never,
>(methods: Pick<GatewayProvider, METHOD>): GatewayProvider {
  return (
    defaultGateway ??
    ({ specificationVersion: 'v4', ...methods } as GatewayProvider)
  );
}

/** Gateway has no speech translation models; only an override can add one. */
export function getGatewaySpeechTranslationFallback(): GatewayProvider {
  return getDefaultGatewayOr({});
}

/** Model configuration matching `createGateway()` without settings. */
export function createDefaultGatewayModelConfig() {
  defaultContext ??= createGatewayContext({});
  return defaultContext.createModelConfig();
}

/**
 * Resolves the credential for a Gateway request, in this order:
 *
 * 1. The `apiKey` setting (a string, or a callback resolved per request).
 * 2. The `AI_GATEWAY_API_KEY` environment variable.
 * 3. The Vercel OIDC token from `getVercelOidcToken()`. It is available
 *    automatically on Vercel deployments, and locally after `vercel env pull`
 *    or under `vercel dev`.
 *
 * A non-empty configured API key is never replaced by OIDC, even if the key is
 * invalid. An empty string option or environment variable falls through to
 * OIDC; a callback must return a non-empty key. Callers wrap a failure here in a
 * `GatewayAuthenticationError` ("No authentication provided").
 */
export async function getGatewayAuthToken(
  options: GatewayProviderSettings,
): Promise<{ token: string; authMethod: 'api-key' | 'oidc' }> {
  const resolvedApiKey =
    typeof options.apiKey === 'string' || options.apiKey == null
      ? options.apiKey
      : await resolve(options.apiKey);
  if (
    options.apiKey != null &&
    typeof options.apiKey !== 'string' &&
    (typeof resolvedApiKey !== 'string' || !resolvedApiKey.trim())
  ) {
    throw new LoadAPIKeyError({
      message: 'AI Gateway API key must be a non-empty string.',
    });
  }

  const apiKey = loadOptionalSetting({
    settingValue: resolvedApiKey,
    environmentVariableName: 'AI_GATEWAY_API_KEY',
  });

  if (apiKey) {
    return {
      token: apiKey,
      authMethod: 'api-key',
    };
  }

  const oidcToken = await getVercelOidcToken();
  return {
    token: oidcToken,
    authMethod: 'oidc',
  };
}
