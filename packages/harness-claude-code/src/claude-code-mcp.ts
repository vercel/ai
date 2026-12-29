import type {
  HarnessV2ToolExecutionValue,
  HarnessV2ToolResultOutput,
  HarnessV2ToolSpec,
  HarnessV2TurnSettings,
} from '@ai-sdk/harness';
import { listMcpToolsBoundedV2 } from '@ai-sdk/harness/utils';
import { createMCPClient, type MCPClient } from '@ai-sdk/mcp';
import type { JSONSchema7, JSONValue } from '@ai-sdk/provider';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { HOST_TOOL_SERVER_NAME } from './claude-code-host-tools';
import { toJSONValue } from './to-json-value';

/**
 * Tools of the session's MCP servers, as recorded by the discovery effect.
 */
export type ClaudeCodeMcpCatalog = {
  /**
   * Servers in configuration order.
   */
  servers: Array<{
    /**
     * Configuration key of the server, which Claude Code puts into its tool
     * names (`mcp__<server>__<tool>`).
     */
    name: string;

    /**
     * Instructions from the server's initialization handshake.
     */
    instructions?: string;

    /**
     * Tools the server listed.
     */
    tools: Array<{
      /**
       * Name of the tool on its server.
       */
      name: string;

      /**
       * Description of the tool.
       */
      description?: string;

      /**
       * JSON Schema of the tool's input.
       */
      inputSchema: JSONSchema7;
    }>;
  }>;
};

/**
 * Host-side connections to the session's MCP servers. Claude Code reaches
 * their tools through in-process MCP servers, so every call runs on the host.
 */
export type ClaudeCodeMcpRuntime = {
  /**
   * Lists the tools of all servers.
   */
  discover(): Promise<ClaudeCodeMcpCatalog>;

  /**
   * Calls a tool of a server.
   */
  callTool(options: {
    server: string;
    tool: string;
    input: JSONValue;
    abortSignal: AbortSignal;
  }): Promise<HarnessV2ToolExecutionValue>;

  /**
   * Closes all connections.
   */
  close(): Promise<void>;
};

/**
 * Creates the host-side MCP connections of a turn. Servers connect lazily.
 */
export function createClaudeCodeMcpRuntime(options: {
  mcpServers: NonNullable<HarnessV2TurnSettings['mcpServers']>;
  abortSignal: AbortSignal;
}): ClaudeCodeMcpRuntime {
  const { mcpServers, abortSignal } = options;
  const connections = new Map<string, Promise<MCPClient>>();

  for (const name of Object.keys(mcpServers)) {
    if (name === HOST_TOOL_SERVER_NAME) {
      throw new Error(
        `The MCP server name '${HOST_TOOL_SERVER_NAME}' is reserved for the app's own tools.`,
      );
    }
  }

  const connect = (name: string): Promise<MCPClient> => {
    abortSignal.throwIfAborted();
    const existing = connections.get(name);
    if (existing != null) return existing;
    const config = mcpServers[name];
    if (config == null || (config.type != null && config.type !== 'http')) {
      throw new Error('Claude Code MCP servers must use Streamable HTTP.');
    }
    const connection = createMCPClient({
      transport: {
        type: 'http',
        url: config.url,
        headers: config.headers == null ? undefined : { ...config.headers },
      },
      initializationOptions: { signal: abortSignal },
    });
    connections.set(name, connection);
    return connection;
  };

  return {
    async discover() {
      const servers: ClaudeCodeMcpCatalog['servers'] = [];
      const seenToolNames = new Set<string>();
      for (const name of Object.keys(mcpServers)) {
        const client = await connect(name);
        const definitions = await listMcpToolsBoundedV2({
          serverName: name,
          abortSignal,
          listPage: ({ cursor, abortSignal: signal }) =>
            client.listTools({
              params: cursor == null ? undefined : { cursor },
              options: { signal },
            }),
        });
        const tools: ClaudeCodeMcpCatalog['servers'][number]['tools'] =
          definitions.map(tool => {
            const qualifiedName = `mcp__${name}__${tool.name}`;
            if (qualifiedName.startsWith(`mcp__${HOST_TOOL_SERVER_NAME}__`)) {
              throw new Error(
                `Claude Code MCP tool '${qualifiedName}' collides with the reserved host tool prefix 'mcp__${HOST_TOOL_SERVER_NAME}__'.`,
              );
            }
            if (seenToolNames.has(qualifiedName)) {
              throw new Error(
                `Claude Code MCP tool name collision: '${qualifiedName}' is declared by multiple MCP servers or tools.`,
              );
            }
            seenToolNames.add(qualifiedName);
            return {
              name: tool.name,
              description: tool.description,
              inputSchema: tool.inputSchema as JSONSchema7,
            };
          });
        servers.push({ name, instructions: client.instructions, tools });
      }
      return { servers };
    },

    async callTool({ server, tool, input, abortSignal: callAbortSignal }) {
      const result = (await (
        await connect(server)
      ).callTool({
        name: tool,
        arguments: (input ?? {}) as Record<string, unknown>,
        options: { signal: AbortSignal.any([abortSignal, callAbortSignal]) },
      })) as CallToolResult;
      return {
        raw: toJSONValue({ value: result }),
        modelOutput: toToolResultOutput(result),
        isError: result.isError === true,
      };
    },

    async close() {
      await Promise.allSettled(
        [...connections.values()].map(async connection =>
          (await connection).close(),
        ),
      );
      connections.clear();
    },
  };
}

/**
 * Returns the server and tool of a tool name of Claude Code if it refers to a
 * tool of one of the session's MCP servers.
 */
export function parseClaudeCodeMcpToolName(options: {
  claudeToolName: string;
  catalog: ClaudeCodeMcpCatalog;
}): { server: string; tool: string } | undefined {
  let matched: { server: string; tool: string } | undefined;
  for (const server of options.catalog.servers) {
    const prefix = `mcp__${server.name}__`;
    if (!options.claudeToolName.startsWith(prefix)) continue;
    const tool = options.claudeToolName.slice(prefix.length);
    if (server.tools.some(candidate => candidate.name === tool)) {
      if (matched != null) {
        return undefined;
      }
      matched = { server: server.name, tool };
    }
  }
  return matched;
}

/**
 * Returns the tool specs of a server of the catalog.
 */
export function getMcpToolSpecs(options: {
  server: ClaudeCodeMcpCatalog['servers'][number];
  deferLoading?: boolean;
}): HarnessV2ToolSpec[] {
  const { server, deferLoading } = options;
  return server.tools.map(tool =>
    deferLoading === undefined
      ? {
          name: tool.name,
          description: tool.description,
          inputSchema: tool.inputSchema,
        }
      : {
          name: tool.name,
          description: tool.description,
          inputSchema: tool.inputSchema,
          deferLoading,
        },
  );
}

/**
 * Converts the host's recorded value of an MCP call back into the MCP result
 * Claude Code receives.
 */
export function toMcpCallToolResult(
  value: HarnessV2ToolExecutionValue,
): CallToolResult {
  const raw = value.raw as { content?: unknown } | null;
  if (raw != null && typeof raw === 'object' && Array.isArray(raw.content)) {
    return raw as CallToolResult;
  }
  return {
    content: [{ type: 'text', text: JSON.stringify(value.raw) }],
    isError: value.isError === true,
  };
}

/**
 * Converts an MCP result into the model-facing output the host records.
 */
function toToolResultOutput(result: CallToolResult): HarnessV2ToolResultOutput {
  return {
    type: 'content',
    value: result.content.map(part => {
      if (part.type === 'text')
        return { type: 'text' as const, text: part.text };
      if (part.type === 'image') {
        return {
          type: 'file' as const,
          mediaType: part.mimeType,
          data: { type: 'data' as const, data: part.data },
        };
      }
      return { type: 'text' as const, text: JSON.stringify(part) };
    }),
  };
}
