import { createHash } from 'node:crypto';
import type {
  HarnessV2ToolExecutionValue,
  HarnessV2TurnSettings,
} from '@ai-sdk/harness';
import {
  createMCPClient,
  type ListToolsResult,
  type MCPClient,
} from '@ai-sdk/mcp';
import type { JSONValue } from '@ai-sdk/provider';

/**
 * One discovered MCP tool entry stored in the serializable discovery catalog.
 */
export type OpenCodeMcpCatalogTool = {
  /**
   * Model-facing tool name (`mcp__<server>__<tool>`, truncated to 64 chars).
   */
  name: string;

  /**
   * Original tool name reported by the MCP server.
   */
  remoteName: string;

  /**
   * Human-readable tool description.
   */
  description: string;

  /**
   * JSON Schema describing the tool's input parameters.
   */
  inputSchema: JSONValue;
};

/**
 * Serializable MCP discovery snapshot recorded in a `mcp.discovery` effect so
 * replayed drives do not reconnect to MCP servers during discovery.
 */
export type OpenCodeMcpCatalog = {
  /**
   * Discovered servers in configuration order.
   */
  servers: Array<{
    /**
     * Configured server key.
     */
    name: string;

    /**
     * Optional server instructions returned during MCP initialization.
     */
    instructions?: string;

    /**
     * Discovered tools from this server.
     */
    tools: OpenCodeMcpCatalogTool[];
  }>;
};

/**
 * Executable MCP tool descriptor bound to a turn-local `OpenCodeMcpRuntime`.
 */
export type OpenCodeMcpTool = OpenCodeMcpCatalogTool & {
  /**
   * Configured server key that owns this tool.
   */
  serverName: string;

  /**
   * Executes the remote MCP tool with the provided arguments.
   */
  execute(options: {
    /**
     * Parsed JSON tool arguments.
     */
    input: unknown;

    /**
     * Abort signal for the call.
     */
    abortSignal: AbortSignal;
  }): Promise<HarnessV2ToolExecutionValue>;
};

/**
 * Turn-local MCP runtime separating discovery from lazy tool execution.
 */
export type OpenCodeMcpRuntime = {
  /**
   * Connects to each configured Streamable HTTP server and returns a
   * serializable catalog of discovered tools and instructions.
   */
  discover(options: { abortSignal: AbortSignal }): Promise<OpenCodeMcpCatalog>;

  /**
   * Reconstructs executable tool wrappers from a cached catalog without
   * opening network connections until a tool is actually called.
   */
  createTools(options: { catalog: OpenCodeMcpCatalog }): OpenCodeMcpTool[];

  /**
   * Closes all open MCP clients.
   */
  close(): Promise<void>;
};

const MAX_MCP_TOOL_NAME_LENGTH = 64;

/**
 * Formats a stable, model-facing MCP tool name (`mcp__<server>__<tool>`),
 * truncating to 64 characters with a SHA-256 suffix when needed.
 */
export function formatOpenCodeMcpToolName(options: {
  /**
   * Configured server name.
   */
  serverName: string;

  /**
   * Remote tool name.
   */
  toolName: string;
}): string {
  const sanitize = (value: string) => value.replace(/[^A-Za-z0-9_-]/g, '_');
  const candidate = `mcp__${sanitize(options.serverName)}__${sanitize(options.toolName)}`;
  if (candidate.length <= MAX_MCP_TOOL_NAME_LENGTH) {
    return candidate;
  }
  const suffix = createHash('sha256')
    .update(`${options.serverName}\0${options.toolName}`)
    .digest('hex')
    .slice(0, 8);
  return `${candidate.slice(0, MAX_MCP_TOOL_NAME_LENGTH - 9)}_${suffix}`;
}

/**
 * Formats discovered MCP server instructions into a single instruction block.
 */
export function formatOpenCodeMcpInstructions(options: {
  /**
   * Discovered MCP catalog.
   */
  catalog?: OpenCodeMcpCatalog;
}): string {
  const servers = options.catalog?.servers ?? [];
  const blocks: string[] = [];
  for (const server of servers) {
    const trimmed = server.instructions?.trim();
    if (trimmed != null && trimmed.length > 0) {
      blocks.push(`# MCP Server: ${server.name}\n\n${trimmed}`);
    }
  }
  return blocks.join('\n\n');
}

/**
 * Converts an MCP `callTool` response into a `HarnessV2ToolExecutionValue`.
 */
function toMcpExecutionValue(options: {
  /**
   * Raw result returned by `MCPClient.callTool`.
   */
  result: unknown;
}): HarnessV2ToolExecutionValue {
  const { result } = options;
  const record =
    typeof result === 'object' && result !== null
      ? (result as Record<string, unknown>)
      : undefined;
  const isError = record?.isError === true;
  const content = Array.isArray(record?.content) ? record.content : undefined;
  const parts: Array<
    | { type: 'text'; text: string }
    | { type: 'image-data'; data: string; mediaType: string }
  > = [];

  if (content != null) {
    for (const item of content) {
      if (typeof item !== 'object' || item === null) continue;
      const entry = item as Record<string, unknown>;
      if (entry.type === 'text' && typeof entry.text === 'string') {
        parts.push({ type: 'text', text: entry.text });
      } else if (
        entry.type === 'image' &&
        typeof entry.data === 'string' &&
        typeof entry.mimeType === 'string'
      ) {
        parts.push({
          type: 'image-data',
          data: entry.data,
          mediaType: entry.mimeType,
        });
      }
    }
  }

  if (parts.length === 0) {
    parts.push({
      type: 'text',
      text: typeof result === 'string' ? result : JSON.stringify(result),
    });
  }

  return {
    raw: result as JSONValue,
    modelOutput: {
      type: 'content',
      value: parts,
    },
    isError,
  };
}

/**
 * Creates a turn-local Streamable HTTP MCP runtime backed by `@ai-sdk/mcp`.
 */
export function createOpenCodeMcpRuntime(options: {
  /**
   * Configured MCP servers for the turn.
   */
  mcpServers: NonNullable<HarnessV2TurnSettings['mcpServers']>;

  /**
   * Abort signal scoped to the drive or turn.
   */
  abortSignal: AbortSignal;
}): OpenCodeMcpRuntime {
  const connections = new Map<string, Promise<MCPClient>>();
  let closed = false;

  const close = async () => {
    if (closed) return;
    closed = true;
    options.abortSignal.removeEventListener('abort', onAbort);
    await Promise.allSettled(
      [...connections.values()].map(async connection =>
        (await connection).close(),
      ),
    );
  };

  const onAbort = () => {
    void close();
  };
  options.abortSignal.addEventListener('abort', onAbort, { once: true });

  const connect = (serverName: string): Promise<MCPClient> => {
    options.abortSignal.throwIfAborted();
    if (closed) {
      throw new Error('OpenCode MCP runtime is closed.');
    }
    const existing = connections.get(serverName);
    if (existing != null) {
      return existing;
    }
    const config = Object.hasOwn(options.mcpServers, serverName)
      ? options.mcpServers[serverName]
      : undefined;
    if (
      config == null ||
      (config.type !== undefined && config.type !== 'http')
    ) {
      throw new Error('OpenCode MCP servers must use Streamable HTTP.');
    }
    const headers = config.headers == null ? undefined : { ...config.headers };
    const connection = createMCPClient({
      transport: {
        type: 'http',
        url: config.url,
        headers,
      },
      initializationOptions: { signal: options.abortSignal },
    });
    connections.set(serverName, connection);
    return connection;
  };

  return {
    async discover({ abortSignal }) {
      try {
        const servers: OpenCodeMcpCatalog['servers'] = [];
        for (const serverName of Object.keys(options.mcpServers)) {
          const client = await connect(serverName);
          const definitions: ListToolsResult['tools'] = [];
          let cursor: string | undefined;
          do {
            const page = await client.listTools({
              params: cursor === undefined ? undefined : { cursor },
              options: { signal: abortSignal },
            });
            definitions.push(...page.tools);
            cursor = page.nextCursor;
          } while (cursor != null);

          servers.push({
            name: serverName,
            instructions: client.instructions,
            tools: definitions.map(definition => ({
              name: formatOpenCodeMcpToolName({
                serverName,
                toolName: definition.name,
              }),
              remoteName: definition.name,
              description: definition.description ?? '',
              inputSchema: (definition.inputSchema ?? {
                type: 'object',
                properties: {},
              }) as JSONValue,
            })),
          });
        }
        return { servers };
      } catch (error) {
        await close();
        throw error;
      }
    },

    createTools({ catalog }) {
      const tools: OpenCodeMcpTool[] = [];
      for (const server of catalog.servers) {
        for (const tool of server.tools) {
          tools.push({
            ...tool,
            serverName: server.name,
            async execute({ input, abortSignal }) {
              const client = await connect(server.name);
              const callAbortSignal = AbortSignal.any([
                options.abortSignal,
                abortSignal,
              ]);
              const result = await client.callTool({
                name: tool.remoteName,
                arguments: (typeof input === 'object' && input !== null
                  ? input
                  : {}) as Record<string, unknown>,
                options: { signal: callAbortSignal },
              });
              return toMcpExecutionValue({ result });
            },
          });
        }
      }
      return tools;
    },

    close,
  };
}
