import { createHash } from 'node:crypto';
import type {
  HarnessV2ToolExecutionValue,
  HarnessV2TurnSettings,
} from '@ai-sdk/harness';
import { listMcpToolsBoundedV2 } from '@ai-sdk/harness/utils';
import {
  createMCPClient,
  type ListToolsResult,
  type MCPClient,
} from '@ai-sdk/mcp';
import type { JSONSchema7, JSONValue } from '@ai-sdk/provider';
import { jsonSchema, parseJSON, type Tool } from '@ai-sdk/provider-utils';

const MAX_TOOL_NAME_LENGTH = 64;

/**
 * Serializable MCP discovery snapshot stored in the `mcp-discovery:*` effect.
 */
export type AiSdkMcpCatalog = {
  /**
   * Servers in configuration order, which also determines instruction order.
   */
  readonly servers: ReadonlyArray<{
    /**
     * Local configuration key for the MCP server.
     */
    readonly name: string;

    /**
     * Optional instructions reported during MCP initialization.
     */
    readonly instructions?: string;

    /**
     * Discovered tools paired with their model-facing names.
     */
    readonly tools: ReadonlyArray<{
      /**
       * Model-facing tool name exposed to `ToolLoopAgent`.
       */
      readonly name: string;

      /**
       * Original tool name on the MCP server.
       */
      readonly originalName: string;

      /**
       * Original MCP tool definition retained for schema reconstruction.
       */
      readonly definition: ListToolsResult['tools'][number];
    }>;
  }>;
};

/**
 * Resolved MCP tool entry ready to be exposed to `ToolLoopAgent` and executed
 * through `context.executeMcpTool()`.
 */
export type ResolvedAiSdkMcpTool = {
  /**
   * Model-facing tool name.
   */
  readonly name: string;

  /**
   * Local MCP server key that owns this tool.
   */
  readonly serverName: string;

  /**
   * Original tool name on the MCP server.
   */
  readonly originalName: string;

  /**
   * Whether this tool's server requested deferred loading behind tool search.
   */
  readonly deferLoading?: boolean;

  /**
   * AI SDK `Tool` declaration without `execute` for `ToolLoopAgent`.
   */
  readonly declaration: Tool;
};

/**
 * Turn-local MCP runtime separating discovery from lazy tool execution.
 */
export type AiSdkMcpRuntime = {
  /**
   * Connects to each configured MCP server and discovers its tools and
   * instructions.
   */
  discover(options: { abortSignal: AbortSignal }): Promise<AiSdkMcpCatalog>;

  /**
   * Executes one MCP tool call, connecting lazily to the owning server if
   * needed.
   */
  callTool(options: {
    /**
     * Local MCP server key.
     */
    serverName: string;

    /**
     * Original MCP tool name.
     */
    originalName: string;

    /**
     * Parsed tool call input.
     */
    input: JSONValue;

    /**
     * Abort signal for the call.
     */
    abortSignal: AbortSignal;
  }): Promise<HarnessV2ToolExecutionValue>;

  /**
   * Closes all open MCP client connections. Idempotent.
   */
  close(): Promise<void>;
};

/**
 * Replaces characters not allowed in model-facing tool names with underscores.
 */
function sanitizeSegment(value: string): string {
  return value.replace(/[^A-Za-z0-9_-]/g, '_');
}

/**
 * Computes a stable, model-safe MCP tool name (`mcp__<server>__<tool>`),
 * truncating with a short sha256 suffix when it exceeds 64 characters.
 */
export function formatAiSdkMcpToolName(options: {
  /**
   * Local MCP server key.
   */
  serverName: string;

  /**
   * Original MCP tool name.
   */
  toolName: string;
}): string {
  const full = `mcp__${sanitizeSegment(options.serverName)}__${sanitizeSegment(options.toolName)}`;
  if (full.length <= MAX_TOOL_NAME_LENGTH) {
    return full;
  }
  const hash = createHash('sha256')
    .update(`${options.serverName}:${options.toolName}`)
    .digest('hex')
    .slice(0, 8);
  return `${full.slice(0, MAX_TOOL_NAME_LENGTH - 9)}_${hash}`;
}

/**
 * Extracts combined MCP server instructions from a discovered catalog.
 */
export function formatAiSdkMcpInstructions(options: {
  /**
   * Discovered MCP catalog.
   */
  catalog: AiSdkMcpCatalog;
}): string | undefined {
  const sections = options.catalog.servers
    .filter(
      server =>
        typeof server.instructions === 'string' &&
        server.instructions.trim().length > 0,
    )
    .map(
      server => `## MCP Server: ${server.name}\n${server.instructions!.trim()}`,
    );
  return sections.length > 0 ? sections.join('\n\n') : undefined;
}

/**
 * Resolves model-facing MCP tool declarations from a cached catalog without
 * opening network connections.
 *
 * Host tools override matching MCP tool names; collisions with built-in tools
 * or between MCP servers throw an error.
 */
export function resolveAiSdkMcpTools(options: {
  /**
   * Discovered MCP catalog.
   */
  catalog: AiSdkMcpCatalog;

  /**
   * Host tool names declared on `HarnessV2TurnSettings.tools`.
   */
  hostToolNames: ReadonlySet<string>;

  /**
   * Built-in tool names declared on the harness (including `loadSkill`).
   */
  builtinToolNames: ReadonlySet<string>;

  /**
   * Configured MCP servers for the turn, used to read per-server `deferLoading`.
   */
  mcpServers?: HarnessV2TurnSettings['mcpServers'];
}): ReadonlyMap<string, ResolvedAiSdkMcpTool> {
  const { catalog, hostToolNames, builtinToolNames, mcpServers } = options;
  const resolved = new Map<string, ResolvedAiSdkMcpTool>();

  for (const server of catalog.servers) {
    const deferLoading = mcpServers?.[server.name]?.deferLoading === true;
    for (const entry of server.tools) {
      if (hostToolNames.has(entry.name)) {
        continue;
      }
      if (builtinToolNames.has(entry.name)) {
        throw new Error(
          `MCP tool "${entry.name}" from server "${server.name}" collides with a built-in tool.`,
        );
      }
      if (resolved.has(entry.name)) {
        throw new Error(
          `MCP tool "${entry.name}" from server "${server.name}" collides with another MCP tool.`,
        );
      }

      const inputSchema: JSONSchema7 =
        entry.definition.inputSchema != null &&
        typeof entry.definition.inputSchema === 'object'
          ? (entry.definition.inputSchema as JSONSchema7)
          : { type: 'object', properties: {} };

      resolved.set(entry.name, {
        name: entry.name,
        serverName: server.name,
        originalName: entry.originalName,
        ...(deferLoading && { deferLoading: true }),
        declaration: {
          type: 'function',
          description: entry.definition.description,
          inputSchema: jsonSchema(inputSchema),
        },
      });
    }
  }

  return resolved;
}

/**
 * Creates a turn-local `@ai-sdk/mcp` runtime backed by Streamable HTTP
 * `MCPClient` connections.
 */
export function createAiSdkMcpRuntime(options: {
  /**
   * Configured MCP servers for the turn.
   */
  mcpServers: NonNullable<HarnessV2TurnSettings['mcpServers']>;

  /**
   * Abort signal for closing connections when the drive or turn aborts.
   */
  abortSignal: AbortSignal;
}): AiSdkMcpRuntime {
  const connections = new Map<string, Promise<MCPClient>>();
  let closed = false;

  const close = async (): Promise<void> => {
    if (closed) {
      return;
    }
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
      throw new Error('AI SDK MCP runtime is closed.');
    }
    const existing = connections.get(serverName);
    if (existing != null) {
      return existing;
    }
    const config = options.mcpServers[serverName];
    if (
      config == null ||
      (config.type !== undefined && config.type !== 'http')
    ) {
      throw new Error(
        `MCP server "${serverName}" must use Streamable HTTP transport.`,
      );
    }

    const connection = createMCPClient({
      transport: {
        type: 'http',
        url: config.url,
        headers: config.headers == null ? undefined : { ...config.headers },
      },
      initializationOptions: { signal: options.abortSignal },
    });
    connections.set(serverName, connection);
    return connection;
  };

  return {
    async discover({ abortSignal }) {
      const servers: Array<AiSdkMcpCatalog['servers'][number]> = [];
      for (const serverName of Object.keys(options.mcpServers)) {
        const client = await connect(serverName);
        const definitions = await listMcpToolsBoundedV2({
          serverName,
          abortSignal,
          listPage: ({ cursor, abortSignal: signal }) =>
            client.listTools({
              params: cursor !== undefined ? { cursor } : undefined,
              options: { signal },
            }),
        });
        const tools: Array<
          AiSdkMcpCatalog['servers'][number]['tools'][number]
        > = definitions.map(definition => ({
          name: formatAiSdkMcpToolName({
            serverName,
            toolName: definition.name,
          }),
          originalName: definition.name,
          definition,
        }));

        const serverEntry: {
          name: string;
          instructions?: string;
          tools: Array<AiSdkMcpCatalog['servers'][number]['tools'][number]>;
        } = {
          name: serverName,
          tools,
        };
        if (client.instructions !== undefined) {
          serverEntry.instructions = client.instructions;
        }
        servers.push(serverEntry);
      }

      return { servers };
    },

    async callTool({ serverName, originalName, input, abortSignal }) {
      const client = await connect(serverName);
      const args =
        input != null && typeof input === 'object' && !Array.isArray(input)
          ? (input as Record<string, unknown>)
          : {};
      const result = await client.callTool({
        name: originalName,
        arguments: args,
        options: { signal: abortSignal },
      });

      const raw = (await parseJSON({
        text: JSON.stringify(result),
      })) as JSONValue;
      const isError =
        'isError' in result && result.isError === true ? true : undefined;

      if ('content' in result && Array.isArray(result.content)) {
        const textParts = result.content
          .filter(
            (part): part is { type: 'text'; text: string } =>
              part != null &&
              typeof part === 'object' &&
              part.type === 'text' &&
              typeof part.text === 'string',
          )
          .map(part => part.text);
        const text = textParts.join('\n');
        const executionValue: {
          raw: JSONValue;
          modelOutput: HarnessV2ToolExecutionValue['modelOutput'];
          isError?: boolean;
        } = {
          raw,
          modelOutput: isError
            ? { type: 'error-text', value: text || JSON.stringify(raw) }
            : { type: 'text', value: text || JSON.stringify(raw) },
        };
        if (isError) {
          executionValue.isError = true;
        }
        return executionValue;
      }

      const executionValue: {
        raw: JSONValue;
        modelOutput: HarnessV2ToolExecutionValue['modelOutput'];
        isError?: boolean;
      } = {
        raw,
        modelOutput: isError
          ? { type: 'error-json', value: raw }
          : { type: 'json', value: raw },
      };
      if (isError) {
        executionValue.isError = true;
      }
      return executionValue;
    },

    close,
  };
}
