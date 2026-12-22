import type { HarnessV2Metadata, HarnessV2StreamPart } from '@ai-sdk/harness';
import { isRecord } from '@ai-sdk/provider-utils';
import type { FxModelStreamPart } from './fx-model-response';

/**
 * Translates one language model stream part of an AI Gateway model
 * response into harness stream parts.
 *
 * Text, reasoning, tool input, and tool call parts keep their IDs, with
 * provider metadata as harness metadata. Tool input and tool call parts are
 * marked `harnessExecuted` for built-in tools, which the harness runs rather
 * than the host. `error` parts carry the error's message. Parts without a
 * harness counterpart (e.g. `stream-start`, `response-metadata`, `finish`,
 * `custom`, `source` or provider tool results) return nothing: steps and
 * turns end through `finishStep()` and `finishTurn()`.
 */
export function translateFxStreamPart(options: {
  /**
   * Stream part to translate.
   */
  part: FxModelStreamPart;

  /**
   * Whether a tool name refers to one of the harness's built-in tools.
   */
  isBuiltinTool: (toolName: string) => boolean;
}): HarnessV2StreamPart[] {
  const { part, isBuiltinTool } = options;
  const id = typeof part.id === 'string' ? part.id : undefined;
  const harnessMetadata = isRecord(part.providerMetadata)
    ? (part.providerMetadata as HarnessV2Metadata)
    : undefined;
  const withHarnessMetadata = <T extends object>(value: T) =>
    harnessMetadata == null ? value : { ...value, harnessMetadata };

  switch (part.type) {
    case 'text-start':
    case 'text-end':
    case 'reasoning-start':
    case 'reasoning-end':
      if (id == null) return [];
      return [withHarnessMetadata({ type: part.type, id })];
    case 'text-delta':
    case 'reasoning-delta':
      if (id == null || typeof part.delta !== 'string') return [];
      return [withHarnessMetadata({ type: part.type, id, delta: part.delta })];
    case 'tool-input-start': {
      if (id == null || typeof part.toolName !== 'string') return [];
      const start: HarnessV2StreamPart & { type: 'tool-input-start' } =
        withHarnessMetadata({
          type: 'tool-input-start' as const,
          id,
          toolName: part.toolName,
        });
      if (isBuiltinTool(part.toolName)) start.harnessExecuted = true;
      return [start];
    }
    case 'tool-input-delta':
      if (id == null || typeof part.delta !== 'string') return [];
      return [
        withHarnessMetadata({
          type: 'tool-input-delta' as const,
          id,
          delta: part.delta,
        }),
      ];
    case 'tool-input-end':
      if (id == null) return [];
      return [withHarnessMetadata({ type: 'tool-input-end' as const, id })];
    case 'tool-call': {
      if (
        typeof part.toolCallId !== 'string' ||
        typeof part.toolName !== 'string'
      ) {
        return [];
      }
      const call: HarnessV2StreamPart & { type: 'tool-call' } =
        withHarnessMetadata({
          type: 'tool-call' as const,
          toolCallId: part.toolCallId,
          toolName: part.toolName,
          input:
            typeof part.input === 'string'
              ? part.input
              : JSON.stringify(part.input ?? {}),
        });
      if (isBuiltinTool(part.toolName)) call.harnessExecuted = true;
      return [call];
    }
    default:
      return [];
  }
}
