import type {
  HarnessV2Authentication,
  HarnessV2LoginProviderAuthentication,
  HarnessV2LoginToken,
} from '@ai-sdk/harness';
import {
  isLinux,
  isMacOS,
  isWindows,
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
 * Default OAuth2 client ID used for Vercel login token refreshes.
 */
export const DEFAULT_VERCEL_OAUTH_CLIENT_ID =
  'cl_zzh5hiOZbwJ9bfqEcYqPIJv3TaPaEYL0';

/**
 * OAuth2 token endpoint for Vercel login refreshes.
 */
export const VERCEL_OAUTH_TOKEN_URL =
  'https://api.vercel.com/login/oauth/token';

/**
 * macOS Keychain service name storing fx's Vercel OAuth session.
 */
export const VERCEL_KEYCHAIN_SERVICE = 'FX_OAUTH_SESSION_V1';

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
 * Default OIDC issuer URL for Grok login token discovery.
 */
export const DEFAULT_GROK_ISSUER = 'https://auth.x.ai';

/**
 * OAuth2 client ID for Grok login refreshes.
 */
export const GROK_OAUTH_CLIENT_ID = 'b1a00492-073a-47ea-816f-4c329264a828';

const DEFAULT_VERCEL_ISSUER = 'https://vercel.com';
const GROK_CREDENTIAL_SCOPE = `${DEFAULT_GROK_ISSUER}::${GROK_OAUTH_CLIENT_ID}`;

/**
 * Keyring adapter for reading and writing serialized credentials in an OS
 * credential store.
 */
export type FxKeyring = {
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
 * Options for `createFxHostUserStore`.
 */
export type FxHostUserStoreOptions = {
  /**
   * Login provider whose host credential store should be created.
   */
  provider: 'vercel' | 'codex' | 'grok';

  /**
   * Override for the user's home directory (`~/.fx`, `~/.codex`, `~/.grok`).
   */
  homeDirectory?: string;

  /**
   * Override for `process.platform` when selecting the OS credential store.
   */
  platform?: NodeJS.Platform;

  /**
   * Override for the OS keyring reader/writer.
   */
  keyring?: FxKeyring;

  /**
   * Override for `realpath` when canonicalizing `CODEX_HOME` for keyring
   * account lookups.
   */
  resolveRealpath?: (path: string) => Promise<string>;
};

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
    /* Invalid JSON returns undefined. */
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
 * Resolves the fx state directory (`FX_HOME` or `~/.fx`).
 */
function resolveFxHome(options: {
  env: Readonly<Record<string, string | undefined>>;
  homeDirectory: string;
}): string {
  const configured = options.env.FX_HOME;
  return isNonEmptyString(configured)
    ? resolve(configured)
    : join(options.homeDirectory, '.fx');
}

/**
 * Returns true when `FX_DISABLE_KEYCHAIN` disables macOS Keychain storage.
 */
function isKeychainDisabled(options: {
  env: Readonly<Record<string, string | undefined>>;
}): boolean {
  const value = options.env.FX_DISABLE_KEYCHAIN;
  return value === '1' || value?.toLowerCase() === 'true';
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
 * Decodes an fx Vercel OAuth JSON document (`~/.fx/auth.json` or Keychain).
 */
function decodeVercelDocument(options: {
  document: Record<string, unknown>;
}): HarnessV2LoginToken | undefined {
  const { document } = options;
  if (document.version !== 1 || !isNonEmptyString(document.access_token)) {
    return;
  }

  const metadata: Record<string, string> = Object.create(null);
  if (isNonEmptyString(document.issuer)) metadata.issuer = document.issuer;
  if (isNonEmptyString(document.client_id)) {
    metadata.clientId = document.client_id;
  }
  if (isNonEmptyString(document.scope)) metadata.scope = document.scope;
  if (isNonEmptyString(document.token_type)) {
    metadata.tokenType = document.token_type;
  }
  if (isNonEmptyString(document.team_slug)) {
    metadata.teamSlug = document.team_slug;
  }
  if (isNonEmptyString(document.team_id)) metadata.teamId = document.team_id;

  const expiresAt =
    typeof document.expires_at_ms === 'number' &&
    Number.isFinite(document.expires_at_ms)
      ? document.expires_at_ms
      : undefined;

  return buildLoginToken({
    accessToken: document.access_token,
    refreshToken: isNonEmptyString(document.refresh_token)
      ? document.refresh_token
      : undefined,
    expiresAt,
    metadata,
  });
}

/**
 * Encodes a Vercel login token into fx's `auth.json` document format.
 */
function encodeVercelDocument(options: {
  token: HarnessV2LoginToken;
  existing?: Record<string, unknown>;
}): Record<string, unknown> {
  const { token, existing } = options;
  const result: Record<string, unknown> = Object.assign(Object.create(null), {
    ...existing,
    version: 1,
    issuer: token.metadata?.issuer ?? existing?.issuer ?? DEFAULT_VERCEL_ISSUER,
    client_id:
      token.metadata?.clientId ??
      existing?.client_id ??
      DEFAULT_VERCEL_OAUTH_CLIENT_ID,
    access_token: token.accessToken,
  });
  if (token.refreshToken != null) result.refresh_token = token.refreshToken;
  if (token.expiresAt != null) result.expires_at_ms = token.expiresAt;
  if (token.metadata?.scope != null) result.scope = token.metadata.scope;
  if (token.metadata?.tokenType != null) {
    result.token_type = token.metadata.tokenType;
  }
  if (token.metadata?.teamSlug != null) {
    result.team_slug = token.metadata.teamSlug;
  }
  if (token.metadata?.teamId != null) result.team_id = token.metadata.teamId;
  return result;
}

/**
 * Decodes fx's `~/.fx/chatgpt-auth.json` document format.
 */
function decodeCodexFxDocument(options: {
  document: Record<string, unknown>;
}): HarnessV2LoginToken | undefined {
  const { document } = options;
  if (document.version !== 1 || !isNonEmptyString(document.access_token)) {
    return;
  }
  const expiresAt =
    typeof document.expires_at_ms === 'number' &&
    Number.isFinite(document.expires_at_ms)
      ? document.expires_at_ms
      : getJwtExpiresAtSync({ token: document.access_token });
  const metadata: Record<string, string> = Object.create(null);
  if (isNonEmptyString(document.account_id)) {
    metadata.accountId = document.account_id;
  }
  return buildLoginToken({
    accessToken: document.access_token,
    refreshToken: isNonEmptyString(document.refresh_token)
      ? document.refresh_token
      : undefined,
    expiresAt,
    metadata,
  });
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
 * Encodes a Codex login token into fx's `chatgpt-auth.json` format.
 */
function encodeCodexFxDocument(options: {
  token: HarnessV2LoginToken;
  existing?: Record<string, unknown>;
}): Record<string, unknown> {
  const { token, existing } = options;
  const result: Record<string, unknown> = Object.assign(Object.create(null), {
    ...existing,
    version: 1,
    access_token: token.accessToken,
  });
  if (token.refreshToken != null) result.refresh_token = token.refreshToken;
  if (token.metadata?.accountId != null) {
    result.account_id = token.metadata.accountId;
  }
  if (token.expiresAt != null) result.expires_at_ms = token.expiresAt;
  return result;
}

/**
 * Updates an existing Codex CLI `auth.json` / keyring document with a
 * refreshed login token.
 */
function encodeCodexNativeDocument(options: {
  token: HarnessV2LoginToken;
  existing: Record<string, unknown>;
}): Record<string, unknown> {
  const { token, existing } = options;
  const existingTokens = isRecord(existing.tokens) ? existing.tokens : {};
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
  return {
    ...existing,
    tokens: nextTokens,
    last_refresh: new Date().toISOString(),
  };
}

/**
 * Decodes fx's `~/.fx/grok-auth.json` document format.
 */
function decodeGrokFxDocument(options: {
  document: Record<string, unknown>;
}): HarnessV2LoginToken | undefined {
  const { document } = options;
  if (document.version !== 1 || !isNonEmptyString(document.access_token)) {
    return;
  }
  const expiresAt =
    typeof document.expires_at_ms === 'number' &&
    Number.isFinite(document.expires_at_ms)
      ? document.expires_at_ms
      : getJwtExpiresAtSync({ token: document.access_token });
  const metadata: Record<string, string> = Object.create(null);
  if (isNonEmptyString(document.account_id)) {
    metadata.accountId = document.account_id;
  }
  if (isNonEmptyString(document.issuer)) {
    metadata.issuer = document.issuer;
  }
  return buildLoginToken({
    accessToken: document.access_token,
    refreshToken: isNonEmptyString(document.refresh_token)
      ? document.refresh_token
      : undefined,
    expiresAt,
    metadata,
  });
}

/**
 * Decodes the Grok CLI's `${GROK_HOME}/auth.json` document format.
 */
function decodeGrokNativeDocument(options: {
  document: Record<string, unknown>;
}): HarnessV2LoginToken | undefined {
  const record = options.document[GROK_CREDENTIAL_SCOPE];
  if (!isRecord(record) || !isNonEmptyString(record.key)) {
    return;
  }
  let expiresAt: number | undefined;
  if (typeof record.expires_at === 'string') {
    const parsed = Date.parse(record.expires_at);
    if (Number.isFinite(parsed)) expiresAt = parsed;
  } else if (
    typeof record.expires_at === 'number' &&
    Number.isFinite(record.expires_at)
  ) {
    expiresAt =
      record.expires_at < 10_000_000_000
        ? record.expires_at * 1000
        : record.expires_at;
  } else {
    expiresAt = getJwtExpiresAtSync({ token: record.key });
  }
  const metadata: Record<string, string> = Object.create(null);
  if (isNonEmptyString(record.user_id)) {
    metadata.accountId = record.user_id;
  }
  return buildLoginToken({
    accessToken: record.key,
    refreshToken: isNonEmptyString(record.refresh_token)
      ? record.refresh_token
      : undefined,
    expiresAt,
    metadata,
  });
}

/**
 * Encodes a Grok login token into fx's `grok-auth.json` format.
 */
function encodeGrokFxDocument(options: {
  token: HarnessV2LoginToken;
  existing?: Record<string, unknown>;
}): Record<string, unknown> {
  const { token, existing } = options;
  const result: Record<string, unknown> = Object.assign(Object.create(null), {
    ...existing,
    version: 1,
    access_token: token.accessToken,
  });
  if (token.refreshToken != null) result.refresh_token = token.refreshToken;
  if (token.metadata?.accountId != null) {
    result.account_id = token.metadata.accountId;
  }
  if (token.expiresAt != null) result.expires_at_ms = token.expiresAt;
  if (token.metadata?.issuer != null) result.issuer = token.metadata.issuer;
  return result;
}

/**
 * Updates an existing Grok CLI `auth.json` document with a refreshed login
 * token.
 */
function encodeGrokNativeDocument(options: {
  token: HarnessV2LoginToken;
  existing: Record<string, unknown>;
}): Record<string, unknown> {
  const { token, existing } = options;
  const existingRecord = isRecord(existing[GROK_CREDENTIAL_SCOPE])
    ? existing[GROK_CREDENTIAL_SCOPE]
    : {};
  const nextRecord: Record<string, unknown> = Object.assign(
    Object.create(null),
    {
      ...existingRecord,
      key: token.accessToken,
    },
  );
  if (token.refreshToken != null) nextRecord.refresh_token = token.refreshToken;
  if (token.metadata?.accountId != null) {
    nextRecord.user_id = token.metadata.accountId;
  }
  if (token.expiresAt != null) {
    nextRecord.expires_at = new Date(token.expiresAt).toISOString();
  }
  return {
    ...existing,
    [GROK_CREDENTIAL_SCOPE]: nextRecord,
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
}): Promise<'file' | 'keyring' | 'auto' | 'ephemeral'> {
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
      return match[1] as 'file' | 'keyring' | 'auto' | 'ephemeral';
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
 * Quotes a string argument for macOS `/usr/bin/security -i`.
 */
function securityQuote(options: { value: string }): string {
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
}): FxKeyring | undefined {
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
public static class FxCodexCredentialManager {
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
            'Add-Type -TypeDefinition $env:AI_SDK_FX_CREDENTIAL_SOURCE; $value = [Console]::In.ReadToEnd(); [FxCodexCredentialManager]::Write($env:AI_SDK_FX_CREDENTIAL_TARGET, $env:AI_SDK_FX_CREDENTIAL_USER, $value)',
          ],
          input: value,
          env: {
            ...process.env,
            AI_SDK_FX_CREDENTIAL_SOURCE: source,
            AI_SDK_FX_CREDENTIAL_TARGET: `${account}.${service}`,
            AI_SDK_FX_CREDENTIAL_USER: account,
          },
        });
      },
    };
  }
}

/**
 * Creates the host credential store for one fx login provider. Options allow
 * tests to override the home directory, platform, and OS keyring.
 */
export function createFxHostUserStore(
  options: FxHostUserStoreOptions,
): NonNullable<HarnessV2LoginProviderAuthentication['hostUserStore']> {
  const getHomeDirectory = () => options.homeDirectory ?? homedir();
  const getPlatform = () => options.platform ?? process.platform;
  const getKeyring = () =>
    options.keyring ?? createOsKeyring({ platform: getPlatform() });

  switch (options.provider) {
    case 'vercel':
      return {
        async read({ env }) {
          if (isMacOS(getPlatform()) && !isKeychainDisabled({ env })) {
            const keyring = getKeyring();
            if (keyring == null) return;
            const text = await keyring.read({
              service: VERCEL_KEYCHAIN_SERVICE,
              account: env.USER ?? '',
            });
            if (text == null) return;
            const document = await parseJsonRecord({ text });
            return document == null
              ? undefined
              : decodeVercelDocument({ document });
          }
          const filePath = join(
            resolveFxHome({ env, homeDirectory: getHomeDirectory() }),
            'auth.json',
          );
          const document = await readJsonFile({ filePath });
          return document == null
            ? undefined
            : decodeVercelDocument({ document });
        },
        async write({ token, env }) {
          if (isMacOS(getPlatform()) && !isKeychainDisabled({ env })) {
            const keyring = getKeyring();
            if (keyring == null) return;
            const account = env.USER ?? '';
            const existingText = await keyring.read({
              service: VERCEL_KEYCHAIN_SERVICE,
              account,
            });
            const existing =
              existingText == null
                ? undefined
                : await parseJsonRecord({ text: existingText });
            const next = encodeVercelDocument({ token, existing });
            await keyring.write({
              service: VERCEL_KEYCHAIN_SERVICE,
              account,
              value: JSON.stringify(next),
            });
            return;
          }
          const filePath = join(
            resolveFxHome({ env, homeDirectory: getHomeDirectory() }),
            'auth.json',
          );
          const existing = await readJsonFile({ filePath });
          await writeJsonFile({
            filePath,
            value: encodeVercelDocument({ token, existing }),
          });
        },
      };
    case 'codex':
      return {
        async read({ env }) {
          const homeDirectory = getHomeDirectory();
          const fxPath = join(
            resolveFxHome({ env, homeDirectory }),
            'chatgpt-auth.json',
          );
          const fxDocument = await readJsonFile({ filePath: fxPath });
          if (fxDocument != null) {
            const token = decodeCodexFxDocument({ document: fxDocument });
            if (token != null) return token;
          }

          const codexHome = resolve(
            isNonEmptyString(env.CODEX_HOME)
              ? env.CODEX_HOME
              : join(homeDirectory, '.codex'),
          );
          const mode = await readCodexCredentialsStoreMode({ codexHome });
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
            const codexDocument = await readJsonFile({
              filePath: join(codexHome, 'auth.json'),
            });
            if (codexDocument != null) {
              const token = decodeCodexNativeDocument({
                document: codexDocument,
              });
              if (token != null) return token;
            }
          }
        },
        async write({ token, env }) {
          const homeDirectory = getHomeDirectory();
          const fxPath = join(
            resolveFxHome({ env, homeDirectory }),
            'chatgpt-auth.json',
          );
          const fxDocument = await readJsonFile({ filePath: fxPath });
          if (
            fxDocument != null &&
            decodeCodexFxDocument({ document: fxDocument }) != null
          ) {
            await writeJsonFile({
              filePath: fxPath,
              value: encodeCodexFxDocument({ token, existing: fxDocument }),
            });
            return;
          }

          const codexHome = resolve(
            isNonEmptyString(env.CODEX_HOME)
              ? env.CODEX_HOME
              : join(homeDirectory, '.codex'),
          );
          const mode = await readCodexCredentialsStoreMode({ codexHome });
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
              const document =
                text == null ? undefined : await parseJsonRecord({ text });
              if (
                document != null &&
                decodeCodexNativeDocument({ document }) != null
              ) {
                await keyring.write({
                  service: CODEX_KEYRING_SERVICE,
                  account,
                  value: JSON.stringify(
                    encodeCodexNativeDocument({
                      token,
                      existing: document,
                    }),
                  ),
                });
                return;
              }
            }
          }
          if (mode === 'file' || mode === 'auto') {
            const codexFilePath = join(codexHome, 'auth.json');
            const codexDocument = await readJsonFile({
              filePath: codexFilePath,
            });
            if (
              codexDocument != null &&
              decodeCodexNativeDocument({ document: codexDocument }) != null
            ) {
              await writeJsonFile({
                filePath: codexFilePath,
                value: encodeCodexNativeDocument({
                  token,
                  existing: codexDocument,
                }),
              });
              return;
            }
          }

          await writeJsonFile({
            filePath: fxPath,
            value: encodeCodexFxDocument({ token }),
          });
        },
      };
    case 'grok':
      return {
        async read({ env }) {
          const homeDirectory = getHomeDirectory();
          const fxPath = join(
            resolveFxHome({ env, homeDirectory }),
            'grok-auth.json',
          );
          const fxDocument = await readJsonFile({ filePath: fxPath });
          if (fxDocument != null) {
            const token = decodeGrokFxDocument({ document: fxDocument });
            if (token != null) return token;
          }
          const grokPath = join(
            resolve(
              isNonEmptyString(env.GROK_HOME)
                ? env.GROK_HOME
                : join(homeDirectory, '.grok'),
            ),
            'auth.json',
          );
          const grokDocument = await readJsonFile({ filePath: grokPath });
          return grokDocument == null
            ? undefined
            : decodeGrokNativeDocument({ document: grokDocument });
        },
        async write({ token, env }) {
          const homeDirectory = getHomeDirectory();
          const fxPath = join(
            resolveFxHome({ env, homeDirectory }),
            'grok-auth.json',
          );
          const fxDocument = await readJsonFile({ filePath: fxPath });
          if (
            fxDocument != null &&
            decodeGrokFxDocument({ document: fxDocument }) != null
          ) {
            await writeJsonFile({
              filePath: fxPath,
              value: encodeGrokFxDocument({ token, existing: fxDocument }),
            });
            return;
          }
          const grokPath = join(
            resolve(
              isNonEmptyString(env.GROK_HOME)
                ? env.GROK_HOME
                : join(homeDirectory, '.grok'),
            ),
            'auth.json',
          );
          const grokDocument = await readJsonFile({ filePath: grokPath });
          if (
            grokDocument != null &&
            decodeGrokNativeDocument({ document: grokDocument }) != null
          ) {
            await writeJsonFile({
              filePath: grokPath,
              value: encodeGrokNativeDocument({
                token,
                existing: grokDocument,
              }),
            });
            return;
          }
          await writeJsonFile({
            filePath: fxPath,
            value: encodeGrokFxDocument({ token }),
          });
        },
      };
  }
}

/**
 * Declarative authentication specification for `harness-fx`.
 */
export const FX_AUTHENTICATION: HarnessV2Authentication = {
  direct: {
    providers: {
      'ai-gateway': {
        apiKeyEnvVars: ['AI_GATEWAY_API_KEY', 'VERCEL_OIDC_TOKEN'],
        extraEnvVars: ['AI_GATEWAY_BASE_URL'],
      },
    },
    defaultProvider: 'ai-gateway',
  },
  login: {
    defaultProvider: 'vercel',
    providers: {
      vercel: {
        envVars: ['FX_VERCEL_AUTH_JSON'],
        decodeEnv({ env }) {
          const raw = env.FX_VERCEL_AUTH_JSON;
          if (!isNonEmptyString(raw)) return;
          const document = parseJsonRecordSync({ text: raw });
          return document == null
            ? undefined
            : decodeVercelDocument({ document });
        },
        encodeEnv({ token }) {
          return {
            FX_VERCEL_AUTH_JSON: JSON.stringify(
              encodeVercelDocument({ token }),
            ),
          };
        },
        oauth: {
          tokenUrl: VERCEL_OAUTH_TOKEN_URL,
          clientId: ({ token, env }) =>
            token.metadata?.clientId ??
            env.FX_OAUTH_CLIENT_ID ??
            DEFAULT_VERCEL_OAUTH_CLIENT_ID,
          requestFormat: 'form',
        },
        hostUserStore: createFxHostUserStore({ provider: 'vercel' }),
      },
      codex: {
        envVars: ['FX_CODEX_AUTH_JSON'],
        decodeEnv({ env }) {
          const raw = env.FX_CODEX_AUTH_JSON;
          if (!isNonEmptyString(raw)) return;
          const document = parseJsonRecordSync({ text: raw });
          if (document == null) return;
          return (
            decodeCodexFxDocument({ document }) ??
            decodeCodexNativeDocument({ document })
          );
        },
        encodeEnv({ token }) {
          return {
            FX_CODEX_AUTH_JSON: JSON.stringify(
              encodeCodexFxDocument({ token }),
            ),
          };
        },
        oauth: {
          tokenUrl: CODEX_OAUTH_TOKEN_URL,
          clientId: CODEX_OAUTH_CLIENT_ID,
          requestFormat: 'json',
        },
        hostUserStore: createFxHostUserStore({ provider: 'codex' }),
      },
      grok: {
        envVars: ['FX_GROK_AUTH_JSON'],
        decodeEnv({ env }) {
          const raw = env.FX_GROK_AUTH_JSON;
          if (!isNonEmptyString(raw)) return;
          const document = parseJsonRecordSync({ text: raw });
          if (document == null) return;
          return (
            decodeGrokFxDocument({ document }) ??
            decodeGrokNativeDocument({ document })
          );
        },
        encodeEnv({ token }) {
          return {
            FX_GROK_AUTH_JSON: JSON.stringify(encodeGrokFxDocument({ token })),
          };
        },
        oauth: {
          async tokenUrl({ token, fetch }) {
            const issuer = (
              token.metadata?.issuer ?? DEFAULT_GROK_ISSUER
            ).replace(/\/+$/, '');
            const response = await fetch(
              `${issuer}/.well-known/openid-configuration`,
              { headers: { accept: 'application/json' } },
            );
            if (!response.ok) {
              throw new Error(
                `Grok OIDC discovery failed with status ${response.status}.`,
              );
            }
            const document = await parseJsonRecord({
              text: await response.text(),
            });
            if (
              document == null ||
              !isNonEmptyString(document.token_endpoint)
            ) {
              throw new Error(
                'Grok OIDC discovery response is missing token_endpoint.',
              );
            }
            return document.token_endpoint;
          },
          clientId: GROK_OAUTH_CLIENT_ID,
          requestFormat: 'form',
        },
        hostUserStore: createFxHostUserStore({ provider: 'grok' }),
      },
    },
  },
};
