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
import { resolveToolApproval } from './resolve-tool-approval';
import type { LanguageModelStreamPart } from './stream-language-model-call';
import {
  isStreamRetryAttemptBoundaryPart,
  type StreamRetryAttemptBoundaryPart,
} from './stream-retry-attempt-boundary';
import { maybeSignApproval } from './tool-approval-signature';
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
          return;
        }

        const chunkType = chunk.type;

        switch (chunkType) {
          case 'tool-call': {
            allToolCalls.push(chunk);
            if (chunk.invalid) {
              return;
            }

            const tool = getOwn(tools, chunk.toolName);

            if (tool == null) {
              // ignore tool calls for tools that are not available,
              // e.g. provider-executed dynamic tools
              return;
            }

            const canExecute =
              !chunk.providerExecuted &&
              (tool.execute != null ||
                getAsyncToolExecutionProtocol(tool) != null);
            const toolApprovalStatus = await resolveToolApproval({
              tools,
              toolCall: chunk,
              toolApproval,
              messages,
              toolsContext,
              runtimeContext,
            });

            // Tools that don't require approval ('not-applicable') must not
            // consume an approval id, so that id generation stays stable for
            // callers that rely on deterministic id sequences. They execute
            // directly (when not provider-executed).
            if (toolApprovalStatus.type === 'not-applicable') {
              if (canExecute) {
                toolCallsToExecute.push(chunk);
              }

              return;
            }

            const approvalId = generateId();

            // A signature lets a later request execute this tool call by
            // replaying the approval from client-supplied history, so a denied
            // tool call must not get one.
            const signature =
              toolApprovalStatus.type === 'denied'
                ? undefined
                : await maybeSignApproval({
                    secret: toolApprovalSecret,
                    approvalId,
                    toolCallId: chunk.toolCallId,
                    toolName: chunk.toolName,
                    input: chunk.input,
                  });

            switch (toolApprovalStatus.type) {
              case 'user-approval': {
                controller.enqueue({
                  type: 'tool-approval-request',
                  approvalId,
                  toolCall: chunk,
                  ...(toolApprovalStatus.reason != null
                    ? { reason: toolApprovalStatus.reason }
                    : {}),
                  ...(signature != null ? { signature } : {}),
                });

                return; // don't execute tool
              }

              case 'denied': {
                controller.enqueue({
                  type: 'tool-approval-request',
                  approvalId,
                  toolCall: chunk,
                  isAutomatic: true,
                });
                controller.enqueue({
                  type: 'tool-approval-response',
                  approvalId,
                  approved: false,
                  toolCall: chunk,
                  reason: toolApprovalStatus.reason,
                  providerExecuted: chunk.providerExecuted,
                });
                controller.enqueue({
                  type: 'tool-output-denied',
                  toolCallId: chunk.toolCallId,
                  toolName: chunk.toolName,
                } as StaticToolOutputDenied<TOOLS>);

                return; // don't execute tool
              }

              case 'approved': {
                controller.enqueue({
                  type: 'tool-approval-request',
                  approvalId,
                  toolCall: chunk,
                  isAutomatic: true,
                  ...(signature != null ? { signature } : {}),
                });
                controller.enqueue({
                  type: 'tool-approval-response',
                  approvalId,
                  approved: true,
                  toolCall: chunk,
                  reason: toolApprovalStatus.reason,
                  providerExecuted: chunk.providerExecuted,
                });

                break; // continue with tool execution
              }
            }

            // approved tool calls continue to execution (when not
            // provider-executed):
            if (canExecute) {
              toolCallsToExecute.push(chunk);
            }

            return;
          }

          case 'model-call-end': {
            if (!isToolExecutionAllowedFinishReason(chunk.finishReason)) {
              return;
            }

            if (tools == null) return;
            const { running } = await executeTools<TOOLS>({
              tools,
              asyncTools,
              lastStep,
              // Consume both queues so another finish event cannot replay these calls.
              toolCalls: toolCallsToExecute.splice(0),
              allToolCalls: allToolCalls.splice(0),
              rawFinishReason: chunk.rawFinishReason,
              toolCallConcurrency,
              callId,
              messages,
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
