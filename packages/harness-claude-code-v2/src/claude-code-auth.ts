import {
  HarnessCapabilityUnsupportedError,
  type HarnessV2Log,
  type HarnessV2NetworkSandboxSession,
} from '@ai-sdk/harness';
import {
  createCredentialRequestTransformation,
  generateSandboxCredentialPlaceholder,
  getAiGatewayAuthFromEnvV2,
} from '@ai-sdk/harness/utils';
import type { Experimental_SandboxSession as SandboxSession } from '@ai-sdk/provider-utils';

/**
 * How Claude Code reaches the model: the Anthropic API directly, or AI
 * Gateway's Anthropic-compatible endpoint.
 */
export type ClaudeCodeAuthMode = 'anthropic' | 'ai-gateway';

/**
 * API endpoint and the credential the sandbox proxy adds to its requests.
 */
type ClaudeCodeCredential = {
  /**
   * Base URL of the Anthropic-compatible API.
   */
  baseUrl: string;

  /**
   * API key, kept on the host.
   */
  apiKey: string;
};

/**
 * Type of the adapter event that stores a session's credential placeholder.
 */
export const CLAUDE_CODE_CREDENTIAL_EVENT_TYPE =
  'harness:claude-code-credential';

const DEFAULT_ANTHROPIC_BASE_URL = 'https://api.anthropic.com';

/**
 * Returns the mode a drive uses: the forced mode, otherwise the Anthropic API
 * when `ANTHROPIC_API_KEY` is set and AI Gateway when it is not.
 */
export function resolveClaudeCodeAuthMode(options: {
  /**
   * Forces a mode instead of choosing by the available keys.
   */
  mode?: ClaudeCodeAuthMode;
}): ClaudeCodeAuthMode {
  if (options.mode != null) return options.mode;
  const anthropicApiKey = process.env.ANTHROPIC_API_KEY;
  return anthropicApiKey != null && anthropicApiKey !== ''
    ? 'anthropic'
    : 'ai-gateway';
}

/**
 * Resolves the API endpoint and key from the host environment:
 * `ANTHROPIC_API_KEY` for the Anthropic API, otherwise AI Gateway
 * (`AI_GATEWAY_API_KEY` or `VERCEL_OIDC_TOKEN`).
 */
export async function resolveClaudeCodeCredential(options: {
  /**
   * Forces a mode instead of choosing by the available keys.
   */
  mode?: ClaudeCodeAuthMode;
}): Promise<ClaudeCodeCredential> {
  const anthropicApiKey = process.env.ANTHROPIC_API_KEY;
  if (resolveClaudeCodeAuthMode(options) === 'anthropic') {
    if (anthropicApiKey == null || anthropicApiKey === '') {
      throw new Error(
        'Claude Code needs ANTHROPIC_API_KEY to reach the Anthropic API.',
      );
    }
    return {
      baseUrl: process.env.ANTHROPIC_BASE_URL ?? DEFAULT_ANTHROPIC_BASE_URL,
      apiKey: anthropicApiKey,
    };
  }

  const gateway = await getAiGatewayAuthFromEnvV2();
  if (gateway.apiKey == null || gateway.apiKey === '') {
    throw new Error(
      'Claude Code needs ANTHROPIC_API_KEY, or AI_GATEWAY_API_KEY or VERCEL_OIDC_TOKEN for AI Gateway.',
    );
  }
  return { baseUrl: gateway.baseUrl, apiKey: gateway.apiKey };
}

/**
 * Lets the sandbox's `claude` process authenticate without the key entering
 * the sandbox: the process gets a placeholder, and the sandbox proxy replaces
 * it with the key on requests to the API. The placeholder is stored once per
 * session, so later drives reuse the same proxy rule. Returns the process's
 * environment for the API.
 */
export async function prepareClaudeCodeAuth(options: {
  /**
   * Sandbox the `claude` process runs in.
   */
  sandboxSession: SandboxSession | HarnessV2NetworkSandboxSession;

  /**
   * Session log that stores the placeholder.
   */
  log: HarnessV2Log;

  /**
   * Forces a mode instead of choosing by the available keys.
   */
  mode?: ClaudeCodeAuthMode;
}): Promise<Record<string, string>> {
  const { sandboxSession, log } = options;
  if (
    !('addRequestTransformations' in sandboxSession) ||
    typeof sandboxSession.addRequestTransformations !== 'function'
  ) {
    throw new HarnessCapabilityUnsupportedError({
      harnessId: 'claude-code',
      message:
        'Claude Code needs a sandbox with request transformations, so that the API key never enters the sandbox.',
    });
  }

  const credential = await resolveClaudeCodeCredential({ mode: options.mode });
  const placeholder = await getCredentialPlaceholder({ log });
  await sandboxSession.addRequestTransformations([
    createCredentialRequestTransformation({
      matchUrl: credential.baseUrl,
      matchHeaders: { 'x-api-key': placeholder },
      transformHeaders: { 'x-api-key': credential.apiKey },
    }),
  ]);

  return {
    ANTHROPIC_BASE_URL: credential.baseUrl,
    ANTHROPIC_API_KEY: placeholder,
  };
}

/**
 * Returns the session's credential placeholder, creating and storing it on
 * first use.
 */
async function getCredentialPlaceholder(options: {
  log: HarnessV2Log;
}): Promise<string> {
  const stored = readCredentialPlaceholder(options);
  if (stored != null) return stored;

  await options.log.append({
    type: CLAUDE_CODE_CREDENTIAL_EVENT_TYPE,
    id: CLAUDE_CODE_CREDENTIAL_EVENT_TYPE,
    data: { placeholder: generateSandboxCredentialPlaceholder() },
  });
  return readCredentialPlaceholder(options)!;
}

/**
 * Reads the stored credential placeholder of a session, if any.
 */
function readCredentialPlaceholder(options: {
  log: HarnessV2Log;
}): string | undefined {
  const [event] = options.log.getAdapterEvents({
    type: CLAUDE_CODE_CREDENTIAL_EVENT_TYPE,
  });
  const data = event?.data as { placeholder?: unknown } | undefined;
  return typeof data?.placeholder === 'string' ? data.placeholder : undefined;
}
