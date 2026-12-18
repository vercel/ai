const DEFAULT_MAX_PAGES = 100;
const DEFAULT_MAX_TOOLS = 2000;
const DEFAULT_MAX_CATALOG_BYTES = 4 * 1024 * 1024;

/**
 * Single page returned by an MCP client's `listTools` call.
 */
export type ListMcpToolsPage<TTool> = {
  /**
   * Tool definitions returned on this page.
   */
  readonly tools: ReadonlyArray<TTool>;

  /**
   * Opaque cursor for the next page, if any.
   */
  readonly nextCursor?: string | null;
};

/**
 * Options for bounded MCP tool catalog discovery.
 */
export type ListMcpToolsBoundedOptions<TTool> = {
  /**
   * Server name included in limit error messages.
   */
  readonly serverName: string;

  /**
   * Fetches one page of MCP tool definitions.
   */
  readonly listPage: (options: {
    readonly cursor?: string;
    readonly abortSignal?: AbortSignal;
  }) => PromiseLike<ListMcpToolsPage<TTool>>;

  /**
   * Optional abort signal checked before each page request.
   */
  readonly abortSignal?: AbortSignal;

  /**
   * Maximum pages fetched per server. Defaults to 100.
   */
  readonly maxPages?: number;

  /**
   * Maximum total tools retained per server. Defaults to 2000.
   */
  readonly maxTools?: number;

  /**
   * Maximum cumulative serialized catalog size in UTF-16 code units per server.
   * Defaults to 4 MiB.
   */
  readonly maxCatalogBytes?: number;
};

/**
 * Fetches paginated MCP tool definitions while enforcing page count, tool
 * count, cumulative catalog byte size, and cursor-cycle limits before
 * retaining each page.
 */
export async function listMcpToolsBounded<TTool>(
  options: ListMcpToolsBoundedOptions<TTool>,
): Promise<TTool[]> {
  const {
    serverName,
    listPage,
    abortSignal,
    maxPages = DEFAULT_MAX_PAGES,
    maxTools = DEFAULT_MAX_TOOLS,
    maxCatalogBytes = DEFAULT_MAX_CATALOG_BYTES,
  } = options;
  const safeMaxPages = Math.max(1, Math.floor(maxPages));
  const safeMaxTools = Math.max(0, Math.floor(maxTools));
  const safeMaxCatalogBytes = Math.max(0, Math.floor(maxCatalogBytes));

  const tools: TTool[] = [];
  const seenCursors = new Set<string>();
  let cursor: string | undefined;
  let pages = 0;
  let catalogBytes = 0;

  for (;;) {
    abortSignal?.throwIfAborted();
    pages += 1;
    if (pages > safeMaxPages) {
      throw new Error(
        `MCP server ${JSON.stringify(serverName)} exceeded the maximum of ${safeMaxPages} tool discovery pages.`,
      );
    }

    const pageOpts: { cursor?: string; abortSignal?: AbortSignal } = {};
    if (cursor !== undefined) pageOpts.cursor = cursor;
    if (abortSignal !== undefined) pageOpts.abortSignal = abortSignal;
    const page = await listPage(pageOpts);

    if (tools.length + page.tools.length > safeMaxTools) {
      throw new Error(
        `MCP server ${JSON.stringify(serverName)} exceeded the maximum of ${safeMaxTools} discovered tools.`,
      );
    }

    for (const tool of page.tools) {
      const size = JSON.stringify(tool)?.length ?? 0;
      if (catalogBytes + size > safeMaxCatalogBytes) {
        throw new Error(
          `MCP server ${JSON.stringify(serverName)} exceeded the maximum catalog size of ${safeMaxCatalogBytes} bytes.`,
        );
      }
      catalogBytes += size;
      tools.push(tool);
    }

    const nextCursor = page.nextCursor;
    if (nextCursor == null || nextCursor === '') {
      break;
    }
    if (seenCursors.has(nextCursor)) {
      throw new Error(
        `MCP server ${JSON.stringify(serverName)} returned a repeated pagination cursor during tool discovery.`,
      );
    }
    seenCursors.add(nextCursor);
    cursor = nextCursor;
  }

  return tools;
}
