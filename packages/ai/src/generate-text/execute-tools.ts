import type { ToolSet } from '@ai-sdk/provider-utils';
import { getOwn } from '../util/get-own';
import { mergeAbortSignals } from '../util/merge-abort-signals';
import type { AsyncToolExecution } from './async-tool-execution';
import { executeToolCall } from './execute-tool-call';
import type { TypedToolCall } from './tool-call';
import { mapWithConcurrency } from './tool-call-concurrency';

type ExecutionResult<TOOLS extends ToolSet> = NonNullable<
  Awaited<ReturnType<typeof executeToolCall<TOOLS>>>
>;

// A late result can arrive alongside a new call. Counting results would
// mistake it for an answer to that call and skip a pending approval.
export function hasUnansweredToolCalls({
  calls,
  outputs,
  running,
  denied,
}: {
  calls: { toolCallId: string }[];
  outputs: { toolCallId: string }[];
  running: { toolCallId: string }[];
  denied: { toolCall: { toolCallId: string } }[];
}) {
  if (calls.length === 0) return false;
  const answered = new Set(
    [...outputs, ...running].map(result => result.toolCallId),
  );
  for (const response of denied) answered.add(response.toolCall.toolCallId);
  return calls.some(call => !answered.has(call.toolCallId));
}

// Track provider-executed tool calls that support deferred results
// (e.g. code_execution in programmatic tool calling) and resolve them once
// their result arrives.
export function updatePendingDeferredToolCalls<TOOLS extends ToolSet>(
  pendingDeferredToolCalls: Map<string, { toolName: string }>,
  toolCalls: TypedToolCall<TOOLS>[],
  tools: ToolSet | undefined,
  parts: ReadonlyArray<{ type: string; toolCallId?: string }>,
) {
  const isResultPart = (part: {
    type: string;
    toolCallId?: string;
  }): part is { type: 'tool-result' | 'tool-error'; toolCallId: string } =>
    (part.type === 'tool-result' || part.type === 'tool-error') &&
    part.toolCallId != null;

  for (const toolCall of toolCalls) {
    if (!toolCall.providerExecuted) continue;
    const tool = getOwn(tools, toolCall.toolName);
    if (
      tool?.type === 'provider' &&
      tool.supportsDeferredResults &&
      !parts.some(
        part => isResultPart(part) && part.toolCallId === toolCall.toolCallId,
      )
    ) {
      pendingDeferredToolCalls.set(toolCall.toolCallId, {
        toolName: toolCall.toolName,
      });
    }
  }

  for (const part of parts) {
    if (isResultPart(part)) {
      pendingDeferredToolCalls.delete(part.toolCallId);
    }
  }
}

/** Execute approved calls and collect results that are ready for this step. */
export async function executeTools<TOOLS extends ToolSet>({
  toolCalls,
  allToolCalls = toolCalls,
  tools,
  asyncTools,
  rawFinishReason,
  lastStep,
  toolCallConcurrency,
  onResult,
  onError,
  ...options
}: Omit<Parameters<typeof executeToolCall<TOOLS>>[0], 'toolCall' | 'tools'> & {
  toolCalls: TypedToolCall<TOOLS>[];
  allToolCalls?: TypedToolCall<TOOLS>[];
  tools: TOOLS;
  asyncTools?: AsyncToolExecution<TOOLS>;
  rawFinishReason?: string;
  lastStep?: boolean;
  toolCallConcurrency?: number;
  onError?: (error: unknown) => void;
  onResult?: (result: ExecutionResult<TOOLS>) => void;
}) {
  const step = await asyncTools?.prepareStep({
    tools,
    toolCalls,
    allToolCalls,
    rawFinishReason,
    lastStep,
    abortSignal: options.abortSignal,
  });
  const running = step?.running ?? [];
  const late = step?.late ?? [];
  const results = await mapWithConcurrency({
    items: toolCalls,
    concurrency: toolCallConcurrency,
    abortSignal: options.abortSignal,
    execute: async toolCall => {
      const background =
        asyncTools &&
        running.some(part => part.toolCallId === toolCall.toolCallId);
      const execute = () => {
        const execution = executeToolCall<TOOLS>({
          ...options,
          toolCall,
          tools: step?.tools ?? tools,
          ...(background && {
            abortSignal: mergeAbortSignals(
              options.abortSignal,
              asyncTools.signal,
            ),
            // A background call outlives this step's stream controller.
            onPreliminaryToolResult: undefined,
          }),
        });

        // A foreground stream error belongs to this call. Handle it before
        // the scheduler treats an escaping rejection as fatal to the queue.
        return !background && onError
          ? execution.catch((error): undefined => {
              onError(error);
            })
          : execution;
      };

      // A synthetic wait answer doesn't execute user work and must not queue
      // behind the very calls it is waiting for.
      const execution =
        asyncTools &&
        toolCallConcurrency != null &&
        toolCall.toolName !== step?.waitName
          ? asyncTools.runWithSlot(
              toolCallConcurrency,
              execute,
              options.abortSignal,
            )
          : execute();
      if (background) {
        void asyncTools.start(execution);
        return;
      }
      const result = await execution;
      if (result) onResult?.(result);
      return result;
    },
  });
  for (const result of late) onResult?.(result);
  return {
    running,
    results: [...results.filter(result => result != null), ...late],
  };
}
