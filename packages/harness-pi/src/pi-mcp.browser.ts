import type {
  HarnessV2ToolExecutionValue,
  HarnessV2TurnSettings,
} from '@ai-sdk/harness';
import type { AgentToolResult } from '@earendil-works/pi-agent-core';
import type { PiMcpCatalog, PiMcpRuntime } from './pi-mcp';
import { toJSONValue } from './to-json-value';

export type { PiMcpCatalog, PiMcpRuntime };

/**
 * Browser stub for Pi's MCP runtime. Succeeds with an empty catalog when no
 * MCP servers are configured, and throws a clear error if MCP servers are
 * requested in a browser environment.
 */
export function createPiMcpRuntime(options: {
  /**
   * Configured MCP servers for the turn.
   */
  mcpServers: NonNullable<HarnessV2TurnSettings['mcpServers']>;

  /**
   * Abort signal for the turn.
   */
  abortSignal: AbortSignal;
}): PiMcpRuntime {
  return {
    async discover() {
      if (Object.keys(options.mcpServers).length > 0) {
        throw new Error(
          'Pi MCP servers are not supported in browser environments.',
        );
      }
      return { servers: [] };
    },
    createTools() {
      return [];
    },
    async close() {},
  };
}

/**
 * Converts a Pi `AgentToolResult` into a serializable
 * `HarnessV2ToolExecutionValue`.
 */
export function toPiMcpToolValue(options: {
  /**
   * Tool result returned by the MCP call.
   */
  result: AgentToolResult<unknown>;
}): HarnessV2ToolExecutionValue {
  const { result } = options;
  return {
    raw: toJSONValue({ value: result.details }),
    modelOutput: {
      type: 'content',
      value: result.content.map(part =>
        part.type === 'text'
          ? { type: 'text', text: part.text }
          : { type: 'image-data', data: part.data, mediaType: part.mimeType },
      ),
    },
    isError: result.isError === true,
  };
}
