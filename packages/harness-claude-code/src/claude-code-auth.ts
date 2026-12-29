import {
  HarnessCapabilityUnsupportedError,
  type HarnessV2Authentication,
  type HarnessV2Log,
  type HarnessV2LoginHostUserStore,
  type HarnessV2LoginToken,
  type HarnessV2ReadonlyHostUserStore,
  type HarnessV2ResolvedAuthentication,
  type HarnessV2ScopedSandboxSession,
} from '@ai-sdk/harness';
import {
  createCredentialRequestTransformation,
  createCredentialRequestTransformations,
  generateSandboxCredentialPlaceholder,
  isMacOS,
  parseLoginTokenV2,
  readMacOSKeychainPassword,
} from '@ai-sdk/harness/utils';
import {
  isRecord,
  safeParseJSON,
  secureJsonParse,
} from '@ai-sdk/provider-utils';
import { exec, execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmod, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const execAsync = promisify(exec);

/**
 * Type of the adapter event that stores a session's credential placeholder.
 */
export const CLAUDE_CODE_CREDENTIAL_EVENT_TYPE =
  'harness:claude-code-credential';

/*
 * Anthropic-owned API and Claude Code OAuth constants. The OAuth token endpoint,
 * client ID, and macOS Keychain service name are defined in Anthropic's
 * `@anthropic-ai/claude-agent-sdk` package (`sdk.mjs`):
 * https://www.npmjs.com/package/@anthropic-ai/claude-agent-sdk
 * https://docs.anthropic.com/en/docs/claude-code/iam#authentication
 */
const DEFAULT_ANTHROPIC_BASE_URL = 'https://api.anthropic.com';
const CLAUDE_OAUTH_ENV_VAR = 'CLAUDE_CODE_OAUTH_JSON';
const CLAUDE_OAUTH_TOKEN_URL = 'https://platform.claude.com/v1/oauth/token';
const CLAUDE_OAUTH_CLIENT_ID = '9d1c250a-e61b-44d9-88ed-5944d1962f5e';
const CLAUDE_KEYCHAIN_SERVICE = 'Claude Code-credentials';
const CLAUDE_KEYCHAIN_DEFAULT_ACCOUNT = 'claude-code-user';

/**
 * Decoded Claude Code credential file or keychain JSON object.
 */
type ClaudeCredentialRecord = Record<string, unknown> & {
  /**
   * Nested OAuth credential entry managed by Claude Code.
   */
  readonly claudeAiOauth?: unknown;
};

/**
 * Decodes `CLAUDE_CODE_OAUTH_JSON` into a normalized login token.
 */
function decodeClaudeCodeOAuthEnv(options: {
  readonly env: Readonly<Record<string, string | undefined>>;
}): HarnessV2LoginToken | undefined {
  const raw = options.env[CLAUDE_OAUTH_ENV_VAR];
  if (raw == null || raw.length === 0) return;
  try {
    const parsed = secureJsonParse(raw);
    return parseLoginTokenV2({
      value:
        isRecord(parsed) && isRecord(parsed.claudeAiOauth)
          ? parsed.claudeAiOauth
          : parsed,
    });
  } catch {}
}

/**
 * Encodes a login token into `CLAUDE_CODE_OAUTH_JSON` in the same
 * `{ claudeAiOauth: ... }` shape used by `~/.claude/.credentials.json`.
 */
function encodeClaudeCodeOAuthEnv(options: {
  readonly token: HarnessV2LoginToken;
}): Readonly<Record<string, string>> {
  const oauthPayload: {
    accessToken: string;
    refreshToken?: string;
    expiresAt?: number;
  } = {
    accessToken: options.token.accessToken,
  };
  if (options.token.refreshToken != null) {
    oauthPayload.refreshToken = options.token.refreshToken;
  }
  if (options.token.expiresAt != null) {
    oauthPayload.expiresAt = options.token.expiresAt;
  }
  return {
    [CLAUDE_OAUTH_ENV_VAR]: JSON.stringify({ claudeAiOauth: oauthPayload }),
  };
}

/**
 * Safely parses a Claude Code credential JSON document into a record.
 */
async function parseClaudeCredentialRecord(options: {
  text: string;
}): Promise<ClaudeCredentialRecord | undefined> {
  const parsed = await safeParseJSON({ text: options.text });
  return parsed.success && isRecord(parsed.value) ? parsed.value : undefined;
}

/**
 * Merges updated OAuth token fields into an existing Claude credential record
 * while preserving unrelated fields.
 */
function mergeClaudeCredentialRecord(options: {
  existing?: ClaudeCredentialRecord;
  token: HarnessV2LoginToken;
}): ClaudeCredentialRecord {
  const existingOAuth = isRecord(options.existing?.claudeAiOauth)
    ? options.existing.claudeAiOauth
    : undefined;
  const mergedOAuth: Record<string, unknown> = Object.assign(
    Object.create(null),
    existingOAuth,
    { accessToken: options.token.accessToken },
  );
  if (options.token.refreshToken != null) {
    mergedOAuth.refreshToken = options.token.refreshToken;
  }
  if (options.token.expiresAt != null) {
    mergedOAuth.expiresAt = options.token.expiresAt;
  }
  return Object.assign(Object.create(null), options.existing, {
    claudeAiOauth: mergedOAuth,
  });
}

/**
 * Atomically writes a Claude credential record to disk with `0o600`
 * permissions.
 */
async function writeClaudeCredentialFile(options: {
  credentialPath: string;
  value: ClaudeCredentialRecord;
}): Promise<void> {
  await mkdir(dirname(options.credentialPath), { recursive: true });
  const temporaryPath = `${options.credentialPath}.${process.pid}.tmp`;
  await writeFile(
    temporaryPath,
    `${JSON.stringify(options.value, null, 2)}\n`,
    {
      mode: 0o600,
    },
  );
  await chmod(temporaryPath, 0o600);
  await rename(temporaryPath, options.credentialPath);
}

/**
 * Quotes one argument for `/usr/bin/security -i` stdin mode, rejecting control
 * characters that could split or terminate the command line.
 */
function quoteSecurityInteractiveArg(value: string): string {
  if (value.includes('\r') || value.includes('\n') || value.includes('\0')) {
    throw new Error(
      'macOS Keychain service and account must not contain newlines or NUL.',
    );
  }
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

/**
 * Writes a password entry into the macOS Keychain via `/usr/bin/security -i`,
 * passing the hex-encoded secret over stdin rather than process arguments.
 */
async function writeMacOSKeychainPassword(options: {
  service: string;
  account: string;
  password: string;
}): Promise<void> {
  const hexPassword = Buffer.from(options.password, 'utf8').toString('hex');
  const command = `add-generic-password -U -s ${quoteSecurityInteractiveArg(options.service)} -a ${quoteSecurityInteractiveArg(options.account)} -X ${hexPassword}\n`;

  await new Promise<void>((resolveWrite, rejectWrite) => {
    const child = spawn('/usr/bin/security', ['-i'], {
      stdio: ['pipe', 'ignore', 'pipe'],
    });
    const stderrChunks: Buffer[] = [];
    child.stderr.on('data', chunk => {
      stderrChunks.push(Buffer.from(chunk));
    });
    child.on('error', rejectWrite);
    child.on('close', code => {
      if (code === 0) {
        resolveWrite();
        return;
      }
      const stderr = Buffer.concat(stderrChunks).toString('utf8').trim();
      rejectWrite(
        new Error(
          stderr.length > 0
            ? `/usr/bin/security exited with code ${code}: ${stderr}`
            : `/usr/bin/security exited with code ${code}.`,
        ),
      );
    });
    child.stdin.end(command, 'utf8');
  });
}

/**
 * Derives the macOS Keychain service name for Claude Code credentials.
 * Uses the base service name by default, or appends the first 8 hex characters
 * of the SHA-256 hash of the NFC-normalized `CLAUDE_CONFIG_DIR` when set.
 */
function getClaudeKeychainService(options: {
  readonly env: Readonly<Record<string, string | undefined>>;
}): string {
  const customConfigDir = options.env.CLAUDE_CONFIG_DIR;
  if (customConfigDir == null || customConfigDir.length === 0) {
    return CLAUDE_KEYCHAIN_SERVICE;
  }
  const suffix = createHash('sha256')
    .update(customConfigDir.normalize('NFC'))
    .digest('hex')
    .slice(0, 8);
  return `${CLAUDE_KEYCHAIN_SERVICE}-${suffix}`;
}

/**
 * Returns the ordered macOS Keychain account names to query for Claude Code
 * credentials: `'claude-code-user'` first, then `env.USER` as a fallback for
 * credentials written by earlier Claude Code versions.
 */
function getClaudeKeychainAccounts(options: {
  readonly env: Readonly<Record<string, string | undefined>>;
}): readonly string[] {
  const accounts: string[] = [CLAUDE_KEYCHAIN_DEFAULT_ACCOUNT];
  const fallbackUser = options.env.USER;
  if (
    fallbackUser != null &&
    fallbackUser.length > 0 &&
    fallbackUser !== CLAUDE_KEYCHAIN_DEFAULT_ACCOUNT
  ) {
    accounts.push(fallbackUser);
  }
  return accounts;
}

/**
 * Looks up the first valid Claude Code credential record in the macOS Keychain
 * across the candidate accounts, returning the matched service, account,
 * record, and parsed login token.
 */
async function readClaudeKeychainCredential(options: {
  readonly service: string;
  readonly accounts: readonly string[];
  readonly readKeychain: (options: {
    service: string;
    account: string;
  }) => Promise<string | undefined>;
}): Promise<
  | {
      readonly service: string;
      readonly account: string;
      readonly record: ClaudeCredentialRecord;
      readonly token: HarnessV2LoginToken;
    }
  | undefined
> {
  for (const account of options.accounts) {
    const keychainText = await options.readKeychain({
      service: options.service,
      account,
    });
    if (keychainText == null) continue;
    const record = await parseClaudeCredentialRecord({ text: keychainText });
    if (record == null) continue;
    const token = parseLoginTokenV2({
      value: record.claudeAiOauth ?? record,
    });
    if (token != null) {
      return {
        service: options.service,
        account,
        record,
        token,
      };
    }
  }
  return undefined;
}

/**
 * Creates a host user credential store for Claude Code that reads and writes
 * `${CLAUDE_CONFIG_DIR ?? ~/.claude}/.credentials.json` atomically (`0o600`),
 * with a macOS Keychain fallback.
 */
export function createClaudeCodeHostUserStore(
  options: {
    readonly homeDirectory?: string;
    readonly platform?: NodeJS.Platform;
    readonly readKeychainPassword?: (options: {
      service: string;
      account: string;
    }) => Promise<string | undefined>;
    readonly writeKeychainPassword?: (options: {
      service: string;
      account: string;
      password: string;
    }) => Promise<void>;
  } = {},
): HarnessV2LoginHostUserStore {
  const getHomeDirectory = () => options.homeDirectory ?? homedir();
  const getPlatform = () => options.platform ?? process.platform;
  const readKeychain =
    options.readKeychainPassword ?? readMacOSKeychainPassword;
  const writeKeychain =
    options.writeKeychainPassword ?? writeMacOSKeychainPassword;

  return {
    async read({ env }) {
      const homeDirectory = getHomeDirectory();
      const defaultConfigDirectory = resolve(join(homeDirectory, '.claude'));
      const configDirectory = resolve(
        env.CLAUDE_CONFIG_DIR != null && env.CLAUDE_CONFIG_DIR.length > 0
          ? env.CLAUDE_CONFIG_DIR
          : defaultConfigDirectory,
      );
      const credentialPath = join(configDirectory, '.credentials.json');

      const fileText = await readFile(credentialPath, 'utf8').catch(
        () => undefined,
      );
      if (fileText != null) {
        const record = await parseClaudeCredentialRecord({ text: fileText });
        if (record != null) {
          const token = parseLoginTokenV2({
            value: record.claudeAiOauth ?? record,
          });
          if (token != null) return token;
        }
      }

      if (!isMacOS(getPlatform())) return;

      const keychainMatch = await readClaudeKeychainCredential({
        service: getClaudeKeychainService({ env }),
        accounts: getClaudeKeychainAccounts({ env }),
        readKeychain,
      });
      return keychainMatch?.token;
    },

    async write({ token, env }) {
      const homeDirectory = getHomeDirectory();
      const defaultConfigDirectory = resolve(join(homeDirectory, '.claude'));
      const configDirectory = resolve(
        env.CLAUDE_CONFIG_DIR != null && env.CLAUDE_CONFIG_DIR.length > 0
          ? env.CLAUDE_CONFIG_DIR
          : defaultConfigDirectory,
      );
      const credentialPath = join(configDirectory, '.credentials.json');

      const fileText = await readFile(credentialPath, 'utf8').catch(
        () => undefined,
      );
      if (fileText != null) {
        const existing = await parseClaudeCredentialRecord({ text: fileText });
        if (
          existing != null &&
          parseLoginTokenV2({
            value: existing.claudeAiOauth ?? existing,
          }) != null
        ) {
          await writeClaudeCredentialFile({
            credentialPath,
            value: mergeClaudeCredentialRecord({ existing, token }),
          });
          return;
        }
      }

      if (isMacOS(getPlatform())) {
        const keychainMatch = await readClaudeKeychainCredential({
          service: getClaudeKeychainService({ env }),
          accounts: getClaudeKeychainAccounts({ env }),
          readKeychain,
        });
        if (keychainMatch != null) {
          await writeKeychain({
            service: keychainMatch.service,
            account: keychainMatch.account,
            password: JSON.stringify(
              mergeClaudeCredentialRecord({
                existing: keychainMatch.record,
                token,
              }),
            ),
          });
          return;
        }
      }

      await writeClaudeCredentialFile({
        credentialPath,
        value: mergeClaudeCredentialRecord({ token }),
      });
    },
  };
}

/**
 * Resolves the Claude Code configuration directory, honoring
 * `CLAUDE_CONFIG_DIR` when non-empty and falling back to `~/.claude`.
 */
function resolveClaudeConfigDirectory(options: {
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly homeDirectory?: string;
}): string | undefined {
  const configuredDirectory = options.env.CLAUDE_CONFIG_DIR;
  if (configuredDirectory != null && configuredDirectory.length > 0) {
    return resolve(configuredDirectory);
  }
  const homeDirectory = options.homeDirectory ?? homedir();
  if (!homeDirectory) return;
  return resolve(join(homeDirectory, '.claude'));
}

/**
 * Merges caller-provided environment overrides on top of `process.env` so
 * helper-specific variables from `auth.env` take precedence while preserving
 * host shell variables such as `PATH`, `HOME`, and `ComSpec`.
 */
function buildApiKeyHelperEnv(options: {
  readonly env: Readonly<Record<string, string | undefined>>;
}): NodeJS.ProcessEnv {
  const merged: NodeJS.ProcessEnv = { ...process.env };
  for (const [key, value] of Object.entries(options.env)) {
    if (value !== undefined) {
      merged[key] = value;
    }
  }
  return merged;
}

/**
 * Runs an executable directly with arguments and returns its UTF-8 stdout.
 */
type RunExecFile = (options: {
  readonly file: string;
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string | undefined>>;
}) => Promise<string>;

/**
 * Runs a shell command string through the platform system shell and returns
 * its UTF-8 stdout.
 */
type RunSystemShell = (options: {
  readonly command: string;
  readonly env: Readonly<Record<string, string | undefined>>;
}) => Promise<string>;

/**
 * Default `execFile` runner for invoking `sh` with `windowsHide` enabled.
 */
async function defaultRunExecFile(options: {
  readonly file: string;
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string | undefined>>;
}): Promise<string> {
  const { stdout } = await execFileAsync(options.file, [...options.args], {
    encoding: 'utf8',
    env: buildApiKeyHelperEnv({ env: options.env }),
    windowsHide: true,
  });
  return stdout;
}

/**
 * Default `exec` runner for invoking the platform system shell with
 * `windowsHide` enabled.
 */
async function defaultRunSystemShell(options: {
  readonly command: string;
  readonly env: Readonly<Record<string, string | undefined>>;
}): Promise<string> {
  const { stdout } = await execAsync(options.command, {
    encoding: 'utf8',
    env: buildApiKeyHelperEnv({ env: options.env }),
    windowsHide: true,
  });
  return stdout;
}

/**
 * Runs a Claude Code `apiKeyHelper` command, preserving `sh`-based helpers
 * when `sh` is on `PATH` and falling back to the system shell (`/bin/sh` on
 * macOS/Linux, `cmd.exe` on Windows) only when `sh` cannot be found
 * (`ENOENT`), so a failing helper is never executed twice.
 */
async function runApiKeyHelperCommand(options: {
  readonly command: string;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly runExecFile?: RunExecFile;
  readonly runSystemShell?: RunSystemShell;
}): Promise<string | undefined> {
  const runExecFile = options.runExecFile ?? defaultRunExecFile;
  const runSystemShell = options.runSystemShell ?? defaultRunSystemShell;

  try {
    let output: string;
    try {
      output = await runExecFile({
        file: 'sh',
        args: ['-c', options.command],
        env: options.env,
      });
    } catch (error) {
      if (
        !(error instanceof Error) ||
        !('code' in error) ||
        error.code !== 'ENOENT'
      ) {
        return;
      }
      output = await runSystemShell({
        command: options.command,
        env: options.env,
      });
    }
    const trimmed = output.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  } catch {}
}

/**
 * Creates a local host user direct API-key store for Claude Code that reads
 * the `apiKeyHelper` setting from `${CLAUDE_CONFIG_DIR ?? ~/.claude}/settings.json`
 * and executes it through the platform shell.
 */
export function createClaudeCodeDirectHostUserStore(
  options: {
    readonly homeDirectory?: string;
    readonly runExecFile?: RunExecFile;
    readonly runSystemShell?: RunSystemShell;
  } = {},
): HarnessV2ReadonlyHostUserStore<string> {
  return {
    async read({ env }) {
      const configDirectory = resolveClaudeConfigDirectory({
        env,
        homeDirectory: options.homeDirectory,
      });
      if (configDirectory == null) return;

      const settingsPath = join(configDirectory, 'settings.json');
      const raw = await readFile(settingsPath, 'utf8').catch(() => undefined);
      if (raw == null) return;

      const parsed = await safeParseJSON({ text: raw });
      if (!parsed.success || !isRecord(parsed.value)) return;

      const command = parsed.value.apiKeyHelper;
      if (typeof command !== 'string' || command.length === 0) {
        return;
      }

      return runApiKeyHelperCommand({
        command,
        env,
        runExecFile: options.runExecFile,
        runSystemShell: options.runSystemShell,
      });
    },
  };
}

/**
 * Declarative authentication specification for the Claude Code harness adapter.
 */
export const CLAUDE_CODE_AUTHENTICATION: HarnessV2Authentication = {
  direct: {
    providers: {
      anthropic: {
        apiKeyEnvVars: ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN'],
        extraEnvVars: ['ANTHROPIC_BASE_URL'],
        hostUserStore: createClaudeCodeDirectHostUserStore(),
      },
    },
    defaultProvider: 'anthropic',
  },
  login: {
    providers: {
      claude: {
        envVars: [CLAUDE_OAUTH_ENV_VAR],
        decodeEnv: decodeClaudeCodeOAuthEnv,
        encodeEnv: encodeClaudeCodeOAuthEnv,
        oauth: {
          tokenUrl: CLAUDE_OAUTH_TOKEN_URL,
          clientId: CLAUDE_OAUTH_CLIENT_ID,
          requestFormat: 'json',
        },
        hostUserStore: createClaudeCodeHostUserStore(),
      },
    },
    defaultProvider: 'claude',
  },
};

/**
 * Lets the sandbox's `claude` process authenticate without the real credential
 * entering the sandbox: the process gets a placeholder, and the sandbox proxy
 * replaces it with the real credential on requests to the API. The placeholder
 * is stored once per session, so later drives reuse the same proxy rule.
 * Returns the process's environment for the API.
 */
export async function prepareClaudeCodeSandboxAuth(options: {
  /**
   * Scoped sandbox session the `claude` process runs in.
   */
  sandboxSession: HarnessV2ScopedSandboxSession;

  /**
   * Session log that stores the placeholder.
   */
  log: HarnessV2Log;

  /**
   * Resolved authentication for the drive.
   */
  authentication: HarnessV2ResolvedAuthentication;

  /**
   * Optional additional HTTP headers to inject on model API requests.
   */
  headers?: Readonly<Record<string, string>>;
}): Promise<Record<string, string>> {
  const { sandboxSession, log, authentication, headers } = options;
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

  const placeholder = await getCredentialPlaceholder({ log });

  switch (authentication.mode) {
    case 'ai-gateway': {
      const apiKey = authentication.apiKey ?? authentication.oidcToken;
      await sandboxSession.addRequestTransformations(
        createCredentialRequestTransformations({
          matchUrl: authentication.baseUrl,
          matchHeaders: { 'x-api-key': placeholder },
          transformHeaders: { ...headers, 'x-api-key': apiKey },
          routes: [
            { method: ['POST'], path: '/v1/messages' },
            { method: ['POST'], path: '/v1/messages/count_tokens' },
            { method: ['GET'], path: '/v1/models' },
          ],
        }),
      );
      return {
        ANTHROPIC_BASE_URL: authentication.baseUrl,
        ANTHROPIC_API_KEY: placeholder,
      };
    }

    case 'direct': {
      const baseUrl =
        authentication.env.ANTHROPIC_BASE_URL ?? DEFAULT_ANTHROPIC_BASE_URL;
      const anthropicApiKey = authentication.env.ANTHROPIC_API_KEY;
      if (anthropicApiKey != null && anthropicApiKey.length > 0) {
        await sandboxSession.addRequestTransformations([
          createCredentialRequestTransformation({
            matchUrl: baseUrl,
            matchHeaders: { 'x-api-key': placeholder },
            transformHeaders: { ...headers, 'x-api-key': anthropicApiKey },
          }),
        ]);
        return {
          ANTHROPIC_BASE_URL: baseUrl,
          ANTHROPIC_API_KEY: placeholder,
        };
      }

      const authToken =
        authentication.env.ANTHROPIC_AUTH_TOKEN ?? authentication.apiKey;
      await sandboxSession.addRequestTransformations([
        createCredentialRequestTransformation({
          matchUrl: baseUrl,
          matchHeaders: { Authorization: `Bearer ${placeholder}` },
          transformHeaders: {
            ...headers,
            Authorization: `Bearer ${authToken}`,
          },
        }),
      ]);
      return {
        ANTHROPIC_BASE_URL: baseUrl,
        ANTHROPIC_AUTH_TOKEN: placeholder,
      };
    }

    case 'login': {
      await sandboxSession.addRequestTransformations([
        createCredentialRequestTransformation({
          matchUrl: DEFAULT_ANTHROPIC_BASE_URL,
          matchHeaders: { Authorization: `Bearer ${placeholder}` },
          transformHeaders: {
            ...headers,
            Authorization: `Bearer ${authentication.token.accessToken}`,
          },
        }),
      ]);
      return {
        ANTHROPIC_BASE_URL: DEFAULT_ANTHROPIC_BASE_URL,
        CLAUDE_CODE_OAUTH_TOKEN: placeholder,
      };
    }
  }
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
