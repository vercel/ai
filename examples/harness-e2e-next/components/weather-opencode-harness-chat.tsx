'use client';

import type { WeatherOpenCodeHarnessAgentMessage } from '@/agent/harness/opencode/weather-agent';
import { Response } from '@/components/ai-elements/response';
import { useChatId } from '@/components/chat-id-provider';
import ChatInput from '@/components/chat-input';
import AskUserQuestionsToolView from '@/components/tool/ask-user-questions-tool-view';
import DynamicToolView from '@/components/tool/dynamic-tool-view';
import HarnessBashToolView from '@/components/tool/harness-bash-tool-view';
import HarnessFileToolView from '@/components/tool/harness-file-tool-view';
import HarnessToolView from '@/components/tool/harness-tool-view';
import WeatherView from '@/components/tool/weather-tool-view';
import { useChat } from '@ai-sdk/react';
import {
  DefaultChatTransport,
  lastAssistantMessageIsCompleteWithApprovalResponses,
  lastAssistantMessageIsCompleteWithToolCalls,
} from 'ai';

export default function WeatherOpenCodeHarnessChat({
  apiRoute,
  exampleLabel,
}: {
  apiRoute: string;
  exampleLabel: string;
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
  } = useChat<WeatherOpenCodeHarnessAgentMessage>({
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
      <h1 className="mb-2 text-xl font-bold">OpenCode — {exampleLabel}</h1>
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
            switch (part.type) {
              case 'text': {
                return (
                  <Response key={index} className="mb-2">
                    {part.text}
                  </Response>
                );
              }
              case 'reasoning': {
                return (
                  <Response
                    key={index}
                    className="italic text-gray-500 whitespace-pre-wrap mb-2"
                  >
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
                      key={index}
                      src={part.url}
                      alt="Image attachment"
                      className="mb-2 max-w-full max-h-64 rounded"
                    />
                  );
                }
                return null;
              }
              case 'tool-get_weather': {
                return (
                  <WeatherView
                    key={index}
                    invocation={part}
                    addToolApprovalResponse={addToolApprovalResponse}
                  />
                );
              }
              case 'tool-askUserQuestions': {
                return (
                  <AskUserQuestionsToolView
                    key={part.toolCallId}
                    invocation={part}
                    onResponse={({ toolCallId, output }) =>
                      addToolOutput({
                        tool: 'askUserQuestions',
                        toolCallId,
                        output,
                      })
                    }
                  />
                );
              }
              case 'tool-shell': {
                return (
                  <HarnessBashToolView
                    invocation={part}
                    key={index}
                    addToolApprovalResponse={addToolApprovalResponse}
                  />
                );
              }
              case 'tool-read':
              case 'tool-write':
              case 'tool-edit': {
                return (
                  <HarnessFileToolView
                    key={index}
                    invocation={part}
                    addToolApprovalResponse={addToolApprovalResponse}
                  />
                );
              }
              case 'tool-glob':
              case 'tool-grep': {
                return (
                  <HarnessToolView
                    key={index}
                    toolName={part.type.slice('tool-'.length)}
                    state={part.state}
                    approval={'approval' in part ? part.approval : undefined}
                    addToolApprovalResponse={addToolApprovalResponse}
                    output={
                      part.state === 'output-available'
                        ? part.output
                        : undefined
                    }
                  />
                );
              }
              case 'dynamic-tool': {
                if (part.toolName === 'fileChange') {
                  if (typeof part.input !== 'object' || part.input === null) {
                    return null;
                  }
                  return (
                    <HarnessToolView
                      key={index}
                      toolName={
                        'event' in part.input && part.input.event === 'create'
                          ? 'Write'
                          : 'Edit'
                      }
                      toolArg={
                        'path' in part.input
                          ? String(part.input.path)
                          : undefined
                      }
                      state={part.state}
                      approval={'approval' in part ? part.approval : undefined}
                      addToolApprovalResponse={addToolApprovalResponse}
                    />
                  );
                }
                return (
                  <DynamicToolView
                    invocation={part}
                    key={index}
                    addToolApprovalResponse={addToolApprovalResponse}
                  />
                );
              }
            }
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
        onSubmit={parts => sendMessage({ parts })}
      />
    </div>
  );
}
