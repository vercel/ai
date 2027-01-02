import type {
  InferToolSetContext,
  ModelMessage,
  ToolSet,
} from '@ai-sdk/provider-utils';
import { createIdMap } from '../util/create-id-map';
import { getOwn } from '../util/get-own';
import type { LanguageModelStreamPart } from './stream-language-model-call';
import {
  isStreamRetryAttemptBoundaryPart,
  type StreamRetryAttemptBoundaryPart,
} from './stream-retry-attempt-boundary';
import { validateToolContext } from './validate-tool-context';

type ToolCallbackStreamPart<TOOLS extends ToolSet> =
  | LanguageModelStreamPart<TOOLS>
  | StreamRetryAttemptBoundaryPart;

export function invokeToolCallbacksFromStream<TOOLS extends ToolSet>({
  stream,
  tools,
  allowDynamicTools = false,
  stepInputMessages,
  abortSignal,
  toolsContext,
}: {
  stream: ReadableStream<ToolCallbackStreamPart<TOOLS>>;
  tools: TOOLS | undefined;
  allowDynamicTools?: boolean;
  stepInputMessages: Array<ModelMessage>;
  abortSignal: AbortSignal | undefined;
  toolsContext: InferToolSetContext<TOOLS>;
}): ReadableStream<ToolCallbackStreamPart<TOOLS>> {
  if (tools == null && !allowDynamicTools) return stream;

  let currentTools = tools;
  let currentMessages = stepInputMessages;

  let ongoingToolCalls: Record<
    string,
    {
      toolName: string;
      validatedContexts: Record<string, Promise<unknown> | undefined>;
    }
  > = createIdMap();

  const getValidatedContext = ({
    toolCallId,
    toolName,
  }: {
    toolCallId: string;
    toolName: string;
  }): Promise<unknown> => {
    const ongoingToolCall = ongoingToolCalls[toolCallId];

    const validatedContext = ongoingToolCall?.validatedContexts[toolName];
    if (validatedContext != null) {
      return validatedContext;
    }

    const tool = getOwn(currentTools, toolName);
    const newValidatedContext = validateToolContext({
      toolName,
      context: getOwn(toolsContext, toolName),
      contextSchema: tool?.contextSchema,
    });

    if (ongoingToolCall != null) {
      ongoingToolCall.validatedContexts[toolName] = newValidatedContext;
    }

    return newValidatedContext;
  };

  return stream.pipeThrough(
    new TransformStream({
      async transform(chunk, controller) {
        controller.enqueue(chunk);

        if (isStreamRetryAttemptBoundaryPart(chunk)) {
          ongoingToolCalls = createIdMap();
          if (chunk.hasExecutionTools) {
            currentTools = chunk.executionTools as TOOLS | undefined;
          }
          if (chunk.messages !== undefined) {
            currentMessages = chunk.messages;
          }
          return;
        }

        switch (chunk.type) {
          case 'tool-input-start': {
            ongoingToolCalls[chunk.id] = {
              toolName: chunk.toolName,
              validatedContexts: createIdMap(),
            };

            const tool = getOwn(currentTools, chunk.toolName);
            if (tool?.onInputStart != null) {
              await tool.onInputStart({
                toolCallId: chunk.id,
                messages: currentMessages,
                abortSignal,
                context: await getValidatedContext({
                  toolCallId: chunk.id,
                  toolName: chunk.toolName,
                }),
              });
            }

            break;
          }

          case 'tool-input-delta': {
            const toolName = ongoingToolCalls[chunk.id]?.toolName;
            const tool = getOwn(currentTools, toolName);

            if (tool?.onInputDelta != null) {
              await tool.onInputDelta({
                inputTextDelta: chunk.delta,
                toolCallId: chunk.id,
                messages: currentMessages,
                abortSignal,
                context: await getValidatedContext({
                  toolCallId: chunk.id,
                  toolName,
                }),
              });
            }

            break;
          }

          case 'tool-call': {
            const toolName = chunk.toolName;
            const tool = getOwn(currentTools, toolName);

            if (!chunk.invalid && tool?.onInputAvailable != null) {
              const validatedContext = getValidatedContext({
                toolCallId: chunk.toolCallId,
                toolName,
              });

              delete ongoingToolCalls[chunk.toolCallId];

              await tool.onInputAvailable({
                input: chunk.input,
                toolCallId: chunk.toolCallId,
                messages: currentMessages,
                abortSignal,
                context: await validatedContext,
              });
            } else {
              delete ongoingToolCalls[chunk.toolCallId];
            }
          }
        }
      },
    }),
  );
}
