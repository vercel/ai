import type {
  HarnessV2ToolExecutionOutput,
  HarnessV2ToolResultOutput,
  HarnessV2ToolSpec,
} from '@ai-sdk/harness';
import { convertUint8ArrayToBase64 } from '@ai-sdk/provider-utils';
import { createHash } from 'node:crypto';

/**
 * Dynamic tool that Codex offers the model for one of the app's own tools.
 */
export type CodexDynamicTool = {
  /**
   * Name of the tool for Codex.
   */
  name: string;

  /**
   * Name of the app's tool.
   */
  toolName: string;

  /**
   * Description of the tool.
   */
  description: string;

  /**
   * JSON Schema of the tool's input.
   */
  inputSchema: unknown;
};

/**
 * Content item of a dynamic tool result.
 */
type CodexToolContentItem =
  | {
      /**
       * Text content.
       */
      type: 'inputText';

      /**
       * Text of the content.
       */
      text: string;
    }
  | {
      /**
       * Image content.
       */
      type: 'inputImage';

      /**
       * Data URL of the image.
       */
      imageUrl: string;
    };

/**
 * Response to a dynamic tool call of Codex.
 */
export type CodexToolResponse = {
  /**
   * Content of the result for the model.
   */
  contentItems: CodexToolContentItem[];

  /**
   * Whether the call succeeded.
   */
  success: boolean;
};

/**
 * Returns the dynamic tools of the app's tools and the tools of MCP servers.
 * Codex accepts names of up to 128 letters, digits, underscores, and dashes,
 * except `mcp` and names that start with `mcp__`, which it keeps for its own
 * MCP tools: an `mcp__` prefix becomes `mcp_`, and other names get a stable
 * alias derived from the name.
 */
export function createCodexDynamicTools(
  tools: ReadonlyArray<HarnessV2ToolSpec>,
): CodexDynamicTool[] {
  const validNames = new Set(
    tools.map(tool => toCodexName(tool.name)).filter(isValidToolName),
  );
  const usedNames = new Set<string>();
  return tools.map((tool, index) => {
    let name = toCodexName(tool.name);
    if (!isValidToolName(name) || usedNames.has(name)) {
      const base = `ai_sdk_tool_${createHash('sha256').update(tool.name).digest('hex').slice(0, 16)}`;
      name = base;
      let suffix = index;
      while (usedNames.has(name) || validNames.has(name)) {
        name = `${base}_${suffix++}`;
      }
    }
    usedNames.add(name);
    return {
      name,
      toolName: tool.name,
      description: tool.description ?? '',
      inputSchema: tool.inputSchema ?? { type: 'object' },
    };
  });
}

/**
 * Name that Codex gets for a tool name, before any alias.
 */
function toCodexName(name: string): string {
  return name.startsWith('mcp__') ? `mcp_${name.slice('mcp__'.length)}` : name;
}

/**
 * Whether Codex accepts a name for a dynamic tool.
 */
function isValidToolName(name: string): boolean {
  return (
    /^[a-zA-Z0-9_-]{1,128}$/.test(name) &&
    name !== 'mcp' &&
    !name.startsWith('mcp__')
  );
}

/**
 * Converts the outcome of a host tool call into Codex's dynamic tool
 * response.
 */
export function toCodexToolResponse(
  output: Exclude<HarnessV2ToolExecutionOutput, { type: 'suspended' }>,
): CodexToolResponse {
  switch (output.type) {
    case 'result': {
      const { value } = output;
      return {
        contentItems:
          value.modelOutput == null
            ? [{ type: 'inputText', text: toText(value.raw) }]
            : toContentItems(value.modelOutput),
        success: value.isError !== true && !isErrorOutput(value.modelOutput),
      };
    }
    case 'denied':
      return {
        contentItems: [{ type: 'inputText', text: output.reason }],
        success: false,
      };
    case 'error':
      return {
        contentItems: [{ type: 'inputText', text: output.error.message }],
        success: false,
      };
    case 'interrupted': {
      const partialText =
        output.partial == null
          ? undefined
          : toCodexToolText({ type: 'result', value: output.partial });
      return {
        contentItems: [
          {
            type: 'inputText',
            text:
              partialText == null
                ? 'The tool call was interrupted.'
                : `The tool call was interrupted.\nPartial output before the interruption:\n${partialText}`,
          },
        ],
        success: false,
      };
    }
  }
}

/**
 * Text of the outcome of a call, for a message to Codex.
 */
export function toCodexToolText(
  output: Exclude<HarnessV2ToolExecutionOutput, { type: 'suspended' }>,
): string {
  return toCodexToolResponse(output)
    .contentItems.map(item =>
      item.type === 'inputText' ? item.text : '[image]',
    )
    .join('\n');
}

/**
 * Error result of a call of a tool that the client must execute, which is
 * not supported.
 */
export function getClientToolResponse(options: {
  toolName: string;
}): CodexToolResponse {
  return {
    contentItems: [
      {
        type: 'inputText',
        text: `The ${options.toolName} tool must be executed by the client, which is not supported.`,
      },
    ],
    success: false,
  };
}

/**
 * Converts a model-facing tool output into content items.
 */
function toContentItems(
  output: HarnessV2ToolResultOutput,
): CodexToolContentItem[] {
  switch (output.type) {
    case 'text':
    case 'error-text':
      return [{ type: 'inputText', text: output.value }];
    case 'json':
    case 'error-json':
      return [{ type: 'inputText', text: JSON.stringify(output.value) }];
    case 'execution-denied':
      return [
        {
          type: 'inputText',
          text: output.reason ?? 'The tool call was denied.',
        },
      ];
    case 'content':
      return output.value.map((part): CodexToolContentItem => {
        if (part.type === 'text') return { type: 'inputText', text: part.text };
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
          return {
            type: 'inputImage',
            imageUrl: `data:${part.mediaType};base64,${base64}`,
          };
        }
        return { type: 'inputText', text: JSON.stringify(part) };
      });
  }
}

/**
 * Whether a model-facing tool output reports an error.
 */
function isErrorOutput(output: HarnessV2ToolResultOutput | undefined): boolean {
  return (
    output?.type === 'error-text' ||
    output?.type === 'error-json' ||
    output?.type === 'execution-denied'
  );
}

/**
 * Converts a raw tool output into text.
 */
function toText(value: unknown): string {
  return typeof value === 'string' ? value : JSON.stringify(value);
}
