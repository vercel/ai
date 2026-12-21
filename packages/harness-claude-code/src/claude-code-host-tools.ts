import type {
  HarnessV2ToolExecutionOutput,
  HarnessV2ToolExecutionValue,
  HarnessV2ToolResultOutput,
  HarnessV2ToolSpec,
} from '@ai-sdk/harness';
import { convertUint8ArrayToBase64 } from '@ai-sdk/provider-utils';
import type { McpSdkServerConfigWithInstance } from '@anthropic-ai/claude-agent-sdk';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  type CallToolResult,
} from '@modelcontextprotocol/sdk/types.js';
import { VERSION } from './version';

/**
 * Claude Code-specific options accepted on `Tool.providerOptions.claudeCode`.
 */
export type ClaudeCodeToolProviderOptions = {
  /**
   * When `true`, a successful call to this host tool ends Claude Code's turn
   * immediately without another model step. Errors, denials, and interrupted
   * calls still return to Claude Code so it can recover.
   */
  readonly endTurn?: boolean;
};

/**
 * Reads Claude Code tool flags from a tool spec's `providerOptions.claudeCode`.
 */
export function getClaudeCodeToolOptions(options: {
  tool?: HarnessV2ToolSpec;
}): ClaudeCodeToolProviderOptions {
  const claudeCodeOptions = options.tool?.providerOptions?.claudeCode;
  return {
    endTurn: claudeCodeOptions?.endTurn === true,
  };
}

/**
 * Returns the names of host tools configured to end Claude Code's turn on
 * success.
 */
export function getEndTurnHostToolNames(options: {
  tools: ReadonlyArray<HarnessV2ToolSpec>;
}): ReadonlySet<string> {
  const names = new Set<string>();
  for (const tool of options.tools) {
    if (getClaudeCodeToolOptions({ tool }).endTurn === true) {
      names.add(tool.name);
    }
  }
  return names;
}

/**
 * Name of the in-process MCP server that exposes the app's own tools to
 * Claude Code. Claude Code names its tools `mcp__harness__<tool>`.
 */
export const HOST_TOOL_SERVER_NAME = 'harness';

const HOST_TOOL_PREFIX = `mcp__${HOST_TOOL_SERVER_NAME}__`;

/**
 * Returns Claude Code's name for one of the app's own tools.
 */
export function toClaudeCodeHostToolName(toolName: string): string {
  return `${HOST_TOOL_PREFIX}${toolName}`;
}

/**
 * Returns the app's name for a tool name of Claude Code if it refers to one of
 * the app's own tools.
 */
export function fromClaudeCodeHostToolName(
  claudeToolName: string,
): string | undefined {
  return claudeToolName.startsWith(HOST_TOOL_PREFIX)
    ? claudeToolName.slice(HOST_TOOL_PREFIX.length)
    : undefined;
}

/**
 * Results of the app's own tools that ran before Claude Code called them:
 * the drive runs each call from Claude Code's `PreToolUse` point, so that a
 * call awaiting approval can be deferred, and the MCP server only returns the
 * recorded result.
 */
export class HostToolResults {
  private readonly byToolUseId = new Map<string, CallToolResult>();

  private readonly byToolName = new Map<string, string[]>();

  /**
   * Stores the result of a call.
   */
  set(options: {
    toolUseId: string;
    toolName: string;
    result: CallToolResult;
  }): void {
    this.byToolUseId.set(options.toolUseId, options.result);
    const pending = this.byToolName.get(options.toolName) ?? [];
    pending.push(options.toolUseId);
    this.byToolName.set(options.toolName, pending);
  }

  /**
   * Takes the result of a call, by its tool use ID when Claude Code reports it,
   * otherwise the oldest stored result of the tool.
   */
  take(options: {
    toolUseId?: string;
    toolName: string;
  }): CallToolResult | undefined {
    const pending = this.byToolName.get(options.toolName) ?? [];
    const toolUseId = options.toolUseId ?? pending[0];
    if (toolUseId == null) return undefined;
    const result = this.byToolUseId.get(toolUseId);
    this.byToolUseId.delete(toolUseId);
    this.byToolName.set(
      options.toolName,
      pending.filter(id => id !== toolUseId),
    );
    return result;
  }
}

/**
 * Creates an in-process MCP server that exposes tools to Claude Code with
 * their JSON Schemas as they are, and returns the results the drive recorded
 * when it ran the calls. Tools are always loaded unless `deferLoading` is
 * `true`, in which case Claude Code defers them behind its native `ToolSearch`
 * tool.
 */
export function createToolServer(options: {
  /**
   * Name of the server, which Claude Code puts into the tool names.
   */
  name: string;

  /**
   * Tools of the server.
   */
  tools: ReadonlyArray<HarnessV2ToolSpec>;

  /**
   * Results recorded for the calls.
   */
  results: HostToolResults;
}): McpSdkServerConfigWithInstance {
  const { name, tools, results } = options;
  const server = new McpServer(
    { name, version: VERSION },
    { capabilities: { tools: {} } },
  );

  server.server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: tools.map(tool => {
      const declaration: {
        name: string;
        description?: string;
        inputSchema: { type: 'object' };
        _meta?: { 'anthropic/alwaysLoad': boolean };
      } = {
        name: tool.name,
        description: tool.description,
        inputSchema: (tool.inputSchema ?? {
          type: 'object',
        }) as { type: 'object' },
      };
      if (tool.deferLoading !== true) {
        declaration._meta = { 'anthropic/alwaysLoad': true };
      }
      return declaration;
    }),
  }));

  server.server.setRequestHandler(CallToolRequestSchema, async request => {
    const toolUseId = request.params._meta?.['claudecode/toolUseId'];
    const result = results.take({
      toolUseId: typeof toolUseId === 'string' ? toolUseId : undefined,
      toolName: request.params.name,
    });
    return (
      result ?? {
        content: [
          {
            type: 'text',
            text: `The tool '${request.params.name}' did not run.`,
          },
        ],
        isError: true,
      }
    );
  });

  return { type: 'sdk', name, instance: server };
}

/**
 * Converts the host's outcome of a tool call into the MCP result Claude Code
 * receives. Suspended calls never reach Claude Code: the drive defers them.
 */
export function toCallToolResult(options: {
  output: Exclude<HarnessV2ToolExecutionOutput, { type: 'suspended' }>;
  endTurn?: boolean;
}): CallToolResult {
  const { output, endTurn } = options;
  switch (output.type) {
    case 'denied':
      return {
        content: [{ type: 'text', text: output.reason }],
        isError: true,
      };
    case 'result': {
      const value = output.value;
      const isError = value.isError === true;
      return {
        content: toValueContent(value),
        isError,
        ...(endTurn === true &&
          !isError && {
            _meta: { 'claude/endTurn': true },
          }),
      };
    }
    case 'error':
      return {
        content: [{ type: 'text', text: output.error.message }],
        isError: true,
      };
    case 'interrupted':
      return {
        content:
          output.partial == null
            ? [{ type: 'text', text: 'The tool call was interrupted.' }]
            : [
                {
                  type: 'text',
                  text: 'The tool call was interrupted. Last partial output:',
                },
                ...toValueContent(output.partial),
              ],
        isError: true,
      };
  }
}

/**
 * Converts a host tool execution value into MCP content.
 */
function toValueContent(
  value: HarnessV2ToolExecutionValue,
): CallToolResult['content'] {
  return value.modelOutput == null
    ? [{ type: 'text', text: toText(value.raw) }]
    : toMcpContent(value.modelOutput);
}

/**
 * Converts a model-facing tool output into MCP content.
 */
function toMcpContent(
  output: HarnessV2ToolResultOutput,
): CallToolResult['content'] {
  switch (output.type) {
    case 'text':
    case 'error-text':
      return [{ type: 'text', text: output.value }];
    case 'json':
    case 'error-json':
      return [{ type: 'text', text: JSON.stringify(output.value) }];
    case 'execution-denied':
      return [
        { type: 'text', text: output.reason ?? 'The tool call was denied.' },
      ];
    case 'content':
      return output.value.flatMap((part): CallToolResult['content'] => {
        if (part.type === 'text')
          return [{ type: 'text' as const, text: part.text }];
        if (
          part.type === 'file' &&
          part.mediaType.startsWith('image/') &&
          part.data.type === 'data' &&
          (typeof part.data.data === 'string' ||
            part.data.data instanceof Uint8Array)
        ) {
          const base64 =
            typeof part.data.data === 'string'
              ? part.data.data
              : convertUint8ArrayToBase64(part.data.data);
          return [
            {
              type: 'image' as const,
              data: base64,
              mimeType: part.mediaType,
            },
          ];
        }
        return [{ type: 'text' as const, text: JSON.stringify(part) }];
      });
  }
}

/**
 * Converts a raw tool output into text.
 */
function toText(value: unknown): string {
  return typeof value === 'string' ? value : JSON.stringify(value);
}
