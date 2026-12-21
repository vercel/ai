import type {
  HarnessV2Authentication,
  HarnessV2LoginProviderAuthentication,
  HarnessV2LoginToken,
} from '@ai-sdk/harness';
import {
  isRecord,
  safeParseJSON,
  secureJsonParse,
} from '@ai-sdk/provider-utils';
import { randomBytes } from 'node:crypto';
import {
  chmod,
  mkdir,
  readFile,
  rename,
  unlink,
  writeFile,
} from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

/**
 * Environment variable holding a JSON blob mirroring Pi's `auth.json` file.
 */
export const PI_AUTH_JSON_ENV = 'PI_AUTH_JSON';

/**
 * Environment variable overriding Pi's agent configuration directory
 * (`~/.pi/agent` by default).
 */
export const PI_CODING_AGENT_DIR_ENV = 'PI_CODING_AGENT_DIR';

const RESERVED_OAUTH_FIELDS = new Set(['type', 'access', 'refresh', 'expires']);

/**
 * Returns whether an unknown value is a non-empty string.
 */
function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

/**
 * Expands a leading `~`, `~/...`, or (on `win32`) `~\...` in `value` against
 * `home`. Matches Pi's `auth.json` directory resolution: a single `~` alone,
 * or `~` followed by a path separator is expanded to the user's home
 * directory. Named-user paths (`~other/...`) and relative paths are left
 * unexpanded.
 */
function expandHomeDirectory(value: string, home: string): string {
  if (value === '~') return home;
  if (value.startsWith('~/')) {
    return join(home, value.slice(2));
  }
  if (process.platform === 'win32' && value.startsWith('~\\')) {
    return join(home, value.slice(2));
  }
  return value;
}

/**
 * Resolves the path to Pi's `auth.json` file on the host filesystem.
 */
export function resolvePiAuthFilePath(options: {
  readonly env: Readonly<Record<string, string | undefined>>;
}): string {
  const home = isNonEmptyString(options.env.HOME)
    ? options.env.HOME
    : homedir();
  const customDir = options.env[PI_CODING_AGENT_DIR_ENV];
  if (isNonEmptyString(customDir)) {
    return join(expandHomeDirectory(customDir, home), 'auth.json');
  }
  return join(home, '.pi', 'agent', 'auth.json');
}

/**
 * Extracts a normalized login token for `provider` from a parsed Pi `auth.json`
 * object, returning `undefined` when absent or not an OAuth entry.
 */
function extractPiOAuthToken(options: {
  readonly data: unknown;
  readonly provider: string;
}): HarnessV2LoginToken | undefined {
  const { data, provider } = options;
  if (!isRecord(data)) return;
  const entry = data[provider];
  if (!isRecord(entry)) return;
  if (entry.type !== 'oauth' || !isNonEmptyString(entry.access)) {
    return;
  }

  const metadata: Record<string, string> = Object.create(null);
  let hasMetadata = false;
  for (const [key, value] of Object.entries(entry)) {
    if (!RESERVED_OAUTH_FIELDS.has(key) && typeof value === 'string') {
      metadata[key] = value;
      hasMetadata = true;
    }
  }

  const token: {
    accessToken: string;
    refreshToken?: string;
    expiresAt?: number;
    metadata?: Readonly<Record<string, string>>;
  } = {
    accessToken: entry.access,
  };
  if (isNonEmptyString(entry.refresh)) {
    token.refreshToken = entry.refresh;
  }
  if (typeof entry.expires === 'number' && Number.isFinite(entry.expires)) {
    token.expiresAt = entry.expires;
  }
  if (hasMetadata) {
    token.metadata = metadata;
  }
  return token;
}

/**
 * Converts a normalized login token into a Pi `auth.json` provider entry,
 * preserving any existing non-OAuth fields on the entry.
 */
function toPiAuthJsonEntry(options: {
  readonly token: HarnessV2LoginToken;
  readonly existing?: unknown;
}): Record<string, unknown> {
  const entry: Record<string, unknown> = Object.create(null);
  if (isRecord(options.existing)) {
    Object.assign(entry, options.existing);
  }
  if (options.token.metadata != null) {
    Object.assign(entry, options.token.metadata);
  }
  entry.type = 'oauth';
  entry.access = options.token.accessToken;
  if (options.token.refreshToken != null) {
    entry.refresh = options.token.refreshToken;
  }
  if (options.token.expiresAt != null) {
    entry.expires = options.token.expiresAt;
  }
  return entry;
}

/**
 * Reads and parses Pi's `auth.json` file if it exists and contains a JSON
 * object.
 */
async function readPiAuthFile(options: {
  readonly filePath: string;
}): Promise<Record<string, unknown> | undefined> {
  let text: string;
  try {
    text = await readFile(options.filePath, 'utf8');
  } catch {
    return;
  }
  const parsed = await safeParseJSON({ text });
  if (!parsed.success || !isRecord(parsed.value)) {
    return;
  }
  return parsed.value;
}

/**
 * Atomically writes Pi's `auth.json` file with owner-only (`0o600`)
 * permissions.
 */
async function writePiAuthFileAtomic(options: {
  readonly filePath: string;
  readonly data: Record<string, unknown>;
}): Promise<void> {
  const dir = dirname(options.filePath);
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const tempPath = `${options.filePath}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`;
  const content = `${JSON.stringify(options.data, null, 2)}\n`;
  try {
    await writeFile(tempPath, content, { encoding: 'utf8', mode: 0o600 });
    await chmod(tempPath, 0o600);
    await rename(tempPath, options.filePath);
  } catch (error) {
    await unlink(tempPath).catch(() => {});
    throw error;
  }
}

/**
 * Builds a `HarnessV2LoginProviderAuthentication` backed by `PI_AUTH_JSON` and Pi's
 * `auth.json` host store for one provider.
 */
function createPiLoginProviderConfig(options: {
  readonly provider: string;
  readonly oauth?: HarnessV2LoginProviderAuthentication['oauth'];
}): HarnessV2LoginProviderAuthentication {
  const { provider, oauth } = options;
  const spec: {
    envVars: ReadonlyArray<string>;
    decodeEnv: HarnessV2LoginProviderAuthentication['decodeEnv'];
    encodeEnv: NonNullable<HarnessV2LoginProviderAuthentication['encodeEnv']>;
    oauth?: HarnessV2LoginProviderAuthentication['oauth'];
    hostUserStore: NonNullable<
      HarnessV2LoginProviderAuthentication['hostUserStore']
    >;
  } = {
    envVars: [PI_AUTH_JSON_ENV],
    decodeEnv({ env }) {
      const raw = env[PI_AUTH_JSON_ENV];
      if (!isNonEmptyString(raw)) return;
      let parsed: unknown;
      try {
        parsed = secureJsonParse(raw);
      } catch {
        return;
      }
      return extractPiOAuthToken({ data: parsed, provider });
    },
    encodeEnv({ token }) {
      return {
        [PI_AUTH_JSON_ENV]: JSON.stringify({
          [provider]: toPiAuthJsonEntry({ token }),
        }),
      };
    },
    hostUserStore: {
      async read({ env }) {
        const filePath = resolvePiAuthFilePath({ env });
        const data = await readPiAuthFile({ filePath });
        if (data == null) return;
        return extractPiOAuthToken({ data, provider });
      },
      async write({ token, env }) {
        const filePath = resolvePiAuthFilePath({ env });
        const existing = (await readPiAuthFile({ filePath })) ?? {};
        const next: Record<string, unknown> = Object.assign(
          Object.create(null),
          existing,
        );
        next[provider] = toPiAuthJsonEntry({
          token,
          existing: existing[provider],
        });
        await writePiAuthFileAtomic({ filePath, data: next });
      },
    },
  };
  if (oauth != null) {
    spec.oauth = oauth;
  }
  return spec;
}

/**
 * Declarative authentication specification for the Pi harness adapter.
 */
export const PI_AUTHENTICATION: HarnessV2Authentication = {
  direct: {
    defaultProvider: 'anthropic',
    providers: {
      anthropic: {
        apiKeyEnvVars: ['ANTHROPIC_API_KEY'],
        extraEnvVars: ['ANTHROPIC_BASE_URL'],
      },
      openai: {
        apiKeyEnvVars: ['OPENAI_API_KEY'],
        extraEnvVars: ['OPENAI_BASE_URL'],
      },
      google: {
        apiKeyEnvVars: ['GEMINI_API_KEY', 'GOOGLE_GENERATIVE_AI_API_KEY'],
        extraEnvVars: ['GEMINI_BASE_URL', 'GOOGLE_GENERATIVE_AI_BASE_URL'],
      },
      xai: {
        apiKeyEnvVars: ['XAI_API_KEY'],
        extraEnvVars: ['XAI_BASE_URL'],
      },
      groq: {
        apiKeyEnvVars: ['GROQ_API_KEY'],
        extraEnvVars: ['GROQ_BASE_URL'],
      },
      mistral: {
        apiKeyEnvVars: ['MISTRAL_API_KEY'],
        extraEnvVars: ['MISTRAL_BASE_URL'],
      },
      openrouter: {
        apiKeyEnvVars: ['OPENROUTER_API_KEY'],
        extraEnvVars: ['OPENROUTER_BASE_URL'],
      },
    },
  },
  login: {
    providers: {
      anthropic: createPiLoginProviderConfig({
        provider: 'anthropic',
        oauth: {
          tokenUrl: 'https://platform.claude.com/v1/oauth/token',
          clientId: '9d1c250a-e61b-44d9-88ed-5944d1962f5e',
          requestFormat: 'json',
        },
      }),
      'openai-codex': createPiLoginProviderConfig({
        provider: 'openai-codex',
        oauth: {
          tokenUrl: 'https://auth.openai.com/oauth/token',
          clientId: 'app_EMoamEEZ73f0CkXaXp7hrann',
          requestFormat: 'json',
        },
      }),
      'github-copilot': createPiLoginProviderConfig({
        provider: 'github-copilot',
      }),
    },
  },
};

/**
 * Returns the custom base URL for a direct provider from its resolved
 * environment variables, if configured.
 */
export function resolveDirectProviderBaseUrl(options: {
  readonly provider: string;
  readonly env: Readonly<Record<string, string>>;
}): string | undefined {
  const extraEnvVars =
    PI_AUTHENTICATION.direct?.providers[options.provider]?.extraEnvVars;
  if (extraEnvVars == null) return;
  for (const envVar of extraEnvVars) {
    const value = options.env[envVar];
    if (isNonEmptyString(value)) {
      return value;
    }
  }
}
