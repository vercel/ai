import type { HarnessV2 } from '@ai-sdk/harness';
import type { Settings } from '@anthropic-ai/claude-agent-sdk';
import { CLAUDE_CODE_AUTHENTICATION } from './claude-code-auth';
import { CLAUDE_CODE_BOOTSTRAP } from './claude-code-binary';
import { CLAUDE_CODE_BUILTIN_TOOLS } from './claude-code-builtin-tools';
import { ClaudeCodeDrive } from './claude-code-drive';

const CLAUDE_CODE_HARNESS_ID = 'claude-code' as const;

/**
 * Restrictive policy-tier settings forwarded to Claude Code's `managedSettings`
 * option.
 */
export type ClaudeCodeManagedSettings = Settings;

/**
 * Configuration for Claude Code's classifier-based `auto` permission mode.
 */
export type ClaudeCodeAutoModeConfig =
  | boolean
  | {
      /**
       * Whether Claude Code's classifier-based `auto` permission mode is enabled.
       */
      readonly enabled: boolean;

      /**
       * Absolute paths of directories Claude Code's auto mode classifier can
       * access in addition to the session working directory.
       */
      readonly additionalDirectories?: ReadonlyArray<string>;
    };

/**
 * Configuration settings for `createClaudeCode()`.
 */
export type ClaudeCodeHarnessSettings = {
  /**
   * Requests Claude Code's classifier-based `auto` permission mode.
   *
   * Accepts a boolean or `{ enabled, additionalDirectories }`. When enabled,
   * the adapter passes `permissionMode: 'auto'` (and `additionalDirectories`,
   * when provided) to Claude Code and lets Claude Code's classifier evaluate
   * built-in tool calls that pass `HarnessAgent`'s `builtinToolApprovalPolicy`.
   * Defaults to `false`. Observe `raw` stream parts (`init` / `status`) for the
   * effective permission mode.
   */
  readonly autoMode?: ClaudeCodeAutoModeConfig;

  /**
   * @deprecated Configure `autoMode: { enabled: true, additionalDirectories }`
   * instead. When provided at the top level, its value is folded into
   * `autoMode` and a deprecation warning is logged.
   */
  readonly additionalDirectories?: ReadonlyArray<string>;

  /**
   * Overrides how named skills are exposed to Claude Code. Unspecified skills
   * retain their Claude Code defaults.
   */
  readonly skillOverrides?: Readonly<
    Record<string, 'on' | 'name-only' | 'user-invocable-only' | 'off'>
  >;

  /**
   * Maximum estimated spend in USD for each Claude query. When exceeded, the
   * query stops and the turn ends with an error. Unset means no limit.
   */
  readonly maxBudgetUsd?: number;

  /**
   * Moves per-session sections (working directory, memory, git status) out of
   * the Claude Code system prompt and into the first user message, so the
   * system prompt can be cached across sessions.
   */
  readonly excludeDynamicSections?: boolean;

  /**
   * Enables periodic AI-generated progress summaries for running subagents.
   * Summaries are forwarded in `raw` `task_progress` stream parts.
   */
  readonly agentProgressSummaries?: boolean;

  /**
   * Forwards subagent text and reasoning messages in addition to tool activity.
   * Subagent messages are exposed as `raw` stream parts.
   */
  readonly forwardSubagentText?: boolean;

  /**
   * Enables Claude Code background tasks (`Bash` with `run_in_background` and
   * background `Agent` subagents).
   *
   * Defaults to `false`, which sets `CLAUDE_CODE_DISABLE_BACKGROUND_TASKS=1`
   * on the sandbox process because background tasks do not survive drive
   * boundaries durably. When `true`, the drive stays open while non-ambient
   * background tasks are running so they can finish and deliver their
   * `task_notification` results within the same turn.
   */
  readonly backgroundTasks?: boolean;

  /**
   * Additional environment variables for the Claude Code process in the
   * sandbox. Adapter-managed authentication and proxy variables still take
   * precedence.
   */
  readonly env?: Readonly<Record<string, string>>;

  /*
   * Only `managedSettings` is exposed here; `settingSources` and `settings`
   * are intentionally unsupported:
   * - `settingSources` (`'user' | 'project' | 'local'`) enables on-disk
   *   discovery of `.claude/settings.json`, `CLAUDE.md`, skills, subagents,
   *   and shell hooks (`PreToolUse`/`SessionStart`) from the sandbox
   *   filesystem, which would let untrusted `workDir` files execute arbitrary
   *   commands and violate `sandboxConfig.trustPolicy`.
   * - `settings` injects user-tier `--settings` flag config that can widen
   *   permissions (`permissions.allow`), inject `env`/hooks, and conflict with
   *   adapter-managed `settings` (`hooks`, `modelOverrides`, `skillOverrides`).
   * - `managedSettings` is safe because Claude Code filters it
   *   restrictive-only: permissive keys like `permissions.allow` or
   *   `additionalDirectories` are silently dropped, and only lockdowns such as
   *   `permissions.deny`, `deniedMcpServers`, `availableModels`, and sandbox
   *   network restrictions apply.
   */
  /**
   * Restrictive policy-tier settings forwarded to Claude Code's
   * `managedSettings` option (for example `permissions.deny`,
   * `deniedMcpServers`, `availableModels`, or sandbox network restrictions).
   * Claude Code filters this object restrictive-only and ignores permissive
   * keys.
   */
  readonly managedSettings?: ClaudeCodeManagedSettings;
};

/**
 * Normalized auto-mode configuration passed to `ClaudeCodeDrive`.
 */
type ResolvedClaudeCodeAutoMode = {
  /**
   * Whether Claude Code's classifier-based `auto` permission mode is enabled.
   */
  readonly enabled: boolean;

  /**
   * Additional directories scoped to Claude Code's auto mode classifier.
   */
  readonly additionalDirectories?: readonly string[];
};

/**
 * Normalizes `autoMode` and folds deprecated top-level `additionalDirectories`
 * into it with a deprecation warning.
 */
function resolveAutoMode(
  settings?: ClaudeCodeHarnessSettings,
): ResolvedClaudeCodeAutoMode {
  const raw = settings?.autoMode;
  let enabled = false;
  let additionalDirectories: readonly string[] | undefined;

  if (typeof raw === 'boolean') {
    enabled = raw;
  } else if (raw != null) {
    enabled = raw.enabled === true;
    if (raw.additionalDirectories !== undefined) {
      additionalDirectories = [...raw.additionalDirectories];
    }
  }

  if (settings?.additionalDirectories !== undefined) {
    console.warn(
      '[@ai-sdk/harness-claude-code] createClaudeCode: `additionalDirectories` is deprecated; use `autoMode: { enabled: true, additionalDirectories }` instead.',
    );
    if (additionalDirectories === undefined) {
      additionalDirectories = [...settings.additionalDirectories];
    }
  }

  return additionalDirectories !== undefined
    ? { enabled, additionalDirectories }
    : { enabled };
}

/**
 * Creates the Claude Code harness adapter, which drives durable `HarnessAgent`
 * sessions with Claude Code running in the session's sandbox.
 *
 * The Claude Agent SDK runs in the host process and starts the `claude`
 * binary in the sandbox, which the adapter's bootstrap recipe installs. The
 * API key stays on the host: the sandbox proxy adds it to Claude Code's
 * requests, so the sandbox must support request transformations. Claude
 * Code's built-in tools (`Bash`, `Read`, `Write`, `Edit`, `Glob`, `Grep` and
 * `TodoWrite`) run in the sandbox and are gated by the host; the app's own
 * tools run in the host. A turn's `model` setting selects the model.
 */
export function createClaudeCode(
  settings?: ClaudeCodeHarnessSettings,
): HarnessV2<typeof CLAUDE_CODE_BUILTIN_TOOLS> {
  const autoMode = resolveAutoMode(settings);
  const skillOverrides =
    settings?.skillOverrides !== undefined
      ? { ...settings.skillOverrides }
      : undefined;
  const maxBudgetUsd = settings?.maxBudgetUsd;
  const excludeDynamicSections = settings?.excludeDynamicSections;
  const agentProgressSummaries = settings?.agentProgressSummaries;
  const forwardSubagentText = settings?.forwardSubagentText;
  const backgroundTasks = settings?.backgroundTasks;
  const env = settings?.env !== undefined ? { ...settings.env } : undefined;
  const managedSettings =
    settings?.managedSettings !== undefined
      ? structuredClone(settings.managedSettings)
      : undefined;

  return {
    specificationVersion: 'harness-v2',
    harnessId: CLAUDE_CODE_HARNESS_ID,
    builtinTools: CLAUDE_CODE_BUILTIN_TOOLS,
    authentication: CLAUDE_CODE_AUTHENTICATION,
    capabilities: {
      vision: true,
      steering: true,
      structuredOutput: true,
      manualCompaction: false,
      browserRuntime: false,
      builtinToolFiltering: true,
      providerOptions: false,
    },
    bootstrap: CLAUDE_CODE_BOOTSTRAP,
    async drive({ sessionId, context }) {
      const drive = new ClaudeCodeDrive({
        context,
        sessionId,
        autoMode,
        skillOverrides,
        maxBudgetUsd,
        excludeDynamicSections,
        agentProgressSummaries,
        forwardSubagentText,
        backgroundTasks,
        env,
        managedSettings,
      });
      await drive.run();
    },
  };
}

/**
 * Default instance of the Claude Code harness adapter.
 */
export const claudeCode = createClaudeCode();
