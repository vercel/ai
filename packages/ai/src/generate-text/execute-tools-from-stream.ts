import type {
  Arrayable,
  Context,
  IdGenerator,
  InferToolSetContext,
  ModelMessage,
  Experimental_SandboxSession as SandboxSession,
  ToolSet,
  ToolResultPart,
} from '@ai-sdk/provider-utils';
import type { TimeoutConfiguration } from '../prompt/request-options';
import type { Telemetry, TelemetryDispatcher } from '../telemetry/telemetry';
import { getOwn } from '../util/get-own';
import {
  type AsyncToolExecution,
  getAsyncToolExecutionProtocol,
} from './async-tool-execution';
import { executeTools } from './execute-tools';
import { isToolExecutionAllowedFinishReason } from './is-tool-execution-allowed-finish-reason';
import { evaluateToolApproval } from './resolve-tool-approval';
import type { LanguageModelStreamPart } from './stream-language-model-call';
import {
  isStreamRetryAttemptBoundaryPart,
  type StreamRetryAttemptBoundaryPart,
} from './stream-retry-attempt-boundary';
import type { ToolApprovalConfiguration } from './tool-approval-configuration';
import type { TypedToolCall } from './tool-call';
import type {
  OnToolExecutionEndCallback,
  OnToolExecutionStartCallback,
} from './tool-execution-events';
import type { StaticToolOutputDenied } from './tool-output-denied';

export type ToolExecutionEndStreamPart = {
  type: 'tool-execution-end';
  toolCallId: string;
  toolExecutionMs: number;
};

export type ExecuteToolsStreamPart<TOOLS extends ToolSet = ToolSet> =
  | LanguageModelStreamPart<TOOLS>
  | StaticToolOutputDenied<TOOLS>
  | ToolExecutionEndStreamPart
  | StreamRetryAttemptBoundaryPart;

type ExecuteToolsInputStreamPart<TOOLS extends ToolSet> =
  | LanguageModelStreamPart<TOOLS>
  | StreamRetryAttemptBoundaryPart;

export function executeToolsFromStream<
  TOOLS extends ToolSet,
  RUNTIME_CONTEXT extends Context | unknown | never,
>({
  stream,
  tools,
  asyncTools,
  lastStep,
  onRunningToolResults,
  callId,
  messages,
  abortSignal,
  timeout,
  experimental_sandbox: sandbox,
  toolsContext,
  toolApproval,
  runtimeContext,
  toolApprovalSecret,
  generateId,
  onToolExecutionStart,
  onToolExecutionEnd,
  executeToolInTelemetryContext,
  runInTracingChannelSpan,
  toolCallConcurrency,
}: {
  stream: ReadableStream<ExecuteToolsInputStreamPart<TOOLS>>;
  tools: TOOLS | undefined;
  asyncTools?: AsyncToolExecution<TOOLS>;
  lastStep?: boolean;
  onRunningToolResults?: (results: ToolResultPart[]) => void;
  callId: string;
  messages: ModelMessage[];
  abortSignal: AbortSignal | undefined;
  timeout?: TimeoutConfiguration<TOOLS>;
  experimental_sandbox?: SandboxSession;
  toolsContext: InferToolSetContext<TOOLS>;
  toolApproval?: ToolApprovalConfiguration<TOOLS, RUNTIME_CONTEXT>;
  runtimeContext: RUNTIME_CONTEXT;
  toolApprovalSecret?: string | Uint8Array;
  generateId: IdGenerator;
  onToolExecutionStart?: Arrayable<OnToolExecutionStartCallback<TOOLS>>;
  onToolExecutionEnd?: Arrayable<OnToolExecutionEndCallback<TOOLS>>;
  executeToolInTelemetryContext?: Telemetry['executeTool'];
  runInTracingChannelSpan?: NonNullable<
    TelemetryDispatcher['runInTracingChannelSpan']
  >;
  toolCallConcurrency?: number;
}): ReadableStream<ExecuteToolsStreamPart<TOOLS>> {
  const allToolCalls: TypedToolCall<TOOLS>[] = [];
  const toolCallsToExecute: Array<TypedToolCall<TOOLS>> = [];
  let currentTools = tools;
  let currentMessages = messages;

  // forward stream
  return stream.pipeThrough(
    new TransformStream<
      ExecuteToolsInputStreamPart<TOOLS>,
      ExecuteToolsStreamPart<TOOLS>
    >({
      async transform(
        chunk: ExecuteToolsInputStreamPart<TOOLS>,
        controller: TransformStreamDefaultController<
          ExecuteToolsStreamPart<TOOLS>
        >,
      ) {
        // immediately forward all chunks
        controller.enqueue(chunk);

        if (isStreamRetryAttemptBoundaryPart(chunk)) {
          allToolCalls.length = 0;
          toolCallsToExecute.length = 0;
          if (chunk.hasExecutionTools) {
            currentTools = chunk.executionTools as TOOLS | undefined;
          }
          if (chunk.messages !== undefined) {
            currentMessages = chunk.messages;
          }
          return;
        }

        const chunkType = chunk.type;

        switch (chunkType) {
          case 'tool-call': {
            allToolCalls.push(chunk);
            if (chunk.invalid) {
              return;
            }

            const tool = getOwn(currentTools, chunk.toolName);

            if (tool == null) {
              // ignore tool calls for tools that are not available,
              // e.g. provider-executed dynamic tools
              return;
            }

            const canExecute =
              !chunk.providerExecuted &&
              (tool.execute != null ||
                getAsyncToolExecutionProtocol(tool) != null);
            const approval = await evaluateToolApproval(
              {
                tools: currentTools,
                toolCall: chunk,
                toolApproval,
                messages: currentMessages,
                toolsContext,
                runtimeContext,
              },
              generateId,
              toolApprovalSecret,
            );

            if (approval.type !== 'not-applicable') {
              controller.enqueue(approval.request);

              if (approval.type === 'user-approval') {
                return; // don't execute tool
              }

              controller.enqueue(approval.response);

              if (approval.type === 'denied') {
                controller.enqueue({
                  type: 'tool-output-denied',
                  toolCallId: chunk.toolCallId,
                  toolName: chunk.toolName,
                } as StaticToolOutputDenied<TOOLS>);

                return; // don't execute tool
              }
            }

            // approved and not-applicable tool calls continue to execution
            // (when not provider-executed):
            if (canExecute) {
              toolCallsToExecute.push(chunk);
            }

            return;
          }

          case 'model-call-end': {
            if (!isToolExecutionAllowedFinishReason(chunk.finishReason)) {
              return;
            }

            if (currentTools == null) return;
            const { running } = await executeTools<TOOLS>({
              tools: currentTools,
              asyncTools,
              lastStep,
              // Consume both queues so another finish event cannot replay these calls.
              toolCalls: toolCallsToExecute.splice(0),
              allToolCalls: allToolCalls.splice(0),
              rawFinishReason: chunk.rawFinishReason,
              toolCallConcurrency,
              callId,
              messages: currentMessages,
              abortSignal,
              timeout,
              experimental_sandbox: sandbox,
              toolsContext,
              onToolExecutionStart,
              onToolExecutionEnd,
              executeToolInTelemetryContext,
              runInTracingChannelSpan,
              onPreliminaryToolResult: result => controller.enqueue(result),
              onResult: result => {
                controller.enqueue({
                  type: 'tool-execution-end',
                  toolCallId: result.output.toolCallId,
                  toolExecutionMs: result.toolExecutionMs,
                });
                controller.enqueue(result.output);
              },
              onError: error => controller.enqueue({ type: 'error', error }),
            });
            onRunningToolResults?.(running);
          }
        }
      },
    }),
  );
}
