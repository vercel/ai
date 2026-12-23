import type { JSONSchema7, SharedV4ProviderOptions } from '@ai-sdk/provider';
import type { HarnessV2Options } from './harness-v2-user-message';

/**
 * Additional AI SDK provider-specific options forwarded to underlying model
 * requests for a HarnessV2 turn. Mirrors AI SDK's `ProviderOptions`.
 */
export type HarnessV2ProviderOptions = SharedV4ProviderOptions;

/**
 * Reasoning effort level for a HarnessV2 turn. Mirrors AI SDK's top-level
 * `reasoning` option.
 */
export type HarnessV2Reasoning =
  | 'provider-default'
  | 'none'
  | 'minimal'
  | 'low'
  | 'medium'
  | 'high'
  | 'xhigh'
  | 'max';

/**
 * Remote MCP server connected through Streamable HTTP. Stdio servers are
 * currently unsupported. Headers may contain credentials and must not be logged.
 */
export type HarnessV2McpServerConfig = {
  /**
   * Streamable HTTP is the only supported transport and is the default.
   */
  readonly type?: 'http';
  /**
   * Endpoint used for the MCP initialization and subsequent requests.
   */
  readonly url: string;
  /**
   * Request headers, including any server-specific authentication credentials.
   */
  readonly headers?: Readonly<Record<string, string>>;
  /**
   * Whether the harness may defer exposing this server's tools to the model
   * until they are discovered via native tool search. Harnesses without native
   * tool search ignore this flag and expose the server's tools eagerly.
   */
  readonly deferLoading?: boolean;
};

/**
 * Tool declaration supplied to an adapter for one user turn.
 */
export type HarnessV2ToolSpec = {
  /**
   * Name used by the harness when exposing or invoking the tool.
   */
  readonly name: string;

  /**
   * Optional instructions shown to the model or harness runtime.
   */
  readonly description?: string;

  /**
   * Optional JSON Schema describing the tool's input.
   */
  readonly inputSchema?: JSONSchema7;

  /**
   * Whether the harness may defer exposing this tool to the model until it is
   * discovered via native tool search. Harnesses without native tool search
   * ignore this flag and expose the tool eagerly.
   */
  readonly deferLoading?: boolean;

  /**
   * Additional harness-specific options attached to this tool declaration,
   * translated from `Tool.providerOptions`.
   */
  readonly harnessOptions?: HarnessV2Options;
};

/**
 * A file bundled with a skill's instructions.
 */
export type HarnessV2SkillFile = {
  /**
   * Relative path at which the adapter should expose the file.
   */
  readonly path: string;

  /**
   * Text content of the skill file.
   */
  readonly content: string;
};

/**
 * Skill instructions and optional supporting files for a user turn.
 */
export type HarnessV2Skill = {
  /**
   * Stable skill name.
   */
  readonly name: string;

  /**
   * Short description used when presenting or selecting the skill.
   */
  readonly description: string;

  /**
   * Main instruction content supplied to the harness.
   */
  readonly content: string;

  /**
   * Optional supporting files made available with the skill.
   */
  readonly files?: ReadonlyArray<HarnessV2SkillFile>;
};

/**
 * Response format requested for a turn, derived from the agent's `output`
 * specification.
 */
export type HarnessV2ResponseFormat =
  | {
      /**
       * Plain text response.
       */
      readonly type: 'text';
    }
  | {
      /**
       * JSON response, optionally constrained to a JSON Schema.
       */
      readonly type: 'json';

      /**
       * Optional JSON Schema constraining the generated JSON output.
       */
      readonly schema?: JSONSchema7;

      /**
       * Optional name for the structured output schema.
       */
      readonly name?: string;

      /**
       * Optional description of the expected structured output.
       */
      readonly description?: string;
    };

/**
 * Adapter-facing configuration carried by a prompt submission. When multiple
 * queued prompts are delivered together as a single turn, the adapter must use
 * the turn settings from the latest queued prompt among them.
 */
export type HarnessV2TurnSettings = {
  /**
   * MCP servers available for this turn.
   */
  readonly mcpServers?: Readonly<Record<string, HarnessV2McpServerConfig>>;

  /**
   * Optional model identifier requested for this turn.
   */
  readonly model?: string;

  /**
   * Optional reasoning effort level requested for this turn.
   */
  readonly reasoning?: HarnessV2Reasoning;

  /**
   * Optional AI SDK provider-specific options forwarded to underlying model
   * requests for this turn.
   */
  readonly providerOptions?: HarnessV2ProviderOptions;

  /**
   * Skills available to the harness while processing this turn.
   */
  readonly skills: ReadonlyArray<HarnessV2Skill>;

  /**
   * Optional system-level instructions for this turn.
   */
  readonly instructions?: string;

  /**
   * Host tools active for this turn.
   */
  readonly activeTools: ReadonlyArray<HarnessV2ToolSpec>;

  /**
   * Built-in tool names active for this turn when tool filtering disables
   * one or more built-in tools. Omitted when all built-in tools are active.
   */
  readonly activeBuiltinToolNames?: ReadonlyArray<string>;

  /**
   * Optional response format derived from the agent's construction-time
   * `output` specification. This is not a public per-turn override.
   */
  readonly responseFormat?: HarnessV2ResponseFormat;
};
