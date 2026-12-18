import {
  HarnessCapabilityUnsupportedError,
  type HarnessV2Authentication,
  type HarnessV2Log,
  type HarnessV2ResolvedAuthentication,
  type HarnessV2ScopedSandboxSession,
} from '@ai-sdk/harness';
import {
  createCredentialRequestTransformation,
  generateSandboxCredentialPlaceholder,
} from '@ai-sdk/harness/utils';

/**
 * Type of the adapter log event that stores the session's credential
 * placeholder.
 */
export const CODEX_CREDENTIAL_EVENT_TYPE = 'harness:codex-credential';

/**
 * Environment variable that carries the API key placeholder to Codex's model
 * provider.
 */
export const CODEX_API_KEY_ENV_VAR = 'CODEX_API_KEY';

const DEFAULT_OPENAI_BASE_URL = 'https://api.openai.com/v1';

/**
 * Authentication modes that Codex supports: the OpenAI API with an API key,
 * or AI Gateway.
 */
export const CODEX_AUTHENTICATION: HarnessV2Authentication = {
  direct: {
    providers: {
      openai: {
        apiKeyEnvVars: ['OPENAI_API_KEY', CODEX_API_KEY_ENV_VAR],
        extraEnvVars: ['OPENAI_BASE_URL'],
      },
    },
    defaultProvider: 'openai',
  },
};

/**
 * Model provider that Codex sends its model requests to.
 */
export type CodexModelProvider = {
  /**
   * Base URL of the Responses API.
   */
  baseUrl: string;

  /**
   * Environment variables of the Codex process: the API key placeholder that
   * the sandbox proxy replaces with the real key.
   */
  environment: Record<string, string>;

  /**
   * Whether Codex reaches the model through AI Gateway, which expects model
   * IDs with a provider prefix.
   */
  gateway: boolean;
};

/**
 * Prepares the credentials of a drive. The API key never enters the sandbox:
 * Codex sends a placeholder, and the sandbox proxy replaces it with the key
 * on requests to the model provider, so the sandbox must support request
 * transformations.
 */
export async function prepareCodexSandboxAuth(options: {
  /**
   * Scoped sandbox session that runs Codex.
   */
  sandboxSession: HarnessV2ScopedSandboxSession;

  /**
   * Log of the session, which stores the credential placeholder.
   */
  log: Pick<HarnessV2Log, 'append' | 'getAdapterEvents'>;

  /**
   * Authentication resolved for the drive.
   */
  authentication: HarnessV2ResolvedAuthentication;

  /**
   * Additional HTTP headers to add to the model requests.
   */
  headers?: Readonly<Record<string, string>>;
}): Promise<CodexModelProvider> {
  const { sandboxSession, log, authentication, headers } = options;
  if (
    !('addRequestTransformations' in sandboxSession) ||
    typeof sandboxSession.addRequestTransformations !== 'function'
  ) {
    throw new HarnessCapabilityUnsupportedError({
      harnessId: 'codex',
      message:
        'Codex needs a sandbox with request transformations, so that the API key never enters the sandbox.',
    });
  }

  const provider = getProvider({ authentication });
  const placeholder = await getCredentialPlaceholder({ log });
  const transformation = createCredentialRequestTransformation({
    matchUrl: provider.baseUrl,
    matchHeaders: { Authorization: `Bearer ${placeholder}` },
    transformHeaders: {
      ...headers,
      Authorization: `Bearer ${provider.apiKey}`,
    },
  });
  if (authentication.mode === 'ai-gateway') {
    // Gateway's API prefix also serves account data. Codex uses the HTTP
    // Responses API and model catalog, including behind custom base paths.
    const basePath = new URL(provider.baseUrl).pathname;
    await sandboxSession.addRequestTransformations(
      [
        { method: 'POST', path: 'responses' },
        { method: 'GET', path: 'models' },
      ].map(({ method, path }) => ({
        match: {
          ...transformation.match,
          method: [method],
          path: { exact: `${basePath}/${path}` },
        },
        transform: transformation.transform,
      })),
    );
  } else {
    await sandboxSession.addRequestTransformations([transformation]);
  }
  return {
    baseUrl: provider.baseUrl,
    environment: { [CODEX_API_KEY_ENV_VAR]: placeholder },
    gateway: authentication.mode === 'ai-gateway',
  };
}

/**
 * Base URL and API key of the model provider of an authentication.
 */
function getProvider(options: {
  authentication: HarnessV2ResolvedAuthentication;
}): { baseUrl: string; apiKey: string } {
  const { authentication } = options;
  switch (authentication.mode) {
    case 'ai-gateway':
      return {
        baseUrl: `${authentication.baseUrl.replace(/\/+$/, '')}/v1`,
        apiKey: authentication.apiKey ?? authentication.oidcToken,
      };
    case 'direct':
      return {
        baseUrl:
          authentication.env.OPENAI_BASE_URL?.replace(/\/+$/, '') ??
          DEFAULT_OPENAI_BASE_URL,
        apiKey: authentication.apiKey,
      };
    case 'login':
      throw new HarnessCapabilityUnsupportedError({
        harnessId: 'codex',
        message: 'Codex does not support login authentication yet.',
      });
  }
}

/**
 * Returns the session's credential placeholder, creating and storing it on
 * first use.
 */
async function getCredentialPlaceholder(options: {
  log: Pick<HarnessV2Log, 'append' | 'getAdapterEvents'>;
}): Promise<string> {
  const stored = readCredentialPlaceholder(options);
  if (stored != null) return stored;

  await options.log.append({
    type: CODEX_CREDENTIAL_EVENT_TYPE,
    id: CODEX_CREDENTIAL_EVENT_TYPE,
    data: { placeholder: generateSandboxCredentialPlaceholder() },
  });
  return readCredentialPlaceholder(options)!;
}

/**
 * Reads the stored credential placeholder of a session, if any.
 */
function readCredentialPlaceholder(options: {
  log: Pick<HarnessV2Log, 'append' | 'getAdapterEvents'>;
}): string | undefined {
  const [event] = options.log.getAdapterEvents({
    type: CODEX_CREDENTIAL_EVENT_TYPE,
  });
  const data = event?.data as { placeholder?: unknown } | undefined;
  return typeof data?.placeholder === 'string' ? data.placeholder : undefined;
}
