import type { JSONSchema7 } from '@ai-sdk/provider';
import { isRecord } from '@ai-sdk/provider-utils';

/**
 * Name of Pi's built-in deferred tool search tool.
 */
export const PI_TOOL_SEARCH_TOOL_NAME = 'tool_search' as const;

/**
 * Default maximum number of deferred tools returned by one `tool_search` call.
 */
export const DEFAULT_PI_TOOL_SEARCH_LIMIT = 8;

const MAX_PI_TOOL_SEARCH_LIMIT = 20;

const WORD_SEGMENTER = new Intl.Segmenter(undefined, { granularity: 'word' });

const STOP_WORDS = new Set([
  'a',
  'an',
  'and',
  'are',
  'as',
  'at',
  'be',
  'by',
  'for',
  'from',
  'in',
  'is',
  'it',
  'of',
  'on',
  'or',
  'that',
  'the',
  'to',
  'with',
]);

/**
 * Input shape for Pi's built-in `tool_search` tool.
 */
export type PiToolSearchInput = {
  /**
   * Natural-language query or tool name keywords to search for.
   */
  readonly query: string;

  /**
   * Maximum number of matching tools to return and load. Defaults to 8.
   */
  readonly limit?: number;
};

/**
 * Output shape for Pi's built-in `tool_search` tool.
 */
export type PiToolSearchOutput = {
  /**
   * Matching deferred tools loaded by this call, available on the next step.
   */
  readonly loaded: ReadonlyArray<{
    /**
     * Tool name.
     */
    readonly name: string;

    /**
     * Tool description.
     */
    readonly description: string;
  }>;
};

/**
 * Searchable metadata for one deferred tool (host tool or MCP tool).
 */
export type PiDeferredToolEntry = {
  /**
   * Model-facing tool name.
   */
  readonly name: string;

  /**
   * Tool description.
   */
  readonly description: string;

  /**
   * Optional JSON Schema of the tool's input, indexed for property names and
   * descriptions.
   */
  readonly inputSchema?: JSONSchema7;

  /**
   * Optional MCP server name that owns this tool.
   */
  readonly serverName?: string;
};

/**
 * Normalizes text to NFC lowercase and splits it into searchable word tokens,
 * supporting non-ASCII scripts and camelCase / snake_case identifiers.
 */
function tokenize(text: string): string[] {
  const normalized = text
    .normalize('NFC')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_./:-]+/g, ' ')
    .toLowerCase();
  const tokens: string[] = [];
  for (const segment of WORD_SEGMENTER.segment(normalized)) {
    if (!segment.isWordLike) continue;
    const token = segment.segment.trim();
    if (token.length === 0) continue;
    tokens.push(token);
  }
  return tokens;
}

/**
 * Resolves a local JSON Pointer (`#/$defs/...` or `#/definitions/...`) within
 * a root JSON Schema.
 */
function resolveLocalRef(options: {
  root: Record<string, unknown>;
  ref: string;
}): Record<string, unknown> | undefined {
  if (!options.ref.startsWith('#/')) return undefined;
  const parts = options.ref
    .slice(2)
    .split('/')
    .map(part => part.replace(/~1/g, '/').replace(/~0/g, '~'));
  let current: unknown = options.root;
  for (const part of parts) {
    if (!isRecord(current)) return undefined;
    current = current[part];
  }
  return isRecord(current) ? current : undefined;
}

/**
 * Extracts searchable property names and descriptions from a JSON Schema,
 * following local `$ref` pointers once to avoid cycles.
 */
function extractSchemaSearchText(schema: JSONSchema7 | undefined): string {
  if (!isRecord(schema)) return '';
  const root = schema;
  const parts: string[] = [];
  const visitedRefs = new Set<string>();

  const visit = (node: unknown): void => {
    if (!isRecord(node)) return;
    if (typeof node.$ref === 'string') {
      if (visitedRefs.has(node.$ref)) return;
      visitedRefs.add(node.$ref);
      const target = resolveLocalRef({ root, ref: node.$ref });
      if (target != null) visit(target);
    }
    if (typeof node.description === 'string') {
      parts.push(node.description);
    }
    if (isRecord(node.properties)) {
      for (const [propName, propSchema] of Object.entries(node.properties)) {
        parts.push(propName);
        visit(propSchema);
      }
    }
    if (node.items != null) {
      if (Array.isArray(node.items)) {
        for (const item of node.items) visit(item);
      } else {
        visit(node.items);
      }
    }
    for (const combinator of ['anyOf', 'oneOf', 'allOf'] as const) {
      const variants = node[combinator];
      if (Array.isArray(variants)) {
        for (const variant of variants) visit(variant);
      }
    }
  };

  visit(root);
  return parts.join(' ');
}

/**
 * Ranks and returns deferred tools matching `query`, capped at `limit`.
 */
export function searchPiDeferredTools(options: {
  /**
   * Deferred tools available to search.
   */
  entries: ReadonlyArray<PiDeferredToolEntry>;

  /**
   * Search query provided by the model.
   */
  query: string;

  /**
   * Maximum number of tools to return (defaults to 8, clamped to 1..20).
   */
  limit?: number;
}): PiDeferredToolEntry[] {
  const { entries, query } = options;
  const rawLimit = options.limit ?? DEFAULT_PI_TOOL_SEARCH_LIMIT;
  const limit = Math.min(
    MAX_PI_TOOL_SEARCH_LIMIT,
    Math.max(1, Number.isFinite(rawLimit) ? Math.floor(rawLimit) : 8),
  );
  const rawTokens = tokenize(query);
  const filteredTokens = rawTokens.filter(token => !STOP_WORDS.has(token));
  const queryTokens = Array.from(
    new Set(filteredTokens.length > 0 ? filteredTokens : rawTokens),
  );
  if (queryTokens.length === 0) return [];

  const normalizedQuery = query.normalize('NFC').toLowerCase().trim();
  const scored: Array<{
    entry: PiDeferredToolEntry;
    matchedWords: number;
    score: number;
    index: number;
  }> = [];

  for (let index = 0; index < entries.length; index++) {
    const entry = entries[index];
    if (entry == null) continue;
    const nameLower = entry.name.normalize('NFC').toLowerCase();
    const nameTokens = new Set(tokenize(entry.name));
    const serverTokens = new Set(
      entry.serverName != null ? tokenize(entry.serverName) : [],
    );
    const descriptionTokens = new Set(tokenize(entry.description));
    const schemaTokens = new Set(
      tokenize(extractSchemaSearchText(entry.inputSchema)),
    );

    let matchedWords = 0;
    let score = 0;

    if (normalizedQuery === nameLower || normalizedQuery.includes(nameLower)) {
      score += 50;
    }

    for (const token of queryTokens) {
      let matched = false;
      if (nameTokens.has(token)) {
        score += 10;
        matched = true;
      } else if (nameLower.includes(token)) {
        score += 6;
        matched = true;
      }
      if (serverTokens.has(token)) {
        score += 5;
        matched = true;
      }
      if (descriptionTokens.has(token)) {
        score += 3;
        matched = true;
      }
      if (schemaTokens.has(token)) {
        score += 2;
        matched = true;
      }
      if (matched) matchedWords++;
    }

    if (matchedWords > 0 || score > 0) {
      scored.push({ entry, matchedWords, score, index });
    }
  }

  scored.sort(
    (left, right) =>
      right.matchedWords - left.matchedWords ||
      right.score - left.score ||
      left.index - right.index,
  );

  return scored.slice(0, limit).map(item => item.entry);
}

/**
 * Formats the model-facing text result of a `tool_search` call.
 */
export function formatPiToolSearchResult(options: {
  /**
   * Tools matched and loaded by the search.
   */
  loaded: ReadonlyArray<{
    readonly name: string;
    readonly description: string;
  }>;
}): string {
  if (options.loaded.length === 0) {
    return 'No matching deferred tools found.';
  }
  const lines = options.loaded.map(item =>
    item.description.length > 0
      ? `- ${item.name}: ${item.description}`
      : `- ${item.name}`,
  );
  return `Loaded ${options.loaded.length} deferred tool${options.loaded.length === 1 ? '' : 's'} (now available to call):\n${lines.join('\n')}`;
}

/**
 * Extracts loaded tool names from a recorded `tool_search` execution value.
 */
export function extractLoadedPiToolNames(raw: unknown): string[] {
  if (!isRecord(raw) || !Array.isArray(raw.loaded)) return [];
  const names: string[] = [];
  for (const item of raw.loaded) {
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
