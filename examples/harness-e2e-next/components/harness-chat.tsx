'use client';

import { Response } from '@/components/ai-elements/response';
import { useChatId } from '@/components/chat-id-provider';
import ChatInput from '@/components/chat-input';
import AskUserQuestionsToolView from '@/components/tool/ask-user-questions-tool-view';
import DynamicToolView from '@/components/tool/dynamic-tool-view';
import GetUserNameToolView from '@/components/tool/get-user-name-tool-view';
import HarnessToolView from '@/components/tool/harness-tool-view';
import ToolApprovalControls from '@/components/tool/tool-approval-controls';
import WeatherView from '@/components/tool/weather-tool-view';
import { formatPartialJson } from '@/lib/format-partial-json';
import type { GetUserNameUIToolInvocation } from '@/lib/tools/get-user-name-tool';
import type { WeatherUIToolInvocation } from '@/lib/tools/weather-tool';
import type { HarnessV1QuestionsTool } from '@ai-sdk/harness';
import { useChat } from '@ai-sdk/react';
import {
  DefaultChatTransport,
  getStaticToolName,
  isStaticToolUIPart,
  isToolUIPart,
  lastAssistantMessageIsCompleteWithApprovalResponses,
  lastAssistantMessageIsCompleteWithToolCalls,
  type UIMessage,
  type UIToolInvocation,
} from 'ai';
import type { ComponentType } from 'react';

export default function HarnessChat<UI_MESSAGE extends UIMessage>({
  apiRoute,
  heading,
  PartView = CommonPartView,
}: {
  apiRoute: string;
  heading: string;
  PartView?: ComponentType<{ part: UI_MESSAGE['parts'][number] }>;
}) {
  const { chatId, resetChatId } = useChatId();
  const {
    error,
    status,
    sendMessage,
    messages,
    regenerate,
    addToolApprovalResponse,
    addToolOutput,
  } = useChat<UI_MESSAGE>({
    id: chatId,
    transport: new DefaultChatTransport({
      api: apiRoute,
    }),
    sendAutomaticallyWhen: options =>
      lastAssistantMessageIsCompleteWithToolCalls(options) ||
      lastAssistantMessageIsCompleteWithApprovalResponses(options),
  });

  return (
    <div className="flex flex-col pt-12 pb-24 mx-auto w-full max-w-5xl stretch">
      <h1 className="mb-2 text-xl font-bold">{heading}</h1>
      <p className="mb-4 text-xs text-gray-500">
        chat id: <code>{chatId}</code>
        <button type="button" className="ml-2 underline" onClick={resetChatId}>
          new session
        </button>
      </p>

      {messages.map(message => (
        <div key={message.id} className="mb-3">
          <strong>{message.role === 'user' ? 'You: ' : 'AI: '}</strong>
          {message.parts.map((part, index) => {
            const key = isToolUIPart(part) ? part.toolCallId : index;
            let content;

            if (part.type === 'tool-askUserQuestions') {
              content = (
                <AskUserQuestionsToolView
                  invocation={
                    part as unknown as UIToolInvocation<HarnessV1QuestionsTool>
                  }
                  onResponse={({ toolCallId, output }) =>
                    void addToolOutput({
                      tool: 'askUserQuestions' as never,
                      toolCallId,
                      output,
                    })
                  }
                />
              );
            } else if (part.type === 'tool-getUserName') {
              content = (
                <GetUserNameToolView
                  invocation={part as unknown as GetUserNameUIToolInvocation}
                  onSubmit={({ toolCallId, name }) =>
                    void addToolOutput({
                      tool: 'getUserName' as never,
                      toolCallId,
                      output: { name },
                    })
                  }
                />
              );
            } else if (part.type === 'tool-get_weather') {
              content = (
                <WeatherView
                  invocation={part as unknown as WeatherUIToolInvocation}
                />
              );
            } else {
              content = <PartView part={part} />;
            }

            return (
              <div key={key}>
                {content}
                <ToolApprovalControls
                  part={part}
                  addToolApprovalResponse={addToolApprovalResponse}
                />
              </div>
            );
          })}
        </div>
      ))}

      {status === 'submitted' && (
        <div
          aria-label="Loading"
          className="w-4 h-4 mb-3 rounded-full border-2 border-gray-300 border-t-gray-700 animate-spin"
        />
      )}

      {error && (
        <div className="mt-4">
          <div className="text-red-500 whitespace-pre-wrap break-words">
            {error.message || String(error)}
          </div>
          <button
            type="button"
            className="px-4 py-2 mt-4 text-blue-500 rounded-md border border-blue-500"
            onClick={() => regenerate()}
          >
            Retry
          </button>
        </div>
      )}

      <div
        aria-hidden
        className="fixed inset-x-0 bottom-0 h-32 bg-gradient-to-t from-white to-transparent pointer-events-none"
      />

      <ChatInput
        status={status}
        maxWidth="5xl"
        onSubmit={parts =>
          sendMessage({ parts } as Parameters<typeof sendMessage>[0])
        }
      />
    </div>
  );
}

/**
 * Renders the message parts that look the same on every harness: text,
 * reasoning, images and dynamic tools. Static tools without a specialized
 * view use a generic tool view. Returns `null` for any other part.
 */
export function CommonPartView({ part }: { part: UIMessage['parts'][number] }) {
  switch (part.type) {
    case 'text': {
      const formattedJson = formatPartialJson({ text: part.text });
      return (
        <Response className="mb-2">
          {formattedJson != null
            ? `\`\`\`json\n${formattedJson}\n\`\`\``
            : part.text}
        </Response>
      );
    }
    case 'reasoning': {
      return (
        <Response className="italic text-gray-500 whitespace-pre-wrap mb-2">
          {part.text}
        </Response>
      );
    }
    case 'file':
    case 'reasoning-file': {
      if (part.mediaType.startsWith('image/')) {
        return (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={part.url}
            alt="Image attachment"
            className="mb-2 max-w-full max-h-64 rounded"
          />
        );
      }
      return null;
    }
    case 'dynamic-tool': {
      return <DynamicToolView invocation={part} />;
    }
    default: {
      if (isStaticToolUIPart(part)) {
        return (
          <HarnessToolView
            toolName={getStaticToolName(part)}
            input={part.input}
            state={part.state}
            output={part.state === 'output-available' ? part.output : undefined}
            errorText={
              part.state === 'output-error' ? part.errorText : undefined
            }
            approval={part.approval}
          />
        );
      }
      return null;
    }
  }
}
