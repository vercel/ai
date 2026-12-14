import {
  HarnessCapabilityUnsupportedError,
  type HarnessV2,
  type HarnessV2BuiltinTool,
  type HarnessV2CanonicalTool,
  type HarnessV2Capabilities,
  type HarnessV2Reasoning,
} from '@ai-sdk/harness';
import type {
  Context,
  FlexibleSchema,
  FunctionTool,
  ToolSet,
} from '@ai-sdk/provider-utils';
import type { ToolLoopAgent, ToolLoopAgentSettings } from 'ai';
import {
  DEFAULT_COMPACTION_KEEP_RECENT_TOKENS,
  DEFAULT_COMPACTION_RESERVE_TOKENS,
} from './ai-sdk-compaction';
import { AiSdkDrive } from './ai-sdk-drive';
import {
  LOAD_SKILL_BUILTIN_TOOL,
  LOAD_SKILL_TOOL_NAME,
} from './ai-sdk-load-skill-tool';

const AI_SDK_HARNESS_ID = 'ai-sdk' as const;

/**
 * AI Gateway model slug formatted as `<provider>/<model>`.
 */
export type AiSdkModelId = `${string}/${string}`;

/**
 * Configuration for built-in automatic context compaction in
 * `@ai-sdk/harness-ai-sdk`.
 */
export type AiSdkCompactionOptions = {
  /**
   * Maximum context window size in tokens for the active model.
   * Auto-compaction triggers when estimated context tokens exceed
   * `maxContextTokens - reserveTokens`.
   *
   * TODO: Consider fetching per-model context window limits dynamically from
   * a central API (e.g. AI Gateway) so callers do not need to configure
   * `maxContextTokens` manually.
   */
  readonly maxContextTokens: number;

  /**
   * Token headroom reserved for the model's response and compaction overhead.
   * Defaults to `16_384`.
   */
  readonly reserveTokens?: number;

  /**
   * Approximate token budget of recent conversation messages kept verbatim
   * after compaction. Defaults to `20_000`.
   */
  readonly keepRecentTokens?: number;

  /**
   * Optional AI Gateway model slug used for the compaction summarization call.
   * Defaults to the active turn's model.
   */
  readonly model?: AiSdkModelId;

  /**
   * Optional custom instructions appended to the built-in summarization prompt.
   */
  readonly instructions?: string;
};

/**
 * Built-in tool definition accepted by `createAiSdk({ tools })`.
 *
 * Extends an AI SDK `FunctionTool` with optional `HarnessV2` metadata for
 * cross-harness canonical tool mapping and replay policy.
 */
export type AiSdkBuiltinToolDefinition<
  INPUT = unknown,
  OUTPUT = unknown,
> = FunctionTool<INPUT, OUTPUT> & {
  /**
   * Optional canonical tool declaration used to derive cross-harness
   * `toolMetadata.canonicalTool` values for calls to this tool.
   */
  readonly canonicalTool?: HarnessV2CanonicalTool<INPUT>;

  /**
   * Replay policy when an execution of this tool is interrupted by a crash
   * or drive handoff. Defaults to `'never'`.
   */
  readonly replay?: 'safe' | 'never';
};

/**
 * Single entry inside `AiSdkBuiltinToolDefinitions`, compatible with AI SDK's
 * `ToolSet` values while permitting optional `canonicalTool` and `replay`.
 */
export type AiSdkBuiltinToolDefinitionEntry = Extract<
  ToolSet[string],
  Pick<FunctionTool, 'type'>
> & {
  /**
   * Optional canonical tool declaration used to derive cross-harness
   * `toolMetadata.canonicalTool` values for calls to this tool.
   */
  readonly canonicalTool?: HarnessV2CanonicalTool<never>;

  /**
   * Replay policy when an execution of this tool is interrupted by a crash
   * or drive handoff. Defaults to `'never'`.
   */
  readonly replay?: 'safe' | 'never';
};

/**
 * Record of built-in tool definitions accepted by `createAiSdk({ tools })`.
 */
export type AiSdkBuiltinToolDefinitions = Record<
  string,
  AiSdkBuiltinToolDefinitionEntry
>;

/**
 * Settings-based options accepted by `createAiSdk(options)`.
 *
 * Derived from `ToolLoopAgentSettings`, replacing `model` with `defaultModel`
 * (resolved through AI Gateway and overridden by `HarnessAgent`'s `model`)
 * and extending `tools` to accept `AiSdkBuiltinToolDefinitions`.
 */
export type CreateAiSdkSettingsOptions<
  TOOLS extends AiSdkBuiltinToolDefinitions = {},
> = Omit<
  ToolLoopAgentSettings<never, TOOLS>,
  | 'model'
  | 'reasoning'
  | 'tools'
  | 'output'
  | 'callOptionsSchema'
  | 'prepareCall'
  | 'runtimeContext'
  | 'toolApproval'
  | 'experimental_toolApprovalSecret'
  | '_internal'
> & {
  /**
   * Disallows mixing settings options with a pre-configured `ToolLoopAgent`.
   */
  readonly agent?: never;

  /**
   * Optional custom harness identifier. Defaults to `'ai-sdk'`.
   */
  readonly harnessId?: string;

  /**
   * Default AI Gateway model slug used when the consuming `HarnessAgent`
   * does not specify a `model`. Defaults to `'anthropic/claude-sonnet-5.5'`.
   */
  readonly defaultModel?: AiSdkModelId;

  /**
   * Default reasoning effort level used when the consuming `HarnessAgent`
   * does not specify `reasoning`.
   */
  readonly defaultReasoning?: HarnessV2Reasoning;

  /**
   * Built-in tools provided by this custom harness.
   *
   * Cannot overwrite the enforced `loadSkill` built-in tool.
   */
  readonly tools?: TOOLS;

  /**
   * Optional built-in automatic context compaction configuration.
   * When omitted, automatic compaction is disabled.
   */
  readonly compaction?: AiSdkCompactionOptions;
};

/**
 * Agent-based options accepted by `createAiSdk(options)`.
 *
 * Extracts supported settings from a pre-configured `ToolLoopAgent` instance.
 */
export type CreateAiSdkAgentOptions<TOOLS extends ToolSet = {}> = {
  /**
   * Pre-configured `ToolLoopAgent` instance whose supported settings are
   * extracted to configure this harness.
   */
  readonly agent: ToolLoopAgent<never, TOOLS, Context, never>;

  /**
   * Optional custom harness identifier. Defaults to `'ai-sdk-<agent.id>'`
   * when `agent.id` is set, or `'ai-sdk'` otherwise.
   */
  readonly harnessId?: string;

  /**
   * Default AI Gateway model slug used when the consuming `HarnessAgent`
   * does not specify a `model`. Overrides `agent.settings.model` when set,
   * and is used when `agent.settings.model` is not an AI Gateway model slug.
   */
  readonly defaultModel?: AiSdkModelId;

  /**
   * Default reasoning effort level used when the consuming `HarnessAgent`
   * does not specify `reasoning`. Overrides `agent.settings.reasoning` when
   * set.
   */
  readonly defaultReasoning?: HarnessV2Reasoning;

  /**
   * Optional built-in automatic context compaction configuration.
   * When omitted, automatic compaction is disabled.
   */
  readonly compaction?: AiSdkCompactionOptions;
};

/**
 * Options accepted by `createAiSdk(options)`.
 */
export type CreateAiSdkOptions<TOOLS extends ToolSet = {}> =
  | (TOOLS extends AiSdkBuiltinToolDefinitions
      ? CreateAiSdkSettingsOptions<TOOLS>
      : never)
  | CreateAiSdkAgentOptions<TOOLS>;

/**
 * Translates one `AiSdkBuiltinToolDefinition` into a `HarnessV2BuiltinTool`,
 * preserving inferred `INPUT` and `OUTPUT` types.
 */
export type ToAiSdkHarnessBuiltinTool<T> = T extends {
  /**
   * Schema describing the tool's input.
   */
  readonly inputSchema: FlexibleSchema<infer INPUT>;
}
  ? HarnessV2BuiltinTool<
      INPUT,
      T extends {
        /**
         * Optional schema describing the tool's output.
         */
        readonly outputSchema?: FlexibleSchema<infer OUTPUT>;
      }
        ? OUTPUT
        : unknown
    >
  : HarnessV2BuiltinTool;

/**
 * Built-in tool set exposed on `HarnessV2['builtinTools']` for an AI SDK
 * harness, combining user-configured built-in tools with the enforced
 * `loadSkill` built-in tool.
 */
export type AiSdkBuiltinTools<TOOLS extends ToolSet = {}> = {
  readonly [K in Exclude<keyof TOOLS, 'loadSkill'>]: ToAiSdkHarnessBuiltinTool<
    TOOLS[K]
  >;
} & {
  /**
   * Always-on built-in tool for loading available skills on demand.
   */
  readonly loadSkill: typeof LOAD_SKILL_BUILTIN_TOOL;
};

/**
 * `HarnessV2` type returned by `createAiSdk(options)`.
 */
export type AiSdkHarness<TOOLS extends ToolSet = {}> = HarnessV2<
  AiSdkBuiltinTools<TOOLS>
>;

/**
 * Default AI Gateway model slug used when neither `createAiSdk({ defaultModel })`
 * nor `HarnessAgent`'s `model` option specifies one.
 */
export const DEFAULT_AI_SDK_MODEL_ID: AiSdkModelId =
  'anthropic/claude-sonnet-5.5';

const AI_SDK_CAPABILITIES: HarnessV2Capabilities = {
  vision: true,
  steering: true,
  structuredOutput: true,
  manualCompaction: false,
  browserRuntime: true,
  builtinToolFiltering: true,
};

/**
 * Converts user-provided built-in tool definitions into `HarnessV2BuiltinTool`
 * declarations and attaches the enforced `loadSkill` built-in tool.
 */
function buildBuiltinTools<TOOLS extends ToolSet>(options: {
  /**
   * Harness identifier recorded on capability errors.
   */
  harnessId: string;

  /**
   * User-provided built-in tool definitions.
   */
  tools?: TOOLS;
}): AiSdkBuiltinTools<TOOLS> {
  const result = Object.create(null) as Record<string, unknown>;

  if (options.tools != null) {
    for (const [name, rawDefinition] of Object.entries(options.tools)) {
      const definition = rawDefinition as AiSdkBuiltinToolDefinitionEntry;
      if (name === LOAD_SKILL_TOOL_NAME) {
        throw new Error(
          `Built-in tool "${LOAD_SKILL_TOOL_NAME}" is reserved by @ai-sdk/harness-ai-sdk and cannot be overwritten.`,
        );
      }
      if (
        definition.needsApproval !== undefined &&
        definition.needsApproval !== false
      ) {
        throw new HarnessCapabilityUnsupportedError({
          message: `Built-in tool "${name}" cannot set \`needsApproval\`: \`needsApproval\` is not supported in HarnessV2.`,
          harnessId: options.harnessId,
        });
      }

      const {
        type: _type,
        execute: _execute,
        needsApproval: _needsApproval,
        replay,
        canonicalTool,
        ...rest
      } = definition;

      const builtinTool: {
        type: 'harness-builtin';
        replay?: HarnessV2BuiltinTool['replay'];
        canonicalTool?: HarnessV2BuiltinTool['canonicalTool'];
        [key: string]: unknown;
      } = Object.assign(Object.create(null) as object, {
        ...rest,
        type: 'harness-builtin' as const,
      });
      if (replay !== undefined) {
        builtinTool.replay = replay;
      }
      if (canonicalTool !== undefined) {
        builtinTool.canonicalTool = canonicalTool;
      }
      result[name] = builtinTool as HarnessV2BuiltinTool;
    }
  }

  result[LOAD_SKILL_TOOL_NAME] = LOAD_SKILL_BUILTIN_TOOL;
  return result as AiSdkBuiltinTools<TOOLS>;
}

/**
 * Returns whether a value is an AI Gateway model slug (`<provider>/<model>`).
 */
function isAiSdkModelId(value: unknown): value is AiSdkModelId {
  if (typeof value !== 'string') {
    return false;
  }
  const slashIndex = value.indexOf('/');
  return slashIndex > 0 && slashIndex < value.length - 1;
}

/**
 * Type guard distinguishing `CreateAiSdkAgentOptions` from
 * `CreateAiSdkSettingsOptions`.
 */
function isCreateAiSdkAgentOptions<TOOLS extends ToolSet>(
  options: CreateAiSdkOptions<TOOLS>,
): options is CreateAiSdkAgentOptions<TOOLS> {
  return 'agent' in options && options.agent != null;
}

/**
 * Validates `AiSdkCompactionOptions` eagerly when `createAiSdk()` is called.
 */
function validateCompactionOptions(options: {
  compaction?: AiSdkCompactionOptions;
}): void {
  const { compaction } = options;
  if (compaction == null) {
    return;
  }

  const {
    maxContextTokens,
    reserveTokens = DEFAULT_COMPACTION_RESERVE_TOKENS,
    keepRecentTokens = DEFAULT_COMPACTION_KEEP_RECENT_TOKENS,
  } = compaction;

  if (!Number.isFinite(maxContextTokens) || maxContextTokens <= 0) {
    throw new Error(
      `Invalid compaction.maxContextTokens (${String(maxContextTokens)}): must be a positive finite number.`,
    );
  }
  if (!Number.isFinite(reserveTokens) || reserveTokens < 0) {
    throw new Error(
      `Invalid compaction.reserveTokens (${String(reserveTokens)}): must be a non-negative finite number.`,
    );
  }
  if (!Number.isFinite(keepRecentTokens) || keepRecentTokens < 0) {
    throw new Error(
      `Invalid compaction.keepRecentTokens (${String(keepRecentTokens)}): must be a non-negative finite number.`,
    );
  }
  if (maxContextTokens <= reserveTokens) {
    throw new Error(
      `Invalid compaction thresholds: maxContextTokens (${maxContextTokens}) must be greater than reserveTokens (${reserveTokens}).`,
    );
  }
}

const UNSUPPORTED_AGENT_SETTINGS = [
  'output',
  'callOptionsSchema',
  'prepareCall',
  'runtimeContext',
  'toolApproval',
  'experimental_toolApprovalSecret',
  '_internal',
] as const;

/**
 * Extracts supported `CreateAiSdkSettingsOptions` from a pre-configured
 * `ToolLoopAgent` instance, rejecting any unsupported settings with
 * `HarnessCapabilityUnsupportedError`.
 */
function extractOptionsFromAgent<TOOLS extends ToolSet>(
  options: CreateAiSdkAgentOptions<TOOLS>,
): CreateAiSdkSettingsOptions<AiSdkBuiltinToolDefinitions> {
  const { agent, defaultModel, defaultReasoning, compaction } = options;
  const harnessId =
    options.harnessId ??
    (agent.id ? `${AI_SDK_HARNESS_ID}-${agent.id}` : AI_SDK_HARNESS_ID);

  for (const key of UNSUPPORTED_AGENT_SETTINGS) {
    if (agent.settings[key] !== undefined) {
      throw new HarnessCapabilityUnsupportedError({
        harnessId,
        message: `ToolLoopAgent setting '${key}' is not supported by createAiSdk({ agent }).`,
      });
    }
  }

  const {
    model,
    reasoning,
    output: _output,
    callOptionsSchema: _callOptionsSchema,
    prepareCall: _prepareCall,
    runtimeContext: _runtimeContext,
    toolApproval: _toolApproval,
    experimental_toolApprovalSecret: _experimental_toolApprovalSecret,
    _internal: _internalSettings,
    ...supportedSettings
  } = agent.settings;

  const resolvedDefaultModel =
    defaultModel ?? (isAiSdkModelId(model) ? model : DEFAULT_AI_SDK_MODEL_ID);
  const resolvedDefaultReasoning = defaultReasoning ?? reasoning;

  const extracted = {
    ...supportedSettings,
    harnessId,
    defaultModel: resolvedDefaultModel,
  } as {
    -readonly [K in keyof CreateAiSdkSettingsOptions<AiSdkBuiltinToolDefinitions>]: CreateAiSdkSettingsOptions<AiSdkBuiltinToolDefinitions>[K];
  };
  if (resolvedDefaultReasoning !== undefined) {
    extracted.defaultReasoning = resolvedDefaultReasoning;
  }
  if (compaction !== undefined) {
    extracted.compaction = compaction;
  }
  return extracted;
}

/**
 * Creates a configurable `HarnessV2` adapter powered by AI SDK's `ToolLoopAgent`.
 *
 * Accepts either settings mirroring `ToolLoopAgentSettings` (replacing `model`
 * with `defaultModel`), or `{ agent, harnessId?, defaultModel? }` to extract
 * supported settings from an existing `ToolLoopAgent` instance. Built-in tools
 * are typed onto `HarnessV2['builtinTools']` alongside the enforced `loadSkill`
 * built-in tool.
 *
 * @example
 * ```ts
 * import { HarnessAgent } from '@ai-sdk/harness/agent';
 * import { createAiSdk } from '@ai-sdk/harness-ai-sdk';
 * import { createAiSdkBuiltinTools } from '@ai-sdk/harness-ai-sdk/builtin-tools';
 *
 * const harness = createAiSdk({
 *   defaultModel: 'anthropic/claude-sonnet-4.6',
 *   instructions: 'You are a helpful coding assistant.',
 *   tools: createAiSdkBuiltinTools(),
 * });
 *
 * const agent = new HarnessAgent({ harness, getSandboxSession });
 * ```
 */
export function createAiSdk<TOOLS extends AiSdkBuiltinToolDefinitions = {}>(
  options?: CreateAiSdkSettingsOptions<TOOLS>,
): HarnessV2<AiSdkBuiltinTools<TOOLS>>;
/**
 * Creates a configurable `HarnessV2` adapter powered by AI SDK's `ToolLoopAgent`
 * by extracting supported settings from an existing `ToolLoopAgent` instance.
 */
export function createAiSdk<TOOLS extends ToolSet = {}>(
  options: CreateAiSdkAgentOptions<TOOLS>,
): HarnessV2<AiSdkBuiltinTools<TOOLS>>;
/**
 * Implementation of `createAiSdk()`.
 */
export function createAiSdk<TOOLS extends ToolSet = {}>(
  options?: CreateAiSdkOptions<TOOLS>,
): HarnessV2<AiSdkBuiltinTools<TOOLS>> {
  const baseOptions =
    options != null && isCreateAiSdkAgentOptions(options)
      ? extractOptionsFromAgent(options)
      : ((options ??
          {}) as CreateAiSdkSettingsOptions<AiSdkBuiltinToolDefinitions>);
  validateCompactionOptions({ compaction: baseOptions.compaction });
  const harnessId = baseOptions.harnessId ?? AI_SDK_HARNESS_ID;
  const builtinTools = buildBuiltinTools<TOOLS>({
    harnessId,
    tools: baseOptions.tools as TOOLS | undefined,
  });
  const defaultModel = baseOptions.defaultModel ?? DEFAULT_AI_SDK_MODEL_ID;

  return {
    specificationVersion: 'harness-v2',
    harnessId,
    builtinTools,
    capabilities: AI_SDK_CAPABILITIES,
    async drive({ sessionId, context }) {
      const drive = new AiSdkDrive({
        sessionId,
        context,
        defaultModel,
        baseOptions,
      });
      await drive.run();
    },
  };
}

/**
 * Default AI SDK `HarnessV2` instance created with `createAiSdk()`.
 */
export const aiSdk = createAiSdk();
