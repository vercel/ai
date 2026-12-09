import { shellQuote } from '@ai-sdk/harness/utils';
import { CODEX_API_KEY_ENV_VAR, type CodexModelProvider } from './codex-auth';

/**
 * Name of the model provider that the adapter configures for Codex.
 */
const MODEL_PROVIDER_ID = 'aisdk';

/**
 * Codex features that give the model tools or run code without an approval
 * request, so the adapter cannot gate them: they are turned off. Without
 * `unified_exec_tty`, a running command's input stays closed, since Codex
 * does not ask for approval of input to a terminal.
 */
const UNGATED_FEATURES = [
  'apps',
  'browser_use',
  'computer_use',
  'goals',
  'hooks',
  'image_generation',
  'in_app_browser',
  'multi_agent',
  'plugins',
  'remote_plugin',
  'skill_search',
  'sleep_tool',
  'tool_suggest',
  'unified_exec_tty',
  'view_image',
] as const;

/**
 * Value of a Codex configuration override.
 */
type TomlValue =
  | string
  | number
  | boolean
  | ReadonlyArray<TomlValue>
  | { readonly [key: string]: TomlValue };

/**
 * Returns the shell command that starts the Codex app-server. The model
 * provider goes on the command line: Codex only admits turns whose thread
 * provider matches the process-level provider, which ignores thread-level
 * overrides. Tools that Codex runs without an approval request are turned
 * off, so that every built-in tool call goes through the adapter's gate.
 * Codex reads no `AGENTS.md` files: the adapter passes the instructions that
 * the trust policy allows.
 */
export function getCodexCommand(options: {
  /**
   * Absolute path of the `codex` binary.
   */
  executablePath: string;

  /**
   * Model provider that Codex sends its model requests to.
   */
  provider: CodexModelProvider;

  /**
   * Value of the `User-Agent` and `x-client-app` headers of model requests.
   */
  clientApp: string;
}): string {
  const { executablePath, provider, clientApp } = options;
  const overrides: Array<[string, TomlValue]> = [
    ['model_provider', MODEL_PROVIDER_ID],
    [
      `model_providers.${MODEL_PROVIDER_ID}`,
      {
        name: 'AI SDK',
        base_url: provider.baseUrl,
        env_key: CODEX_API_KEY_ENV_VAR,
        wire_api: 'responses',
        supports_websockets: false,
        http_headers: { 'User-Agent': clientApp, 'x-client-app': clientApp },
      },
    ],
    ...UNGATED_FEATURES.map((feature): [string, TomlValue] => [
      `features.${feature}`,
      false,
    ]),
    ['tools.experimental_request_user_input.enabled', false],
    ['project_doc_max_bytes', 0],
  ];
  return [
    executablePath,
    ...overrides.flatMap(([key, value]) => ['-c', `${key}=${toToml(value)}`]),
    'app-server',
    '--stdio',
  ]
    .map(argument => shellQuote(argument))
    .join(' ');
}

/**
 * Serializes a value as an inline TOML value. JSON string escapes are valid
 * in TOML basic strings, which also need the DEL character escaped.
 */
export function toToml(value: TomlValue): string {
  if (typeof value === 'string') {
    return JSON.stringify(value).replaceAll('\u007f', String.raw`\u007f`);
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  if (isTomlArray(value)) return `[${value.map(toToml).join(',')}]`;
  const entries = Object.entries(value).map(
    ([key, entry]) => `${toTomlKey(key)}=${toToml(entry)}`,
  );
  return `{${entries.join(',')}}`;
}

/**
 * Whether a TOML value is an array.
 */
function isTomlArray(value: TomlValue): value is ReadonlyArray<TomlValue> {
  return Array.isArray(value);
}

/**
 * Serializes a TOML key, quoting it unless it is a bare key.
 */
function toTomlKey(key: string): string {
  return /^[A-Za-z0-9_-]+$/.test(key) ? key : JSON.stringify(key);
}
