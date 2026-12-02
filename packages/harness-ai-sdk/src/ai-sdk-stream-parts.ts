import type {
  HarnessV2Metadata,
  HarnessV2StreamPart,
  HarnessV2ToolCall,
  HarnessV2ToolInputDelta,
  HarnessV2ToolInputEnd,
  HarnessV2ToolInputStart,
} from '@ai-sdk/harness';
import type { JSONObject } from '@ai-sdk/provider';
import type { TextStreamPart, ToolSet } from 'ai';

/**
 * Narrows provider metadata to the JSON object map expected on tool stream parts.
 */
function toProviderMetadata(
  value: unknown,
): Record<string, JSONObject> | undefined {
  if (value == null || typeof value !== 'object') {
    return undefined;
  }
  return value as Record<string, JSONObject>;
}

/**
 * Narrows provider metadata to the `HarnessV2Metadata` shape expected on text
 * and reasoning stream parts.
 */
function toHarnessMetadata(value: unknown): HarnessV2Metadata | undefined {
  if (value == null || typeof value !== 'object') {
    return undefined;
  }
  return value as HarnessV2Metadata;
}

/**
 * Translates one AI SDK `TextStreamPart` from `ToolLoopAgent.stream().fullStream`
 * into a `HarnessV2StreamPart`, or returns `undefined` for lifecycle/tool-result
 * parts handled directly by the harness engine.
 */
export function translateAiSdkStreamPart(options: {
  /**
   * Stream part emitted by `ToolLoopAgent.stream().fullStream`.
   */
  part: TextStreamPart<ToolSet>;

  /**
   * Returns whether the given tool name is executed as a built-in tool
   * (not overridden by a host tool).
   */
  isBuiltinTool: (toolName: string) => boolean;

  /**
   * Returns whether the given tool name is a dynamically discovered MCP tool.
   */
  isMcpTool: (toolName: string) => boolean;
}): HarnessV2StreamPart | undefined {
  const { part, isBuiltinTool, isMcpTool } = options;

  switch (part.type) {
    case 'text-start': {
      const translated: Extract<HarnessV2StreamPart, { type: 'text-start' }> = {
        type: 'text-start',
        id: part.id,
      };
      const harnessMetadata = toHarnessMetadata(part.providerMetadata);
      if (harnessMetadata !== undefined) {
        translated.harnessMetadata = harnessMetadata;
      }
      return translated;
    }
    case 'text-delta': {
      const translated: Extract<HarnessV2StreamPart, { type: 'text-delta' }> = {
        type: 'text-delta',
        id: part.id,
        delta: part.text,
      };
      const harnessMetadata = toHarnessMetadata(part.providerMetadata);
      if (harnessMetadata !== undefined) {
        translated.harnessMetadata = harnessMetadata;
      }
      return translated;
    }
    case 'text-end': {
      const translated: Extract<HarnessV2StreamPart, { type: 'text-end' }> = {
        type: 'text-end',
        id: part.id,
      };
      const harnessMetadata = toHarnessMetadata(part.providerMetadata);
      if (harnessMetadata !== undefined) {
        translated.harnessMetadata = harnessMetadata;
      }
      return translated;
    }
    case 'reasoning-start': {
      const translated: Extract<
        HarnessV2StreamPart,
        { type: 'reasoning-start' }
      > = {
        type: 'reasoning-start',
        id: part.id,
      };
      const harnessMetadata = toHarnessMetadata(part.providerMetadata);
      if (harnessMetadata !== undefined) {
        translated.harnessMetadata = harnessMetadata;
      }
      return translated;
    }
    case 'reasoning-delta': {
      const translated: Extract<
        HarnessV2StreamPart,
        { type: 'reasoning-delta' }
      > = {
        type: 'reasoning-delta',
        id: part.id,
        delta: part.text,
      };
      const harnessMetadata = toHarnessMetadata(part.providerMetadata);
      if (harnessMetadata !== undefined) {
        translated.harnessMetadata = harnessMetadata;
      }
      return translated;
    }
    case 'reasoning-end': {
      const translated: Extract<
        HarnessV2StreamPart,
        { type: 'reasoning-end' }
      > = {
        type: 'reasoning-end',
        id: part.id,
      };
      const harnessMetadata = toHarnessMetadata(part.providerMetadata);
      if (harnessMetadata !== undefined) {
        translated.harnessMetadata = harnessMetadata;
      }
      return translated;
    }
    case 'tool-input-start': {
      const translated: HarnessV2ToolInputStart = {
        type: 'tool-input-start',
        id: part.id,
        toolName: part.toolName,
      };
      if (isBuiltinTool(part.toolName)) {
        translated.harnessExecuted = true;
      }
      if (isMcpTool(part.toolName) || part.dynamic === true) {
        translated.dynamic = true;
      }
      if (part.title !== undefined) {
        translated.title = part.title;
      }
      const providerMetadata = toProviderMetadata(part.providerMetadata);
      if (providerMetadata !== undefined) {
        translated.providerMetadata = providerMetadata;
      }
      return translated;
    }
    case 'tool-input-delta': {
      const translated: HarnessV2ToolInputDelta = {
        type: 'tool-input-delta',
        id: part.id,
        delta: part.delta,
      };
      const providerMetadata = toProviderMetadata(part.providerMetadata);
      if (providerMetadata !== undefined) {
        translated.providerMetadata = providerMetadata;
      }
      return translated;
    }
    case 'tool-input-end': {
      const translated: HarnessV2ToolInputEnd = {
        type: 'tool-input-end',
        id: part.id,
      };
      const providerMetadata = toProviderMetadata(part.providerMetadata);
      if (providerMetadata !== undefined) {
        translated.providerMetadata = providerMetadata;
      }
      return translated;
    }
    case 'tool-call': {
      const translated: HarnessV2ToolCall = {
        type: 'tool-call',
        toolCallId: part.toolCallId,
        toolName: part.toolName,
        input: JSON.stringify(part.input ?? {}),
      };
      if (isBuiltinTool(part.toolName)) {
        translated.harnessExecuted = true;
      }
      if (isMcpTool(part.toolName) || part.dynamic === true) {
        translated.dynamic = true;
      }
      const providerMetadata = toProviderMetadata(part.providerMetadata);
      if (providerMetadata !== undefined) {
        translated.providerMetadata = providerMetadata;
      }
      return translated;
    }
    case 'error': {
      const message =
        part.error instanceof Error ? part.error.message : String(part.error);
      return {
        type: 'error',
        error: { message },
      };
    }
    default:
      return undefined;
  }
}
