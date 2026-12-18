import {
  HarnessCapabilityUnsupportedError,
  type HarnessV2Authentication,
  type HarnessV2Log,
  type HarnessV2LoginProviderAuthentication,
  type HarnessV2LoginToken,
  type HarnessV2ResolvedAuthentication,
  type HarnessV2ScopedSandboxSession,
} from '@ai-sdk/harness';
import {
  createCredentialRequestTransformation,
  generateSandboxCredentialPlaceholder,
  isLinux,
  isMacOS,
  isWindows,
  parseLoginTokenV2,
  readLinuxSecretServicePassword,
  readMacOSKeychainPassword,
  readWindowsCredentialManagerPassword,
} from '@ai-sdk/harness/utils';
import {
  isRecord,
  safeParseJSON,
  secureJsonParse,
} from '@ai-sdk/provider-utils';
import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import {
  chmod,
  mkdir,
  readFile,
  realpath,
  rename,
  unlink,
  writeFile,
} from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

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

/**
 * Environment variable that carries a serialized Codex login credential JSON
 * document.
 */
export const CODEX_AUTH_JSON_ENV_VAR = 'CODEX_AUTH_JSON';

/**
 * OAuth2 token endpoint for Codex (ChatGPT) login refreshes.
 */
export const CODEX_OAUTH_TOKEN_URL = 'https://auth.openai.com/oauth/token';

/**
 * OAuth2 client ID for Codex (ChatGPT) login refreshes.
 */
export const CODEX_OAUTH_CLIENT_ID = 'app_EMoamEEZ73f0CkXaXp7hrann';

/**
 * OS keyring service name used by the Codex CLI.
 */
export const CODEX_KEYRING_SERVICE = 'Codex Auth';

/**
 * Base URL of the ChatGPT Codex backend API used with subscription login
 * tokens.
 */
export const CHATGPT_CODEX_BASE_URL = 'https://chatgpt.com/backend-api/codex';

const DEFAULT_OPENAI_BASE_URL = 'https://api.openai.com/v1';

/**
 * Keyring adapter for reading and writing serialized credentials in an OS
 * credential store.
 */
export type CodexKeyring = {
  read(options: {
    service: string;
    account: string;
  }): Promise<string | undefined>;
  write(options: {
    service: string;
    account: string;
    value: string;
  }): Promise<void>;
};

/**
 * Options for `createCodexHostUserStore`.
 */
export type CodexHostUserStoreOptions = {
  /**
   * Override for the user's home directory (`~/.codex`).
   */
  readonly homeDirectory?: string;

  /**
   * Override for `process.platform` when selecting the OS credential store and
   * computing keyring account hashes.
   */
  readonly platform?: NodeJS.Platform;

  /**
   * Override for the OS keyring reader/writer.
   */
  readonly keyring?: CodexKeyring;

  /**
   * Override for `realpath` when canonicalizing `CODEX_HOME` for keyring
   * account lookups.
   */
  readonly resolveRealpath?: (path: string) => Promise<string>;
};

/**
 * Credential storage mode configured via `cli_auth_credentials_store` in
 * `config.toml`.
 */
type CodexCredentialsStoreMode = 'file' | 'keyring' | 'auto' | 'ephemeral';

/**
 * Returns true when `value` is a non-empty string.
 */
function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

/**
 * Synchronously parses a JSON string into a plain record using
 * `secureJsonParse`, returning `undefined` on invalid JSON or non-objects.
 */
function parseJsonRecordSync(options: {
  text: string;
}): Record<string, unknown> | undefined {
  try {
    const parsed = secureJsonParse(options.text);
    return isRecord(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Asynchronously parses a JSON string into a plain record using
 * `safeParseJSON`, returning `undefined` on invalid JSON or non-objects.
 */
async function parseJsonRecord(options: {
  text: string;
}): Promise<Record<string, unknown> | undefined> {
  const parsed = await safeParseJSON({ text: options.text });
  return parsed.success && isRecord(parsed.value) ? parsed.value : undefined;
}

/**
 * Extracts the `exp` claim from a JWT as epoch milliseconds without verifying
 * the signature.
 */
function getJwtExpiresAtSync(options: { token: string }): number | undefined {
  const segments = options.token.split('.');
  if (segments.length !== 3) return;
  const payload = parseJsonRecordSync({
    text: Buffer.from(segments[1], 'base64url').toString('utf8'),
  });
  const exp = payload?.exp;
  return typeof exp === 'number' && Number.isFinite(exp)
    ? exp * 1000
    : undefined;
}

/**
 * Constructs a `HarnessV2LoginToken` with optional fields assigned only when
 * present.
 */
function buildLoginToken(options: {
  accessToken: string;
  refreshToken?: string;
  expiresAt?: number;
  metadata?: Record<string, string>;
}): HarnessV2LoginToken {
  const token: {
    accessToken: string;
    refreshToken?: string;
    expiresAt?: number;
    metadata?: Record<string, string>;
  } = { accessToken: options.accessToken };
  if (options.refreshToken != null) token.refreshToken = options.refreshToken;
  if (options.expiresAt != null) token.expiresAt = options.expiresAt;
  if (options.metadata != null && Object.keys(options.metadata).length > 0) {
    token.metadata = options.metadata;
  }
  return token;
}

/**
 * Returns true when a Codex CLI `auth.json` / keyring document resolves to
 * ChatGPT OAuth mode, matching Codex's `AuthDotJson::resolved_mode()`.
 */
function isCodexChatgptAuthMode(options: {
  document: Record<string, unknown>;
}): boolean {
  const { document } = options;
  if (document.auth_mode != null) {
    return document.auth_mode === 'chatgpt';
  }
  return (
    document.OPENAI_API_KEY == null &&
    document.personal_access_token == null &&
    document.bedrock_api_key == null &&
    document.bedrock_access_keys == null
  );
}

/**
 * Decodes the Codex CLI's `auth.json` / keyring document format.
 */
function decodeCodexNativeDocument(options: {
  document: Record<string, unknown>;
}): HarnessV2LoginToken | undefined {
  const { document } = options;
  if (!isCodexChatgptAuthMode({ document }) || !isRecord(document.tokens)) {
    return;
  }
  const tokens = document.tokens;
  if (!isNonEmptyString(tokens.access_token)) {
    return;
  }
  const expiresAt = getJwtExpiresAtSync({ token: tokens.access_token });
  const metadata: Record<string, string> = Object.create(null);
  if (isNonEmptyString(tokens.account_id)) {
    metadata.accountId = tokens.account_id;
  }
  return buildLoginToken({
    accessToken: tokens.access_token,
    refreshToken: isNonEmptyString(tokens.refresh_token)
      ? tokens.refresh_token
      : undefined,
    expiresAt,
    metadata,
  });
}

/**
 * Updates a Codex CLI `auth.json` / keyring document with a refreshed login
 * token while preserving unrelated fields.
 */
function encodeCodexNativeDocument(options: {
  token: HarnessV2LoginToken;
  existing?: Record<string, unknown>;
}): Record<string, unknown> {
  const { token, existing } = options;
  const existingTokens = isRecord(existing?.tokens) ? existing.tokens : {};
  const nextTokens: Record<string, unknown> = Object.assign(
    Object.create(null),
    {
      ...existingTokens,
      access_token: token.accessToken,
    },
  );
  if (token.refreshToken != null) nextTokens.refresh_token = token.refreshToken;
  if (token.metadata?.accountId != null) {
    nextTokens.account_id = token.metadata.accountId;
  }
  return Object.assign(Object.create(null), {
    ...existing,
    auth_mode: existing?.auth_mode ?? 'chatgpt',
    tokens: nextTokens,
    last_refresh: new Date().toISOString(),
  });
}

/**
 * Decodes `CODEX_AUTH_JSON` into a normalized login token, supporting both the
 * native Codex CLI `auth.json` format and the normalized `HarnessV2LoginToken`
 * shape.
 */
function decodeCodexAuthEnv(options: {
  readonly env: Readonly<Record<string, string | undefined>>;
}): HarnessV2LoginToken | undefined {
  const raw = options.env[CODEX_AUTH_JSON_ENV_VAR];
  if (!isNonEmptyString(raw)) return;
  const document = parseJsonRecordSync({ text: raw });
  if (document == null) return;

  const nativeToken = decodeCodexNativeDocument({ document });
  if (nativeToken != null) return nativeToken;

  const normalized = parseLoginTokenV2({ value: document });
  if (normalized == null) return;
  if (normalized.expiresAt != null) return normalized;

  const jwtExpiresAt = getJwtExpiresAtSync({ token: normalized.accessToken });
  return jwtExpiresAt == null
    ? normalized
    : { ...normalized, expiresAt: jwtExpiresAt };
}

/**
 * Encodes a login token into `CODEX_AUTH_JSON` using the native Codex CLI
 * `auth.json` shape.
 */
function encodeCodexAuthEnv(options: {
  readonly token: HarnessV2LoginToken;
}): Readonly<Record<string, string>> {
  const tokens: Record<string, string> = Object.create(null);
  tokens.access_token = options.token.accessToken;
  if (options.token.refreshToken != null) {
    tokens.refresh_token = options.token.refreshToken;
  }
  if (options.token.metadata?.accountId != null) {
    tokens.account_id = options.token.metadata.accountId;
  }
  return {
    [CODEX_AUTH_JSON_ENV_VAR]: JSON.stringify({
      auth_mode: 'chatgpt',
      tokens,
    }),
  };
}

/**
 * Reads and parses a JSON file as a plain record, returning `undefined` if the
 * file cannot be read or is not a JSON object.
 */
async function readJsonFile(options: {
  filePath: string;
}): Promise<Record<string, unknown> | undefined> {
  const text = await readFile(options.filePath, 'utf8').catch(() => undefined);
  return text == null ? undefined : parseJsonRecord({ text });
}

/**
 * Atomically writes a JSON object to disk with mode `0o600`.
 */
async function writeJsonFile(options: {
  filePath: string;
  value: Record<string, unknown>;
}): Promise<void> {
  await mkdir(dirname(options.filePath), { recursive: true, mode: 0o700 });
  const temporaryPath = `${options.filePath}.${randomUUID()}.tmp`;
  try {
    await writeFile(
      temporaryPath,
      `${JSON.stringify(options.value, null, 2)}\n`,
      { mode: 0o600, flag: 'wx' },
    );
    await chmod(temporaryPath, 0o600);
    await rename(temporaryPath, options.filePath);
  } finally {
    await unlink(temporaryPath).catch(() => {});
  }
}

/**
 * Reads `cli_auth_credentials_store` from `${codexHome}/config.toml`.
 */
async function readCodexCredentialsStoreMode(options: {
  codexHome: string;
}): Promise<CodexCredentialsStoreMode> {
  const config = await readFile(
    join(options.codexHome, 'config.toml'),
    'utf8',
  ).catch(() => '');
  for (const line of config.split(/\r?\n/)) {
    if (line.trimStart().startsWith('[')) break;
    const match =
      /^\s*cli_auth_credentials_store\s*=\s*["'](file|keyring|auto|ephemeral)["']\s*(?:#.*)?$/.exec(
        line,
      );
    if (match) {
      return match[1] as CodexCredentialsStoreMode;
    }
  }
  return 'file';
}

/**
 * Formats a resolved Windows path with the extended-length prefix produced by
 * Rust's `std::fs::canonicalize`: `\\?\` for drive paths and `\\?\UNC\` for
 * UNC paths. Paths that already carry a `\\?\` or `\\.\` prefix are returned
 * unchanged.
 */
function toWindowsExtendedLengthPath(options: {
  readonly path: string;
}): string {
  const normalized = options.path.replace(/\//g, '\\');
  if (normalized.startsWith('\\\\?\\') || normalized.startsWith('\\\\.\\')) {
    return normalized;
  }
  if (normalized.startsWith('\\\\')) {
    return `\\\\?\\UNC\\${normalized.slice(2)}`;
  }
  if (/^[A-Za-z]:\\/.test(normalized)) {
    return `\\\\?\\${normalized}`;
  }
  return options.path;
}

/**
 * Computes the OS keyring account identifier used by the Codex CLI for a given
 * `codexHome` directory (`cli|` + first 16 hex chars of SHA-256 of the
 * canonicalized path). On Windows, adds Rust's extended-length path prefix
 * (`\\?\` or `\\?\UNC\`) when `realpath` succeeds, and falls back to hashing
 * the unresolved path when `realpath` fails.
 */
async function computeCodexKeyringAccount(options: {
  readonly codexHome: string;
  readonly platform?: NodeJS.Platform;
  readonly resolveRealpath?: (path: string) => Promise<string>;
}): Promise<string> {
  const platform = options.platform ?? process.platform;
  const resolveRealpath = options.resolveRealpath ?? realpath;

  let canonicalHome: string;
  try {
    const resolved = await resolveRealpath(options.codexHome);
    canonicalHome = isWindows(platform)
      ? toWindowsExtendedLengthPath({ path: resolved })
      : resolved;
  } catch {
    canonicalHome = options.codexHome;
  }

  return `cli|${createHash('sha256').update(canonicalHome).digest('hex').slice(0, 16)}`;
}

/**
 * Quotes a string argument for macOS `/usr/bin/security -i`, rejecting control
 * characters that could split or terminate the command line.
 */
function securityQuote(options: { value: string }): string {
  if (
    options.value.includes('\r') ||
    options.value.includes('\n') ||
    options.value.includes('\0')
  ) {
    throw new Error(
      'macOS Keychain service and account must not contain newlines or NUL.',
    );
  }
  return `"${options.value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

/**
 * Spawns a local credential store helper command and pipes `input` to its
 * standard input.
 */
async function runCommandWithInput(options: {
  command: string;
  args: string[];
  input: string;
  env?: NodeJS.ProcessEnv;
}): Promise<void> {
  await new Promise<void>((resolvePromise, reject) => {
    const spawnOptions: {
      stdio: ['pipe', 'ignore', 'ignore'];
      env?: NodeJS.ProcessEnv;
    } = { stdio: ['pipe', 'ignore', 'ignore'] };
    if (options.env != null) spawnOptions.env = options.env;
    const child = spawn(options.command, options.args, spawnOptions);
    child.once('error', () =>
      reject(new Error('Unable to access the OS credential store.')),
    );
    child.once('close', code => {
      if (code !== 0) {
        reject(new Error('Unable to update the OS credential store.'));
        return;
      }
      resolvePromise();
    });
    child.stdin.on('error', () =>
      reject(new Error('Unable to update the OS credential store.')),
    );
    child.stdin.end(options.input);
  });
}

/**
 * Creates a platform-specific OS keyring reader/writer.
 */
function createOsKeyring(options: {
  platform: NodeJS.Platform;
}): CodexKeyring | undefined {
  if (isMacOS(options.platform)) {
    return {
      read: ({ service, account }) =>
        readMacOSKeychainPassword({ service, account }),
      write: ({ service, account, value }) =>
        runCommandWithInput({
          command: '/usr/bin/security',
          args: ['-i'],
          input: `add-generic-password -U -s ${securityQuote({ value: service })} -a ${securityQuote({ value: account })} -X ${Buffer.from(value, 'utf8').toString('hex')}\n`,
        }),
    };
  }
  if (isLinux(options.platform)) {
    return {
      read: ({ service, account }) =>
        readLinuxSecretServicePassword({
          attributes: { service, username: account, target: 'default' },
        }),
      write: ({ service, account, value }) =>
        runCommandWithInput({
          command: 'secret-tool',
          args: [
            'store',
            '--label',
            `${account}@${service}:default`,
            'service',
            service,
            'username',
            account,
            'target',
            'default',
            'application',
            'rust-keyring',
          ],
          input: value,
        }),
    };
  }
  if (isWindows(options.platform)) {
    return {
      read: ({ service, account }) =>
        readWindowsCredentialManagerPassword({
          targetName: `${account}.${service}`,
        }),
      async write({ service, account, value }) {
        const source = `
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class CodexCredentialManager {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public struct Credential {
    public UInt32 Flags; public UInt32 Type; public string TargetName;
    public string Comment; public System.Runtime.InteropServices.ComTypes.FILETIME LastWritten;
    public UInt32 CredentialBlobSize; public IntPtr CredentialBlob;
    public UInt32 Persist; public UInt32 AttributeCount; public IntPtr Attributes;
    public string TargetAlias; public string UserName;
  }
  [DllImport("advapi32.dll", EntryPoint = "CredWriteW", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern bool CredWrite(ref Credential credential, UInt32 flags);
  public static void Write(string target, string userName, string value) {
    byte[] bytes = Encoding.Unicode.GetBytes(value);
    IntPtr blob = Marshal.AllocHGlobal(bytes.Length);
    try {
      Marshal.Copy(bytes, 0, blob, bytes.Length);
      Credential credential = new Credential {
        Type = 1, TargetName = target, CredentialBlobSize = (UInt32)bytes.Length,
        CredentialBlob = blob, Persist = 3, UserName = userName
      };
      if (!CredWrite(ref credential, 0)) throw new System.ComponentModel.Win32Exception();
    } finally { Marshal.FreeHGlobal(blob); }
  }
}`;
        await runCommandWithInput({
          command: 'powershell.exe',
          args: [
            '-NoProfile',
            '-NonInteractive',
            '-Command',
            'Add-Type -TypeDefinition $env:AI_SDK_CODEX_CREDENTIAL_SOURCE; $value = [Console]::In.ReadToEnd(); [CodexCredentialManager]::Write($env:AI_SDK_CODEX_CREDENTIAL_TARGET, $env:AI_SDK_CODEX_CREDENTIAL_USER, $value)',
          ],
          input: value,
          env: {
            ...process.env,
            AI_SDK_CODEX_CREDENTIAL_SOURCE: source,
            AI_SDK_CODEX_CREDENTIAL_TARGET: `${account}.${service}`,
            AI_SDK_CODEX_CREDENTIAL_USER: account,
          },
        });
      },
    };
  }
}

/**
 * Creates a host user credential store for the Codex CLI that reads and writes
 * `${CODEX_HOME ?? ~/.codex}/auth.json` and/or the OS keyring according to
 * `cli_auth_credentials_store` in `${CODEX_HOME}/config.toml`.
 */
export function createCodexHostUserStore(
  options: CodexHostUserStoreOptions = {},
): NonNullable<HarnessV2LoginProviderAuthentication['hostUserStore']> {
  const getHomeDirectory = () => options.homeDirectory ?? homedir();
  const getPlatform = () => options.platform ?? process.platform;
  const getKeyring = () =>
    options.keyring ?? createOsKeyring({ platform: getPlatform() });

  const resolveCodexHome = (
    env: Readonly<Record<string, string | undefined>>,
  ) =>
    resolve(
      isNonEmptyString(env.CODEX_HOME)
        ? env.CODEX_HOME
        : join(getHomeDirectory(), '.codex'),
    );

  return {
    async read({ env }) {
      const codexHome = resolveCodexHome(env);
      const mode = await readCodexCredentialsStoreMode({ codexHome });
      if (mode === 'ephemeral') return;

      if (mode === 'keyring' || mode === 'auto') {
        const keyring = getKeyring();
        if (keyring != null) {
          const account = await computeCodexKeyringAccount({
            codexHome,
            platform: getPlatform(),
            resolveRealpath: options.resolveRealpath,
          });
          const text = await keyring.read({
            service: CODEX_KEYRING_SERVICE,
            account,
          });
          if (text != null) {
            const document = await parseJsonRecord({ text });
            if (document != null) {
              const token = decodeCodexNativeDocument({ document });
              if (token != null) return token;
            }
          }
        }
      }

      if (mode === 'file' || mode === 'auto') {
        const document = await readJsonFile({
          filePath: join(codexHome, 'auth.json'),
        });
        if (document != null) {
          return decodeCodexNativeDocument({ document });
        }
      }
    },

    async write({ token, env }) {
      const codexHome = resolveCodexHome(env);
      const mode = await readCodexCredentialsStoreMode({ codexHome });
      if (mode === 'ephemeral') return;

      if (mode === 'keyring' || mode === 'auto') {
        const keyring = getKeyring();
        if (keyring != null) {
          const account = await computeCodexKeyringAccount({
            codexHome,
            platform: getPlatform(),
            resolveRealpath: options.resolveRealpath,
          });
          const text = await keyring.read({
            service: CODEX_KEYRING_SERVICE,
            account,
          });
          const existing =
            text == null ? undefined : await parseJsonRecord({ text });
          if (
            mode === 'keyring' ||
            (existing != null &&
              decodeCodexNativeDocument({ document: existing }) != null)
          ) {
            await keyring.write({
              service: CODEX_KEYRING_SERVICE,
              account,
              value: JSON.stringify(
                encodeCodexNativeDocument({ token, existing }),
              ),
            });
            return;
          }
        }
      }

      if (mode === 'file' || mode === 'auto') {
        const filePath = join(codexHome, 'auth.json');
        const existing = await readJsonFile({ filePath });
        await writeJsonFile({
          filePath,
          value: encodeCodexNativeDocument({ token, existing }),
        });
      }
    },
  };
}

/**
 * Authentication modes that Codex supports: the OpenAI API with an API key,
 * AI Gateway, or ChatGPT subscription OAuth login.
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
  login: {
    providers: {
      codex: {
        envVars: [CODEX_AUTH_JSON_ENV_VAR],
        decodeEnv: decodeCodexAuthEnv,
        encodeEnv: encodeCodexAuthEnv,
        oauth: {
          tokenUrl: CODEX_OAUTH_TOKEN_URL,
          clientId: CODEX_OAUTH_CLIENT_ID,
          requestFormat: 'json',
        },
        hostUserStore: createCodexHostUserStore(),
      },
    },
    defaultProvider: 'codex',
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
 * Prepares the credentials of a drive. The API key or login token never enters
 * the sandbox: Codex sends a placeholder, and the sandbox proxy replaces it
 * with the real credential on requests to the model provider, so the sandbox
 * must support request transformations.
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
      ...provider.headers,
      Authorization: `Bearer ${provider.apiKey}`,
    },
  });
  if (authentication.mode === 'ai-gateway') {
    /*
     * Gateway's API prefix also serves account data. Codex uses the HTTP
     * Responses API and model catalog, including behind custom base paths.
     */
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
 * Base URL, credential, and provider-specific headers of an authentication.
 */
function getProvider(options: {
  authentication: HarnessV2ResolvedAuthentication;
}): {
  baseUrl: string;
  apiKey: string;
  headers?: Readonly<Record<string, string>>;
} {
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
    case 'login': {
      const accountId = authentication.token.metadata?.accountId;
      const result: {
        baseUrl: string;
        apiKey: string;
        headers?: Readonly<Record<string, string>>;
      } = {
        baseUrl: CHATGPT_CODEX_BASE_URL,
        apiKey: authentication.token.accessToken,
      };
      if (isNonEmptyString(accountId)) {
        result.headers = { 'ChatGPT-Account-ID': accountId };
      }
      return result;
    }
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
