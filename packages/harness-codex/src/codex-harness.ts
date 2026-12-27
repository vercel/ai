import type { HarnessV2 } from '@ai-sdk/harness';
import { CODEX_AUTHENTICATION } from './codex-auth';
import { CODEX_BOOTSTRAP } from './codex-binary';
import { CODEX_BUILTIN_TOOLS } from './codex-builtin-tools';
import { CodexDrive } from './codex-drive';

const CODEX_HARNESS_ID = 'codex' as const;

/**
 * Configuration settings for `createCodex()`.
 */
export type CodexHarnessSettings = {
  /**
   * Additional configuration passed through to Codex as-is. Codex config keys
   * typically use snake_case and must be provided in that form. Values managed
   * by this adapter take precedence over conflicting entries, except for the
   * `model_reasoning_summary` default, which callers can override.
   */
  readonly codexConfig?: Readonly<Record<string, unknown>>;

  /**
   * When `true`, allows Codex to use live web search. Defaults to `false`.
   */
  readonly webSearch?: boolean;

  /**
   * When `true`, enables Codex's `unified_exec` background terminals and keeps
   * a turn open until background terminals finish and Codex responds to their
   * results. Requires an approve-all `builtinToolApprovalPolicy` and no
   * built-in tool filtering. Defaults to `false`.
   */
  readonly backgroundTerminals?: boolean;

  /**
   * When `true`, enables Codex's `multi_agent` sub-agents and keeps a turn
   * open until spawned sub-agents finish and Codex responds to their results.
   * Requires an approve-all `builtinToolApprovalPolicy` and no built-in tool
   * filtering. Defaults to `false`.
   */
  readonly subAgents?: boolean;

  /**
   * When `true` and `subAgents` is enabled, also forwards sub-agent text and
   * reasoning delta notifications as `raw` stream parts. Defaults to `false`.
   */
  readonly forwardSubagentText?: boolean;
};

/**
 * Creates the Codex harness adapter, which drives durable `HarnessAgent`
 * sessions with Codex running in the session's sandbox.
 *
 * Codex's app-server runs in the sandbox, installed by the adapter's
 * bootstrap recipe, and the adapter talks to it over its stdio from the host.
 * The API key stays on the host: the sandbox proxy adds it to Codex's
 * requests, so the sandbox must support request transformations. Codex's
 * shell commands and patches run in the sandbox and are gated by the host;
 * the app's own tools run in the host. A turn's `model` setting selects the
 * model. Codex fixes its tools when a thread starts, so it does not hide the
 * built-in tools that tool filtering turns off: their calls are denied.
 * Steering messages join the running Codex turn before its next model call,
 * and structured output uses Codex's output schema, which needs a JSON schema
 * in OpenAI's strict mode.
 */
export function createCodex(
  settings?: CodexHarnessSettings,
): HarnessV2<typeof CODEX_BUILTIN_TOOLS> {
  const codexConfig =
    settings?.codexConfig !== undefined
      ? { ...settings.codexConfig }
      : undefined;
  const webSearch = settings?.webSearch;
  const backgroundTerminals = settings?.backgroundTerminals;
  const subAgents = settings?.subAgents;
  const forwardSubagentText = settings?.forwardSubagentText;
  return {
    specificationVersion: 'harness-v2',
    harnessId: CODEX_HARNESS_ID,
    builtinTools: CODEX_BUILTIN_TOOLS,
    authentication: CODEX_AUTHENTICATION,
    capabilities: {
      vision: true,
      steering: true,
      structuredOutput: true,
      manualCompaction: false,
      browserRuntime: false,
      builtinToolFiltering: false,
      providerOptions: false,
    },
    bootstrap: CODEX_BOOTSTRAP,
    async drive({ sessionId, context }) {
      const drive = new CodexDrive({
        context,
        sessionId,
        codexConfig,
        webSearch,
        backgroundTerminals,
        subAgents,
        forwardSubagentText,
      });
      await drive.run();
    },
  };
}

/**
 * Default instance of the Codex harness adapter.
 */
export const codex = createCodex();
