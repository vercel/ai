import type {
  HarnessV2ToolExecutionValue,
  HarnessV2ToolResultOutput,
  HarnessV2ToolSpec,
  HarnessV2TurnSettings,
} from '@ai-sdk/harness';
import { listMcpToolsBoundedV2 } from '@ai-sdk/harness/utils';
import {
  createMCPClient,
  type CallToolResult,
  type MCPClient,
} from '@ai-sdk/mcp';
import type { JSONSchema7, JSONValue } from '@ai-sdk/provider';
import { secureJsonParse } from '@ai-sdk/provider-utils';

/**
 * Tools of the turn's MCP servers, as recorded by the discovery effect.
 */
export type CodexMcpCatalog = {
  /**
   * Servers in configuration order.
   */
  servers: Array<{
    /**
     * Configuration key of the server, which the tool names of its tools
     * contain (`mcp__<server>__<tool>`).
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
 * Host-side connections to the turn's MCP servers. Codex reaches their tools
 * as dynamic tools of the drive, so every call runs on the host and the
 * servers' credentials never enter the sandbox.
 */
export type CodexMcpRuntime = {
  /**
   * Lists the tools of all servers.
   */
  discover(): Promise<CodexMcpCatalog>;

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
export function createCodexMcpRuntime(options: {
  mcpServers: NonNullable<HarnessV2TurnSettings['mcpServers']>;
  abortSignal: AbortSignal;
}): CodexMcpRuntime {
  const { mcpServers, abortSignal } = options;
  const connections = new Map<string, Promise<MCPClient>>();

  const connect = (name: string): Promise<MCPClient> => {
    abortSignal.throwIfAborted();
    const existing = connections.get(name);
    if (existing != null) return existing;
    const config = mcpServers[name];
    if (config == null || (config.type != null && config.type !== 'http')) {
      throw new Error('Codex MCP servers must use Streamable HTTP.');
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
      const servers: CodexMcpCatalog['servers'] = [];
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
        servers.push({
          name,
          instructions: client.instructions,
          tools: definitions.map(tool => ({
            name: tool.name,
            description: tool.description,
            inputSchema: tool.inputSchema as JSONSchema7,
          })),
        });
      }
      return { servers };
    },

    async callTool({ server, tool, input, abortSignal: callAbortSignal }) {
      const result = await (
        await connect(server)
      ).callTool({
        name: tool,
        arguments: (input ?? {}) as Record<string, unknown>,
        options: { signal: AbortSignal.any([abortSignal, callAbortSignal]) },
      });
      const serialized = JSON.stringify(result);
      return {
        raw:
          serialized === undefined
            ? null
            : (secureJsonParse(serialized) as JSONValue),
        modelOutput: toToolResultOutput(result),
        isError: (result as { isError?: unknown }).isError === true,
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
 * Returns the tool specs of the catalog's tools, named
 * `mcp__<server>__<tool>`.
 */
export function getMcpToolSpecs(options: {
  catalog?: CodexMcpCatalog;
  mcpServers?: HarnessV2TurnSettings['mcpServers'];
}): HarnessV2ToolSpec[] {
  const seen = new Set<string>();
  const specs: HarnessV2ToolSpec[] = [];
  for (const server of options.catalog?.servers ?? []) {
    const deferLoading = options.mcpServers?.[server.name]?.deferLoading;
    for (const tool of server.tools) {
      const name = `mcp__${server.name}__${tool.name}`;
      if (seen.has(name)) {
        throw new Error(
          `Codex MCP tool name collision: '${name}' is declared by multiple MCP servers or tools.`,
        );
      }
      seen.add(name);
      specs.push({
        name,
        description: tool.description,
        inputSchema: tool.inputSchema,
        ...(deferLoading === true && { deferLoading: true }),
      });
    }
  }
  return specs;
}

/**
 * Returns the server and tool of a tool name if it refers unambiguously to a
 * tool of the catalog.
 */
export function parseMcpToolName(options: {
  toolName: string;
  catalog?: CodexMcpCatalog;
}): { server: string; tool: string } | undefined {
  let matched: { server: string; tool: string } | undefined;
  for (const server of options.catalog?.servers ?? []) {
    const prefix = `mcp__${server.name}__`;
    if (!options.toolName.startsWith(prefix)) continue;
    const tool = options.toolName.slice(prefix.length);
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
 * Converts an MCP result into the model-facing output the host records. A
 * result without content, from servers of older protocol versions, becomes
 * its JSON text.
 */
function toToolResultOutput(result: CallToolResult): HarnessV2ToolResultOutput {
  const { content } = result as { content?: unknown };
  if (!Array.isArray(content)) {
    return { type: 'text', value: JSON.stringify(result) };
  }
  return {
    type: 'content',
    value: content.map(
      (part: {
        type?: unknown;
        text?: unknown;
        data?: unknown;
        mimeType?: unknown;
      }) => {
        if (part.type === 'text' && typeof part.text === 'string') {
          return { type: 'text' as const, text: part.text };
        }
        if (
          part.type === 'image' &&
          typeof part.data === 'string' &&
          typeof part.mimeType === 'string'
        ) {
          return {
            type: 'file' as const,
            mediaType: part.mimeType,
            data: { type: 'data' as const, data: part.data },
          };
        }
        return { type: 'text' as const, text: JSON.stringify(part) };
      },
    ),
  };
}
