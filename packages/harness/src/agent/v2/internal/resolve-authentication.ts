import { getVercelOidcToken } from '@vercel/oidc';
import type {
  HarnessV2Authentication,
  HarnessV2DirectProviderAuthentication,
  HarnessV2LoginProviderAuthentication,
  HarnessV2LoginToken,
  HarnessV2ResolvedAuthentication,
} from '../../../v2/harness-v2-authentication';
import type {
  HarnessAgentAuthentication,
  HarnessAgentAuthenticationConfig,
} from '../../harness-agent-settings';
import {
  isAccessTokenExpiringSoon,
  refreshOAuthAccessToken,
  validateOAuthUrl,
} from '../../../utils/oauth-access-token';
import { parseLoginToken } from '../../../utils/v2/login-token';
import type { HarnessAgentStore } from './create-store';

const DEFAULT_AI_GATEWAY_BASE_URL = 'https://ai-gateway.vercel.sh';

const VALID_AUTH_MODES = new Set(['auto', 'ai-gateway', 'direct', 'login']);

const VALID_AUTH_CONFIG_KEYS = new Set([
  'mode',
  'provider',
  'env',
  'readHostUserCredentials',
  'onCredentialsRefresh',
]);

/**
 * Validates that a resolved `auth` value is either a supported mode string or
 * a plain `HarnessAgentAuthenticationConfig` object with only recognized keys.
 */
function normalizeAuthConfig(options: {
  readonly rawConfig: unknown;
  readonly harnessId: string;
}): HarnessAgentAuthenticationConfig {
  const { rawConfig, harnessId } = options;
  if (rawConfig == null) return {};

  if (typeof rawConfig === 'string') {
    if (!VALID_AUTH_MODES.has(rawConfig)) {
      throw new Error(
        `Harness '${harnessId}': invalid \`auth\` mode '${rawConfig}'. Expected one of 'auto', 'ai-gateway', 'direct', or 'login'.`,
      );
    }
    return { mode: rawConfig as HarnessAgentAuthenticationConfig['mode'] };
  }

  if (typeof rawConfig !== 'object' || Array.isArray(rawConfig)) {
    throw new Error(
      `Harness '${harnessId}': \`auth\` must be a mode string, a configuration object, or an async resolver function.`,
    );
  }

  for (const key of Object.keys(rawConfig)) {
    if (!VALID_AUTH_CONFIG_KEYS.has(key)) {
      throw new Error(
        `Harness '${harnessId}': unknown \`auth\` configuration key '${key}'. To pass explicit environment variables, wrap them in \`auth: { env: { ... } }\`.`,
      );
    }
  }

  const config = rawConfig as HarnessAgentAuthenticationConfig;
  if (config.mode !== undefined && !VALID_AUTH_MODES.has(config.mode)) {
    throw new Error(
      `Harness '${harnessId}': invalid \`auth.mode\` value '${String(config.mode)}'. Expected one of 'auto', 'ai-gateway', 'direct', or 'login'.`,
    );
  }

  return config;
}

/**
 * AI Gateway branch of `HarnessV2ResolvedAuthentication`.
 */
type ResolvedAiGatewayAuthentication = Extract<
  HarnessV2ResolvedAuthentication,
  Record<'mode', 'ai-gateway'>
>;

/**
 * Direct provider branch of `HarnessV2ResolvedAuthentication`.
 */
type ResolvedDirectAuthentication = Extract<
  HarnessV2ResolvedAuthentication,
  Record<'mode', 'direct'>
>;

/**
 * Login provider branch of `HarnessV2ResolvedAuthentication`.
 */
type ResolvedLoginAuthentication = Extract<
  HarnessV2ResolvedAuthentication,
  Record<'mode', 'login'>
>;

/**
 * Wraps a fetch implementation so OAuth discovery requests made inside a
 * dynamic `tokenUrl` resolver are validated against SSRF and never follow
 * redirects.
 */
function createValidatedOAuthFetch(options: {
  readonly fetch: typeof globalThis.fetch;
}): typeof globalThis.fetch {
  return async (input, init) => {
    const url =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
    const validated = validateOAuthUrl({
      url,
      label: 'OAuth discovery URL',
    });
    return options.fetch(input instanceof Request ? input : validated.href, {
      ...init,
      redirect: 'error',
    });
  };
}

/**
 * Checks whether a value is a non-empty string.
 */
function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

/**
 * Returns the engine store key for a login provider's rotated token.
 */
function getLoginStoreKey(options: { readonly provider: string }): string {
  return `auth:login:${options.provider}`;
}

/**
 * Refreshes `VERCEL_OIDC_TOKEN` via `@vercel/oidc` when reading from the
 * ambient host environment.
 */
async function resolveOidcAwareValue(options: {
  readonly envVar: string;
  readonly value: string;
  readonly isExplicitEnv: boolean;
}): Promise<string> {
  if (options.envVar === 'VERCEL_OIDC_TOKEN' && !options.isExplicitEnv) {
    const refreshed = await getVercelOidcToken();
    return refreshed || options.value;
  }
  return options.value;
}

/**
 * Resolves AI Gateway credentials from the supplied environment map.
 */
async function resolveAiGateway(options: {
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly isExplicitEnv: boolean;
}): Promise<ResolvedAiGatewayAuthentication | undefined> {
  const { env, isExplicitEnv } = options;
  const baseUrl = isNonEmptyString(env.AI_GATEWAY_BASE_URL)
    ? env.AI_GATEWAY_BASE_URL
    : DEFAULT_AI_GATEWAY_BASE_URL;

  if (isNonEmptyString(env.AI_GATEWAY_API_KEY)) {
    return {
      mode: 'ai-gateway',
      apiKey: env.AI_GATEWAY_API_KEY,
      baseUrl,
    };
  }

  if (isNonEmptyString(env.VERCEL_OIDC_TOKEN)) {
    const oidcToken = await resolveOidcAwareValue({
      envVar: 'VERCEL_OIDC_TOKEN',
      value: env.VERCEL_OIDC_TOKEN,
      isExplicitEnv,
    });
    if (isNonEmptyString(oidcToken)) {
      return {
        mode: 'ai-gateway',
        oidcToken,
        baseUrl,
      };
    }
  }

  return undefined;
}

/**
 * Resolves one direct provider's API key and extra environment variables.
 */
async function resolveDirectProvider(options: {
  readonly provider: string;
  readonly providerConfig: HarnessV2DirectProviderAuthentication;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly isExplicitEnv: boolean;
}): Promise<ResolvedDirectAuthentication | undefined> {
  const { provider, providerConfig, env, isExplicitEnv } = options;
  let matchedEnvVar: string | undefined;
  let rawApiKey: string | undefined;

  for (const envVar of providerConfig.apiKeyEnvVars) {
    const candidate = env[envVar];
    if (isNonEmptyString(candidate)) {
      matchedEnvVar = envVar;
      rawApiKey = candidate;
      break;
    }
  }

  if (matchedEnvVar == null || rawApiKey == null) {
    return undefined;
  }

  const apiKey = await resolveOidcAwareValue({
    envVar: matchedEnvVar,
    value: rawApiKey,
    isExplicitEnv,
  });

  const resolvedEnv: Record<string, string> = Object.create(null);
  for (const envVar of providerConfig.apiKeyEnvVars) {
    const value = env[envVar];
    if (isNonEmptyString(value)) {
      resolvedEnv[envVar] = envVar === matchedEnvVar ? apiKey : value;
    }
  }
  for (const envVar of providerConfig.extraEnvVars ?? []) {
    const value = env[envVar];
    if (isNonEmptyString(value)) {
      resolvedEnv[envVar] = value;
    }
  }

  return {
    mode: 'direct',
    provider,
    apiKey,
    env: resolvedEnv,
  };
}

/**
 * Orders candidate provider names: explicit provider, then default provider,
 * then remaining declared providers.
 */
function getOrderedProviderNames(options: {
  readonly providers: Readonly<Record<string, unknown>>;
  readonly explicitProvider?: string;
  readonly defaultProvider?: string;
  readonly harnessId: string;
  readonly mode: 'direct' | 'login';
  readonly strictProvider: boolean;
}): readonly string[] {
  const {
    providers,
    explicitProvider,
    defaultProvider,
    harnessId,
    mode,
    strictProvider,
  } = options;
  const allNames = Object.keys(providers);

  if (explicitProvider != null) {
    if (!Object.hasOwn(providers, explicitProvider)) {
      if (!strictProvider) return [];
      throw new Error(
        `Harness '${harnessId}': unknown ${mode} authentication provider '${explicitProvider}'. Supported providers: ${allNames.join(', ')}.`,
      );
    }
    return [explicitProvider];
  }

  if (defaultProvider != null && Object.hasOwn(providers, defaultProvider)) {
    return [
      defaultProvider,
      ...allNames.filter(name => name !== defaultProvider),
    ];
  }

  return allNames;
}

/**
 * Resolves one direct provider's API key from its local host user credential
 * store, forwarding any configured extra environment variables from `env`.
 */
async function resolveDirectProviderFromHostUserStore(options: {
  readonly provider: string;
  readonly providerConfig: HarnessV2DirectProviderAuthentication;
  readonly env: Readonly<Record<string, string | undefined>>;
}): Promise<ResolvedDirectAuthentication | undefined> {
  const { provider, providerConfig, env } = options;
  if (providerConfig.hostUserStore == null) {
    return undefined;
  }

  const apiKey = await providerConfig.hostUserStore.read({ env });
  if (!isNonEmptyString(apiKey)) {
    return undefined;
  }

  const resolvedEnv: Record<string, string> = Object.create(null);
  if (providerConfig.apiKeyEnvVars.length > 0) {
    resolvedEnv[providerConfig.apiKeyEnvVars[0]] = apiKey;
  }
  for (const envVar of providerConfig.extraEnvVars ?? []) {
    const value = env[envVar];
    if (isNonEmptyString(value)) {
      resolvedEnv[envVar] = value;
    }
  }

  return {
    mode: 'direct',
    provider,
    apiKey,
    env: resolvedEnv,
  };
}

/**
 * Resolves direct API-key authentication across declared providers.
 */
async function resolveDirect(options: {
  readonly directConfig: NonNullable<HarnessV2Authentication['direct']>;
  readonly explicitProvider?: string;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly isExplicitEnv: boolean;
  readonly readHostUserCredentials: boolean;
  readonly harnessId: string;
  readonly strictProvider: boolean;
}): Promise<ResolvedDirectAuthentication | undefined> {
  const candidates = getOrderedProviderNames({
    providers: options.directConfig.providers,
    explicitProvider: options.explicitProvider,
    defaultProvider: options.directConfig.defaultProvider,
    harnessId: options.harnessId,
    mode: 'direct',
    strictProvider: options.strictProvider,
  });

  for (const provider of candidates) {
    const resolved = await resolveDirectProvider({
      provider,
      providerConfig: options.directConfig.providers[provider],
      env: options.env,
      isExplicitEnv: options.isExplicitEnv,
    });
    if (resolved != null) {
      return resolved;
    }
  }

  if (options.readHostUserCredentials) {
    for (const provider of candidates) {
      const resolved = await resolveDirectProviderFromHostUserStore({
        provider,
        providerConfig: options.directConfig.providers[provider],
        env: options.env,
      });
      if (resolved != null) {
        return resolved;
      }
    }
  }

  return undefined;
}

/**
 * Resolves one login provider's credentials from the session store, env map,
 * or opt-in host user store, refreshing expiring OAuth tokens when supported.
 */
async function resolveLoginProvider(options: {
  readonly provider: string;
  readonly providerConfig: HarnessV2LoginProviderAuthentication;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly readHostUserCredentials: boolean;
  readonly sessionId: string;
  readonly store: HarnessAgentStore;
  readonly onCredentialsRefresh?: HarnessAgentAuthenticationConfig['onCredentialsRefresh'];
  readonly fetchImplementation: typeof globalThis.fetch;
}): Promise<ResolvedLoginAuthentication | undefined> {
  const {
    provider,
    providerConfig,
    env,
    readHostUserCredentials,
    sessionId,
    store,
    onCredentialsRefresh,
    fetchImplementation,
  } = options;

  const storeKey = getLoginStoreKey({ provider });
  const storedRaw = store.get({ key: storeKey });
  let origin: 'store' | 'env' | 'host-user-store' | undefined;
  let currentToken: HarnessV2LoginToken | undefined;

  const storedToken = parseLoginToken({ value: storedRaw });
  const envToken = providerConfig.decodeEnv({ env });
  if (storedToken != null) {
    if (
      envToken != null &&
      envToken.expiresAt != null &&
      (storedToken.expiresAt == null ||
        envToken.expiresAt > storedToken.expiresAt)
    ) {
      currentToken = envToken;
      origin = 'env';
      await store.set({ key: storeKey, value: envToken });
    } else {
      currentToken = storedToken;
      origin = 'store';
    }
  } else if (envToken != null) {
    currentToken = envToken;
    origin = 'env';
  } else if (readHostUserCredentials && providerConfig.hostUserStore != null) {
    const hostToken = await providerConfig.hostUserStore.read({ env });
    if (hostToken != null) {
      currentToken = hostToken;
      origin = 'host-user-store';
    }
  }

  if (currentToken == null) {
    return undefined;
  }

  const oauthConfig = providerConfig.oauth;
  const canRefresh =
    oauthConfig != null && isNonEmptyString(currentToken.refreshToken);

  const performRefresh = async (): Promise<HarnessV2LoginToken> => {
    if (oauthConfig == null || !isNonEmptyString(currentToken?.refreshToken)) {
      throw new Error(
        `Login provider '${provider}' does not support OAuth token refresh.`,
      );
    }

    const tokenUrl =
      typeof oauthConfig.tokenUrl === 'function'
        ? await oauthConfig.tokenUrl({
            token: currentToken,
            fetch: createValidatedOAuthFetch({ fetch: fetchImplementation }),
          })
        : oauthConfig.tokenUrl;
    const validatedTokenUrl = validateOAuthUrl({
      url: tokenUrl,
      label: 'OAuth token URL',
    }).href;
    const clientId =
      typeof oauthConfig.clientId === 'function'
        ? oauthConfig.clientId({ token: currentToken, env })
        : oauthConfig.clientId;

    const refreshed = await refreshOAuthAccessToken({
      tokenUrl: validatedTokenUrl,
      clientId,
      refreshToken: currentToken.refreshToken,
      requestFormat: oauthConfig.requestFormat ?? 'form',
      fetch: fetchImplementation,
    });

    const updatedToken: HarnessV2LoginToken =
      currentToken.metadata != null
        ? {
            accessToken: refreshed.accessToken,
            refreshToken: refreshed.refreshToken ?? currentToken.refreshToken,
            expiresAt: refreshed.expiresAt,
            metadata: currentToken.metadata,
          }
        : {
            accessToken: refreshed.accessToken,
            refreshToken: refreshed.refreshToken ?? currentToken.refreshToken,
            expiresAt: refreshed.expiresAt,
          };

    currentToken = updatedToken;

    await store.set({ key: storeKey, value: updatedToken });

    if (
      origin === 'host-user-store' &&
      providerConfig.hostUserStore?.write != null
    ) {
      await providerConfig.hostUserStore.write({ token: updatedToken, env });
    }

    if (onCredentialsRefresh != null && providerConfig.encodeEnv != null) {
      await onCredentialsRefresh({
        sessionId,
        env: providerConfig.encodeEnv({ token: updatedToken }),
      });
    }

    return updatedToken;
  };

  if (
    canRefresh &&
    currentToken.expiresAt != null &&
    isAccessTokenExpiringSoon({ expiresAt: currentToken.expiresAt })
  ) {
    await performRefresh();
  }

  if (canRefresh) {
    return {
      mode: 'login',
      provider,
      token: currentToken,
      refresh: performRefresh,
    };
  }
  return {
    mode: 'login',
    provider,
    token: currentToken,
  };
}

/**
 * Resolves login authentication across declared providers.
 */
async function resolveLogin(options: {
  readonly loginConfig: NonNullable<HarnessV2Authentication['login']>;
  readonly explicitProvider?: string;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly readHostUserCredentials: boolean;
  readonly harnessId: string;
  readonly sessionId: string;
  readonly store: HarnessAgentStore;
  readonly onCredentialsRefresh?: HarnessAgentAuthenticationConfig['onCredentialsRefresh'];
  readonly fetchImplementation: typeof globalThis.fetch;
  readonly strictProvider: boolean;
}): Promise<ResolvedLoginAuthentication | undefined> {
  const candidates = getOrderedProviderNames({
    providers: options.loginConfig.providers,
    explicitProvider: options.explicitProvider,
    defaultProvider: options.loginConfig.defaultProvider,
    harnessId: options.harnessId,
    mode: 'login',
    strictProvider: options.strictProvider,
  });

  for (const provider of candidates) {
    const resolved = await resolveLoginProvider({
      provider,
      providerConfig: options.loginConfig.providers[provider],
      env: options.env,
      readHostUserCredentials: options.readHostUserCredentials,
      sessionId: options.sessionId,
      store: options.store,
      onCredentialsRefresh: options.onCredentialsRefresh,
      fetchImplementation: options.fetchImplementation,
    });
    if (resolved != null) {
      return resolved;
    }
  }

  return undefined;
}

/**
 * Resolves authentication for one drive of a `HarnessV2` adapter.
 *
 * Enforces strict env isolation when `auth.env` is supplied, resolves modes
 * in fixed `'ai-gateway' -> 'direct' -> 'login'` order when `mode` is `'auto'`,
 * performs standard OAuth2 refresh when a login token is expiring soon, and
 * persists rotated tokens to the encrypted session store and optional
 * `onCredentialsRefresh` callback.
 */
export async function resolveAuthentication(options: {
  readonly auth?: HarnessAgentAuthentication;
  readonly spec?: HarnessV2Authentication;
  readonly harnessId: string;
  readonly sessionId: string;
  readonly store: HarnessAgentStore;
  readonly abortSignal: AbortSignal;
  readonly fetch?: typeof globalThis.fetch;
}): Promise<HarnessV2ResolvedAuthentication> {
  const {
    auth,
    spec,
    harnessId,
    sessionId,
    store,
    abortSignal,
    fetch: fetchImplementation = globalThis.fetch,
  } = options;

  const rawConfig =
    typeof auth === 'function' ? await auth({ sessionId, abortSignal }) : auth;
  const config = normalizeAuthConfig({ rawConfig, harnessId });

  const mode = config.mode ?? 'auto';
  const isExplicitEnv = config.env != null;
  const env: Readonly<Record<string, string | undefined>> = isExplicitEnv
    ? config.env
    : typeof process !== 'undefined'
      ? process.env
      : {};
  const readHostUserCredentials = config.readHostUserCredentials === true;

  if (mode === 'ai-gateway') {
    const gateway = await resolveAiGateway({ env, isExplicitEnv });
    if (gateway == null) {
      throw new Error(
        `Harness '${harnessId}': no AI Gateway credential found. Set AI_GATEWAY_API_KEY or VERCEL_OIDC_TOKEN.`,
      );
    }
    return gateway;
  }

  if (mode === 'direct') {
    if (spec?.direct == null) {
      throw new Error(
        `Harness '${harnessId}': 'direct' authentication mode is not supported.`,
      );
    }
    const direct = await resolveDirect({
      directConfig: spec.direct,
      explicitProvider: config.provider,
      env,
      isExplicitEnv,
      readHostUserCredentials,
      harnessId,
      strictProvider: true,
    });
    if (direct == null) {
      const envVarList = Object.values(spec.direct.providers)
        .flatMap(providerConfig => providerConfig.apiKeyEnvVars)
        .join(', ');
      throw new Error(
        `Harness '${harnessId}': no direct API key found. Set one of: ${envVarList}.`,
      );
    }
    return direct;
  }

  if (mode === 'login') {
    if (spec?.login == null) {
      throw new Error(
        `Harness '${harnessId}': 'login' authentication mode is not supported.`,
      );
    }
    const login = await resolveLogin({
      loginConfig: spec.login,
      explicitProvider: config.provider,
      env,
      readHostUserCredentials,
      harnessId,
      sessionId,
      store,
      onCredentialsRefresh: config.onCredentialsRefresh,
      fetchImplementation,
      strictProvider: true,
    });
    if (login == null) {
      const envVarList = Array.from(
        new Set(
          Object.values(spec.login.providers).flatMap(
            providerConfig => providerConfig.envVars,
          ),
        ),
      ).join(', ');
      throw new Error(
        `Harness '${harnessId}': no login credential found. Set one of: ${envVarList}${readHostUserCredentials ? ', or log in on this host' : ''}.`,
      );
    }
    return login;
  }

  const gateway = await resolveAiGateway({ env, isExplicitEnv });
  if (gateway != null) {
    return gateway;
  }

  if (spec?.direct != null) {
    const direct = await resolveDirect({
      directConfig: spec.direct,
      explicitProvider: config.provider,
      env,
      isExplicitEnv,
      readHostUserCredentials,
      harnessId,
      strictProvider: false,
    });
    if (direct != null) {
      return direct;
    }
  }

  if (spec?.login != null) {
    const login = await resolveLogin({
      loginConfig: spec.login,
      explicitProvider: config.provider,
      env,
      readHostUserCredentials,
      harnessId,
      sessionId,
      store,
      onCredentialsRefresh: config.onCredentialsRefresh,
      fetchImplementation,
      strictProvider: false,
    });
    if (login != null) {
      return login;
    }
  }

  const hints = ['AI_GATEWAY_API_KEY', 'VERCEL_OIDC_TOKEN'];
  if (spec?.direct != null) {
    for (const providerConfig of Object.values(spec.direct.providers)) {
      hints.push(...providerConfig.apiKeyEnvVars);
    }
  }
  if (spec?.login != null) {
    for (const providerConfig of Object.values(spec.login.providers)) {
      hints.push(...providerConfig.envVars);
    }
  }
  const uniqueHints = Array.from(new Set(hints)).join(', ');
  throw new Error(
    `Harness '${harnessId}': no authentication credential found. Set one of: ${uniqueHints}.`,
  );
}
