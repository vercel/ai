import { jsonSchema, tool, type Tool } from '@ai-sdk/provider-utils';
import { InvalidArgumentError } from '../error/invalid-argument-error';

const toolSearchSymbol = Symbol.for('vercel.ai.toolSearch');
const toolSearchFunctionSymbol = Symbol.for('vercel.ai.toolSearch.search');
const toolSearchMaxResultsSymbol = Symbol.for(
  'vercel.ai.toolSearch.maxResults',
);
const toolSearchCatalogSymbol = Symbol.for('vercel.ai.toolSearch.catalog');

type ToolSearchFunction = (options: {
  query: string;
  tools: Array<{ name: string; description?: string }>;
}) => string[] | PromiseLike<string[]>;

type ToolSearchInput = { query: string };
type ToolSearchOutput = {
  tools: Array<{ name: string; summary?: string; description?: string }>;
};

/**
 * Search deferred tools by name and description. The surrounding generation
 * binds the search registry and makes matches available on the next step.
 * Use directly or through code mode with `toolDiscovery: 'conversation'`.
 */
export function toolSearch({
  search,
  maxResults = 5,
  catalog = false,
}: {
  /**
   * Search eligible deferred tools and return their names in ranked order.
   * Supports synchronous and asynchronous callbacks. Unknown names and
   * duplicates are ignored before applying the result limit.
   */
  search?: ToolSearchFunction;
  /**
   * Maximum number of matching tools returned per search.
   *
   * @default 5
   */
  maxResults?: number;
  /**
   * Include the names and summaries of eligible deferred tools
   * in the search tool description. Useful for tool discovery catalogs.
   *
   * @default false
   */
  catalog?: boolean;
} = {}): Tool<ToolSearchInput, ToolSearchOutput> & {
  type: 'function';
} {
  if (!Number.isSafeInteger(maxResults) || maxResults < 1) {
    throw new InvalidArgumentError({
      parameter: 'maxResults',
      value: maxResults,
      message: 'maxResults must be a positive safe integer.',
    });
  }

  return Object.assign(
    tool({
      description: `${search == null ? 'Search for tools by keywords in their names and descriptions.' : 'Search for tools matching a query.'} Returns up to ${maxResults === 5 ? 'five' : maxResults} matching tools. Matches become available on the next model step, after this execution finishes. Wait for their tool definitions before calling the discovered tools. If no tools match, try different keywords.`,
      inputSchema: jsonSchema<ToolSearchInput>({
        type: 'object',
        properties: { query: { type: 'string', minLength: 1 } },
        required: ['query'],
        additionalProperties: false,
      }),
      outputSchema: jsonSchema<ToolSearchOutput>({
        type: 'object',
        properties: {
          tools: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                name: { type: 'string' },
                summary: { type: 'string' },
                description: { type: 'string' },
              },
              required: ['name'],
              additionalProperties: false,
            },
          },
        },
        required: ['tools'],
        additionalProperties: false,
      }),
      execute: () => {
        throw new Error('toolSearch must be bound by an AI SDK generation.');
      },
    }),
    {
      type: 'function' as const,
      [toolSearchSymbol]: true,
      [toolSearchFunctionSymbol]: search,
      [toolSearchMaxResultsSymbol]: maxResults,
      [toolSearchCatalogSymbol]: catalog,
    },
  );
}

export function getToolSearchMaxResults(tool: Tool): number {
  return (
    (tool as Tool & { [toolSearchMaxResultsSymbol]?: number })[
      toolSearchMaxResultsSymbol
    ] ?? 5
  );
}

export function getToolSearchFunction(
  tool: Tool,
): ToolSearchFunction | undefined {
  return (tool as Tool & { [toolSearchFunctionSymbol]?: ToolSearchFunction })[
    toolSearchFunctionSymbol
  ];
}

export function isToolSearch(tool: Tool): boolean {
  return (
    (tool as Tool & { [toolSearchSymbol]?: boolean })[toolSearchSymbol] === true
  );
}

export function getToolSearchCatalog(tool: Tool): boolean {
  return (
    (tool as Tool & { [toolSearchCatalogSymbol]?: boolean })[
      toolSearchCatalogSymbol
    ] ?? false
  );
}

export interface ToolCatalogItem {
  name: string;
  summary?: string;
}

export function getToolCatalog(tools: Tool[]): ToolCatalogItem[] {
  return tools
    .filter(
      tool =>
        tool.inputSchema &&
        typeof tool.inputSchema === 'object' &&
        'properties' in tool.inputSchema,
    )
    .map(tool => {
      const schema = tool.inputSchema as {
        properties?: Record<string, unknown>;
      };
      return {
        name: schema.properties ? Object.keys(schema.properties)[0] : 'unknown',
        summary: (tool as { summary?: string }).summary,
      };
    })
    .filter(item => item.name !== 'unknown');
}
