import { shellQuote } from '@ai-sdk/harness/utils';
import { CODEX_API_KEY_ENV_VAR, type CodexModelProvider } from './codex-auth';

/**
 * Name of the model provider that the adapter configures for Codex.
 */
const MODEL_PROVIDER_ID = 'aisdk';

/**
 * Type of the record of the app-server process in the session's Codex home,
 * which a later drive reads to stop an app-server that is still running.
 */
export const APP_SERVER_TYPE = 'codex-app-server';

/**
 * Codex features that give the model tools or run code without an approval
 * request, so the adapter cannot gate them: they are turned off. Without
 * `unified_exec`, Codex uses `shell_command` and does not expose `write_stdin`,
 * which writes to a running terminal without an approval request.
 */
const UNGATED_FEATURES = [
  // ChatGPT apps integration; inactive under API-key auth and not host-gated.
  'apps',
  // Desktop/browser integration; `capabilities.browserRuntime` is false.
  'browser_use',
  // Desktop integration; runs without approval request.
  'computer_use',
  // Goal tools (`get_goal`, `create_goal`, `update_goal`); run without approval request.
  'goals',
  // Lifecycle hooks (`hooks.json`); execute commands outside host gating.
  'hooks',
  // Hosted image generation tool; runs without approval request.
  'image_generation',
  // Desktop/browser integration; `capabilities.browserRuntime` is false.
  'in_app_browser',
  // Subagent tools (`spawn_agent`, `send_input`, etc.); run without approval request.
  'multi_agent',
  // Plugin catalog/loading; not controlled by the host.
  'plugins',
  // Remote plugin loading; not controlled by the host.
  'remote_plugin',
  // Skill search tool; runs without approval request.
  'skill_search',
  // Sleep tool; runs without approval request.
  'sleep_tool',
  // Plugin suggestion/install tools; run without approval request.
  'tool_suggest',
  // Switches to `shell_command` so ungated `write_stdin` is not exposed.
  'unified_exec',
  /*
   * Disables interactive TTY sessions in `exec_command` (Codex >= 0.150.0
   * ignores user-level `unified_exec=false`), closing stdin so ungated
   * `write_stdin` cannot send input into approved programs.
   */
  'unified_exec_tty',
  // Local image read tool (`view_image`); runs without approval request.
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
 * the trust policy allows. The log directory is Codex's default one inside
 * the session's Codex home: naming it puts the Codex home on the command
 * line, which tells the app-server of the session apart from other
 * processes.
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

  /**
   * Codex home directory of the session.
   */
  codexHome: string;

  /**
   * Working directory of the session, explicitly marked untrusted so Codex
   * ignores any `.codex/config.toml` or `.codex/rules` in it.
   */
  workDir: string;

  /**
   * When `true`, leaves Codex's `unified_exec` feature enabled so background
   * terminals can run.
   */
  backgroundTerminals?: boolean;

  /**
   * When `true`, leaves Codex's `multi_agent` feature enabled so sub-agents
   * can be spawned.
   */
  subAgents?: boolean;
}): string {
  const {
    executablePath,
    provider,
    clientApp,
    codexHome,
    workDir,
    backgroundTerminals = false,
    subAgents = false,
  } = options;
  const disabledFeatures = UNGATED_FEATURES.filter(
    feature =>
      !(
        backgroundTerminals &&
        (feature === 'unified_exec' || feature === 'unified_exec_tty')
      ) && !(subAgents && feature === 'multi_agent'),
  );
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
    ...disabledFeatures.map((feature): [string, TomlValue] => [
      `features.${feature}`,
      false,
    ]),
    ['features.default_mode_request_user_input', true],
    ['project_root_markers', []],
    [`projects.${toToml(workDir)}.trust_level`, 'untrusted'],
    ['notify', []],
    ['project_doc_max_bytes', 0],
    ['log_dir', `${codexHome}/log`],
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
 * Returns the shell command that records the process ID of the app-server
 * in the session's Codex home and then runs the app-server in the same
 * process. Codex locks a thread for as long as its app-server runs, so a
 * drive stops the app-server that a crashed drive left running before it
 * resumes the thread.
 */
export function getAppServerCommand(options: {
  /**
   * Codex home directory of the session.
   */
  codexHome: string;

  /**
   * Shell command that starts the app-server.
   */
  command: string;
}): string {
  const { codexHome, command } = options;
  return `printf '{"type":"${APP_SERVER_TYPE}","pid":%d}' "$$" > ${shellQuote(`${codexHome}/bridge-meta.json`)} && exec ${command}`;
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
