import type { HarnessV2ToolExecutionValue } from '@ai-sdk/harness';
import { isRecord, jsonSchema } from '@ai-sdk/provider-utils';
import { toolSearch } from 'ai';
import type {
  AiSdkBuiltinToolDefinition,
  AiSdkBuiltinToolDefinitionEntry,
} from '../ai-sdk-harness';

const TOOL_SEARCH_SYMBOL = Symbol.for('vercel.ai.toolSearch');
const TOOL_SEARCH_FUNCTION_SYMBOL = Symbol.for('vercel.ai.toolSearch.search');
const TOOL_SEARCH_MAX_RESULTS_SYMBOL = Symbol.for(
  'vercel.ai.toolSearch.maxResults',
);

const DEFAULT_TOOL_SEARCH_MAX_RESULTS = 5;

/**
 * Searchable candidate passed to `AiSdkToolSearchFunction` or the default
 * keyword ranker.
 */
export type AiSdkToolSearchCandidate = {
  /**
   * Model-facing tool name.
   */
  readonly name: string;

  /**
   * Optional tool description.
   */
  readonly description?: string;
};

/**
 * Custom search callback for `createAiSdkToolSearchTool()`.
 */
export type AiSdkToolSearchFunction = (options: {
  query: string;
  tools: Array<{ name: string; description?: string }>;
}) => string[] | PromiseLike<string[]>;

/**
 * Options for `createAiSdkToolSearchTool()`.
 */
export type AiSdkToolSearchOptions = {
  /**
   * Search eligible deferred tools and return their names in ranked order.
   * Unknown names and duplicates are ignored before applying `maxResults`.
   */
  readonly search?: AiSdkToolSearchFunction;

  /**
   * Maximum number of matching tools returned per search.
   *
   * @default 5
   */
  readonly maxResults?: number;
};

/**
 * Input of a `toolSearch` built-in tool call.
 */
export type ToolSearchToolInput = {
  /**
   * Search query provided by the model.
   */
  readonly query: string;
};

/**
 * Output of a `toolSearch` built-in tool call.
 */
export type ToolSearchToolOutput = {
  /**
   * Matching deferred tools that become available on the next model step.
   */
  readonly tools: ReadonlyArray<{
    /**
     * Model-facing tool name.
     */
    readonly name: string;

    /**
     * Optional tool description.
     */
    readonly description?: string;
  }>;
};

const TOOL_SEARCH_OUTPUT_SCHEMA = jsonSchema<ToolSearchToolOutput>({
  type: 'object',
  properties: {
    tools: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          description: { type: 'string' },
        },
        required: ['name'],
        additionalProperties: false,
      },
    },
  },
  required: ['tools'],
  additionalProperties: false,
});

/**
 * Creates a built-in tool-search definition for `createAiSdk({ tools })`.
 *
 * When present in `createAiSdk({ tools })`, `@ai-sdk/harness-ai-sdk` honors
 * `deferLoading: true` on host tools and MCP servers, hiding deferred tools
 * until discovered via this tool and persisting discovered tool names in the
 * session log across steps and resumes. On turns with no deferred tools, the
 * harness omits this tool from model requests.
 */
export function createAiSdkToolSearchTool(
  options?: AiSdkToolSearchOptions,
): AiSdkBuiltinToolDefinition<ToolSearchToolInput, ToolSearchToolOutput> {
  const base = toolSearch(options);
  const searchFn = (base as Record<symbol, unknown>)[
    TOOL_SEARCH_FUNCTION_SYMBOL
  ];
  const maxResults = (base as Record<symbol, unknown>)[
    TOOL_SEARCH_MAX_RESULTS_SYMBOL
  ];

  return Object.assign(
    {
      type: 'function' as const,
      description: base.description,
      inputSchema: base.inputSchema,
      outputSchema: base.outputSchema ?? TOOL_SEARCH_OUTPUT_SCHEMA,
      replay: 'safe' as const,
    },
    {
      [TOOL_SEARCH_SYMBOL]: true,
      [TOOL_SEARCH_FUNCTION_SYMBOL]: searchFn,
      [TOOL_SEARCH_MAX_RESULTS_SYMBOL]: maxResults,
    },
  );
}

/**
 * Returns whether a built-in tool definition is a tool-search tool (created by
 * `createAiSdkToolSearchTool()` or `ai`'s `toolSearch()`).
 */
export function isAiSdkToolSearchTool(tool: unknown): boolean {
  return (
    isRecord(tool) &&
    (tool as Record<symbol, unknown>)[TOOL_SEARCH_SYMBOL] === true
  );
}

/**
 * Tokenizes a tool name, description, or query into lowercase Unicode words,
 * splitting camelCase boundaries the same way as AI SDK's `toolSearch()`.
 */
function tokenize(text: string): string[] {
  return (
    text
      .replace(/([a-z\d])([A-Z])/g, '$1 $2')
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu) ?? []
  );
}

/**
 * Executes a `toolSearch` built-in tool call against the turn's deferred
 * candidate tools and returns the serializable tool execution value.
 */
export async function executeAiSdkToolSearch(options: {
  /**
   * Built-in tool-search definition carrying optional custom `search` and
   * `maxResults` metadata.
   */
  definition: AiSdkBuiltinToolDefinitionEntry;

  /**
   * Model-provided search input.
   */
  input: ToolSearchToolInput;

  /**
   * Eligible deferred host and MCP tools for the current turn.
   */
  candidates: ReadonlyArray<AiSdkToolSearchCandidate>;
}): Promise<HarnessV2ToolExecutionValue<ToolSearchToolOutput>> {
  const { definition, input, candidates } = options;
  const symbols = definition as Record<symbol, unknown>;
  const customSearch =
    typeof symbols[TOOL_SEARCH_FUNCTION_SYMBOL] === 'function'
      ? (symbols[TOOL_SEARCH_FUNCTION_SYMBOL] as AiSdkToolSearchFunction)
      : undefined;
  const rawMaxResults = symbols[TOOL_SEARCH_MAX_RESULTS_SYMBOL];
  const maxResults =
    typeof rawMaxResults === 'number' &&
    Number.isSafeInteger(rawMaxResults) &&
    rawMaxResults >= 1
      ? rawMaxResults
      : DEFAULT_TOOL_SEARCH_MAX_RESULTS;

  const query = typeof input?.query === 'string' ? input.query : '';
  const availableTools = candidates.map(({ name, description }) => {
    const entry: { name: string; description?: string } = { name };
    if (description != null) {
      entry.description = description;
    }
    return entry;
  });
  const toolsByName = new Map(availableTools.map(tool => [tool.name, tool]));
  const terms = [...new Set(tokenize(query))];

  const rankedNames = customSearch
    ? await customSearch({
        query,
        tools: availableTools.map(tool => ({ ...tool })),
      })
    : availableTools
        .map(({ name, description }) => {
          const nameTerms = tokenize(name);
          const descriptionTerms = tokenize(description ?? '');
          const score = terms.reduce(
            (total, term) =>
              total +
              (nameTerms.includes(term) ? 2 : 0) +
              (descriptionTerms.includes(term) ? 1 : 0),
            0,
          );
          return { name, score };
        })
        .filter(match => match.score > 0)
        .sort((left, right) => right.score - left.score)
        .map(match => match.name);

  const matches = [...new Set(rankedNames)]
    .flatMap(name => {
      const match = toolsByName.get(name);
      return match == null ? [] : [match];
    })
    .slice(0, maxResults);

  return { raw: { tools: matches } };
}

/**
 * Extracts discovered tool names from a recorded `toolSearch` raw output.
 */
export function extractDiscoveredAiSdkToolNames(raw: unknown): string[] {
  if (!isRecord(raw) || !Array.isArray(raw.tools)) return [];
  const names: string[] = [];
  for (const item of raw.tools) {
    if (
      isRecord(item) &&
      typeof item.name === 'string' &&
      item.name.length > 0
    ) {
      names.push(item.name);
    }
  }
  return names;
}
