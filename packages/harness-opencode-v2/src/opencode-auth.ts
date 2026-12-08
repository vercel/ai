import { chmod, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import type {
  HarnessV2AuthenticationConfig,
  HarnessV2LoginProviderAuthenticationConfig,
  HarnessV2LoginToken,
} from '@ai-sdk/harness';
import { isWindows } from '@ai-sdk/harness/utils';
import {
  isRecord,
  safeParseJSON,
  secureJsonParse,
} from '@ai-sdk/provider-utils';

const OPENCODE_AUTH_CONTENT_ENV_VAR = 'OPENCODE_AUTH_CONTENT';
const OPENAI_OAUTH_CLIENT_ID = 'app_EMoamEEZ73f0CkXaXp7hrann';
const XAI_OAUTH_CLIENT_ID = 'b1a00492-073a-47ea-816f-4c329264a828';
const GITLAB_OAUTH_CLIENT_ID =
  '1d89f9fdb23ee96d4e603201f6861dab6e143c5c3c00469a018a2d94bdc03d4e';
const DEFAULT_GITLAB_INSTANCE_URL = 'https://gitlab.com';

/**
 * Provider IDs supported by OpenCode's login (`auth.json`) credential store.
 */
export type OpenCodeLoginProviderId =
  | 'openai'
  | 'xai'
  | 'github-copilot'
  | 'poe'
  | 'opencode-go'
  | 'gitlab';

/**
 * Returns whether a value is a non-empty string.
 */
function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

/**
 * Synchronously parses a JSON string into a plain record using
 * `secureJsonParse`, returning `undefined` on invalid JSON or non-objects.
 */
function safeParseJsonSync(options: {
  readonly text: string;
}): Record<string, unknown> | undefined {
  try {
    const parsed = secureJsonParse(options.text);
    return isRecord(parsed) ? parsed : undefined;
  } catch {
    /* invalid JSON */
  }
}

/**
 * Decodes one provider entry from OpenCode's `auth.json` or
 * `OPENCODE_AUTH_CONTENT` blob into a normalized `HarnessV2LoginToken`.
 */
function decodeAuthEntry(options: {
  readonly providerId: OpenCodeLoginProviderId;
  readonly candidate: unknown;
  readonly env: Readonly<Record<string, string | undefined>>;
}): HarnessV2LoginToken | undefined {
  const { providerId, candidate, env } = options;
  if (!isRecord(candidate)) return;

  if (candidate.type === 'api') {
    if (!isNonEmptyString(candidate.key)) return;
    return {
      accessToken: candidate.key,
      metadata: { authType: 'api' },
    };
  }

  if (candidate.type !== 'oauth') return;
  if (providerId === 'opencode-go') return;

  const access = candidate.access;
  const refresh = candidate.refresh;
  const expires = candidate.expires;
  if (
    typeof access !== 'string' ||
    typeof refresh !== 'string' ||
    typeof expires !== 'number'
  ) {
    return;
  }

  const enterpriseUrl = isNonEmptyString(candidate.enterpriseUrl)
    ? candidate.enterpriseUrl
    : providerId === 'gitlab' && isNonEmptyString(env.GITLAB_INSTANCE_URL)
      ? env.GITLAB_INSTANCE_URL
      : undefined;

  const accountId = isNonEmptyString(candidate.accountId)
    ? candidate.accountId
    : undefined;

  const metadata: Record<string, string> = Object.create(null);
  if (accountId != null) {
    metadata.accountId = accountId;
  }
  if (enterpriseUrl != null) {
    metadata.enterpriseUrl = enterpriseUrl;
  }
  const hasMetadata = Object.keys(metadata).length > 0;

  if (providerId === 'github-copilot') {
    if (!isNonEmptyString(refresh)) return;
    const token: {
      accessToken: string;
      metadata?: Record<string, string>;
    } = { accessToken: refresh };
    if (hasMetadata) {
      token.metadata = metadata;
    }
    return token;
  }

  if (!isNonEmptyString(access)) return;

  if (providerId === 'poe') {
    const token: {
      accessToken: string;
      expiresAt: number;
      metadata?: Record<string, string>;
    } = {
      accessToken: access,
      expiresAt: expires,
    };
    if (hasMetadata) {
      token.metadata = metadata;
    }
    return token;
  }

  const token: {
    accessToken: string;
    refreshToken?: string;
    expiresAt: number;
    metadata?: Record<string, string>;
  } = {
    accessToken: access,
    expiresAt: expires,
  };
  if (isNonEmptyString(refresh)) {
    token.refreshToken = refresh;
  }
  if (hasMetadata) {
    token.metadata = metadata;
  }
  return token;
}

/**
 * Encodes a `HarnessV2LoginToken` back into OpenCode's `auth.json` entry
 * format for the given provider.
 */
function encodeAuthEntry(options: {
  readonly providerId: OpenCodeLoginProviderId;
  readonly token: HarnessV2LoginToken;
  readonly existing?: Record<string, unknown>;
}): Record<string, unknown> {
  const { providerId, token, existing } = options;
  if (providerId === 'opencode-go' || token.metadata?.authType === 'api') {
    const entry: Record<string, unknown> = Object.assign(
      Object.create(null),
      existing,
    );
    entry.type = 'api';
    entry.key = token.accessToken;
    return entry;
  }

  const entry: Record<string, unknown> = Object.assign(
    Object.create(null),
    existing,
  );
  entry.type = 'oauth';
  entry.access = token.accessToken;
  entry.refresh =
    token.refreshToken ??
    (providerId === 'github-copilot' ? token.accessToken : '');
  entry.expires = token.expiresAt ?? 0;
  if (token.metadata?.accountId != null) {
    entry.accountId = token.metadata.accountId;
  }
  if (token.metadata?.enterpriseUrl != null) {
    entry.enterpriseUrl = token.metadata.enterpriseUrl;
  }
  return entry;
}

/**
 * Resolves the candidate `auth.json` file paths for OpenCode's host credential
 * store. Uses `XDG_DATA_HOME` when set, otherwise `~/.local/share/opencode/auth.json`
 * with a `~/.opencode/auth.json` fallback on Windows.
 */
export function resolveOpenCodeAuthJsonPaths(options: {
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly homeDirectory?: string;
  readonly platform?: NodeJS.Platform;
}): readonly string[] {
  const {
    env,
    homeDirectory = homedir(),
    platform = process.platform,
  } = options;
  if (isNonEmptyString(env.XDG_DATA_HOME)) {
    return [join(env.XDG_DATA_HOME, 'opencode', 'auth.json')];
  }
  return [
    join(homeDirectory, '.local', 'share', 'opencode', 'auth.json'),
    ...(isWindows(platform)
      ? [join(homeDirectory, '.opencode', 'auth.json')]
      : []),
  ];
}

/**
 * Atomically writes an OpenCode `auth.json` file with `0o600` permissions.
 */
async function writeAuthJsonFile(options: {
  readonly authPath: string;
  readonly value: Record<string, unknown>;
}): Promise<void> {
  const { authPath, value } = options;
  await mkdir(dirname(authPath), { recursive: true });
  const temporaryPath = `${authPath}.${process.pid}.tmp`;
  await writeFile(temporaryPath, `${JSON.stringify(value, null, 2)}\n`, {
    mode: 0o600,
  });
  await chmod(temporaryPath, 0o600);
  await rename(temporaryPath, authPath);
}

/**
 * Creates a host user credential store backed by OpenCode's `auth.json` file
 * for a single login provider.
 */
export function createOpenCodeHostUserStore(options: {
  readonly providerId: OpenCodeLoginProviderId;
  readonly homeDirectory?: string;
  readonly platform?: NodeJS.Platform;
}): NonNullable<HarnessV2LoginProviderAuthenticationConfig['hostUserStore']> {
  const { providerId, homeDirectory, platform } = options;

  return {
    async read({ env }) {
      const authPaths = resolveOpenCodeAuthJsonPaths({
        env,
        homeDirectory,
        platform,
      });
      for (const authPath of authPaths) {
        const text = await readFile(authPath, 'utf8').catch(() => undefined);
        if (text == null) continue;
        const parsed = await safeParseJSON({ text });
        if (!parsed.success || !isRecord(parsed.value)) continue;
        const token = decodeAuthEntry({
          providerId,
          candidate: parsed.value[providerId],
          env,
        });
        if (token != null) {
          return token;
        }
      }
    },

    async write({ token, env }) {
      const authPaths = resolveOpenCodeAuthJsonPaths({
        env,
        homeDirectory,
        platform,
      });
      let targetPath = authPaths[0]!;
      let existingStore: Record<string, unknown> = Object.create(null);

      for (const authPath of authPaths) {
        const text = await readFile(authPath, 'utf8').catch(() => undefined);
        if (text == null) continue;
        const parsed = await safeParseJSON({ text });
        if (!parsed.success || !isRecord(parsed.value)) continue;
        if (isRecord(parsed.value[providerId])) {
          targetPath = authPath;
          existingStore = Object.assign(Object.create(null), parsed.value);
          break;
        }
        if (Object.keys(existingStore).length === 0) {
          targetPath = authPath;
          existingStore = Object.assign(Object.create(null), parsed.value);
        }
      }

      const existingEntry = isRecord(existingStore[providerId])
        ? existingStore[providerId]
        : undefined;
      existingStore[providerId] = encodeAuthEntry({
        providerId,
        token,
        existing: existingEntry,
      });
      await writeAuthJsonFile({ authPath: targetPath, value: existingStore });
    },
  };
}

/**
 * Builds a `HarnessV2LoginProviderAuthenticationConfig` for one OpenCode login provider.
 */
function createLoginProviderConfig(options: {
  readonly providerId: OpenCodeLoginProviderId;
  readonly oauth?: HarnessV2LoginProviderAuthenticationConfig['oauth'];
}): HarnessV2LoginProviderAuthenticationConfig {
  const { providerId, oauth } = options;

  const spec: {
    envVars: ReadonlyArray<string>;
    decodeEnv: HarnessV2LoginProviderAuthenticationConfig['decodeEnv'];
    encodeEnv: HarnessV2LoginProviderAuthenticationConfig['encodeEnv'];
    oauth?: HarnessV2LoginProviderAuthenticationConfig['oauth'];
    hostUserStore: NonNullable<
      HarnessV2LoginProviderAuthenticationConfig['hostUserStore']
    >;
  } = {
    envVars: [OPENCODE_AUTH_CONTENT_ENV_VAR],
    decodeEnv({ env }) {
      const raw = env[OPENCODE_AUTH_CONTENT_ENV_VAR];
      if (!isNonEmptyString(raw)) return;
      const parsed = safeParseJsonSync({ text: raw });
      if (parsed == null) return;
      return decodeAuthEntry({
        providerId,
        candidate: parsed[providerId],
        env,
      });
    },
    encodeEnv({ token }) {
      return {
        [OPENCODE_AUTH_CONTENT_ENV_VAR]: JSON.stringify({
          [providerId]: encodeAuthEntry({ providerId, token }),
        }),
      };
    },
    hostUserStore: createOpenCodeHostUserStore({ providerId }),
  };

  if (oauth != null) {
    spec.oauth = oauth;
  }

  return spec;
}

/**
 * Declarative `HarnessV2` authentication specification for OpenCode.
 */
export const OPENCODE_AUTHENTICATION_CONFIG: HarnessV2AuthenticationConfig = {
  direct: {
    providers: {
      anthropic: {
        apiKeyEnvVars: ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN'],
        extraEnvVars: ['ANTHROPIC_BASE_URL'],
      },
      openai: {
        apiKeyEnvVars: ['OPENAI_API_KEY'],
        extraEnvVars: [
          'OPENAI_BASE_URL',
          'OPENAI_ORGANIZATION',
          'OPENAI_PROJECT',
        ],
      },
      google: {
        apiKeyEnvVars: ['GOOGLE_GENERATIVE_AI_API_KEY'],
      },
      xai: {
        apiKeyEnvVars: ['XAI_API_KEY'],
        extraEnvVars: ['XAI_BASE_URL'],
      },
      'github-copilot': {
        apiKeyEnvVars: ['GITHUB_COPILOT_TOKEN', 'GITHUB_TOKEN'],
      },
      poe: {
        apiKeyEnvVars: ['POE_API_KEY'],
      },
      'opencode-go': {
        apiKeyEnvVars: ['OPENCODE_API_KEY'],
      },
      gitlab: {
        apiKeyEnvVars: ['GITLAB_TOKEN'],
        extraEnvVars: ['GITLAB_INSTANCE_URL'],
      },
    },
    defaultProvider: 'anthropic',
  },
  login: {
    providers: {
      openai: createLoginProviderConfig({
        providerId: 'openai',
        oauth: {
          tokenUrl: 'https://auth.openai.com/oauth/token',
          clientId: OPENAI_OAUTH_CLIENT_ID,
          requestFormat: 'json',
        },
      }),
      xai: createLoginProviderConfig({
        providerId: 'xai',
        oauth: {
          tokenUrl: 'https://auth.x.ai/oauth2/token',
          clientId: XAI_OAUTH_CLIENT_ID,
          requestFormat: 'form',
        },
      }),
      'github-copilot': createLoginProviderConfig({
        providerId: 'github-copilot',
      }),
      poe: createLoginProviderConfig({
        providerId: 'poe',
      }),
      'opencode-go': createLoginProviderConfig({
        providerId: 'opencode-go',
      }),
      gitlab: createLoginProviderConfig({
        providerId: 'gitlab',
        oauth: {
          tokenUrl: ({ token }) => {
            const enterpriseUrl =
              token.metadata?.enterpriseUrl ?? DEFAULT_GITLAB_INSTANCE_URL;
            return `${enterpriseUrl.replace(/\/+$/, '')}/oauth/token`;
          },
          clientId: ({ env }) =>
            isNonEmptyString(env.GITLAB_OAUTH_CLIENT_ID)
              ? env.GITLAB_OAUTH_CLIENT_ID
              : GITLAB_OAUTH_CLIENT_ID,
          requestFormat: 'form',
        },
      }),
    },
  },
};
