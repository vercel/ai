'use client';

import type { AnthropicAsyncToolCallingMessage } from '@/agent/anthropic/async-tool-calling-agent';
import { Response } from '@/components/ai-elements/response';
import ChatInput from '@/components/chat-input';
import AnthropicAsyncToolCallView from '@/components/tool/anthropic-async-tool-call-view';
import { useChat } from '@ai-sdk/react';
import { DefaultChatTransport, isStaticToolUIPart } from 'ai/ui';

const prompts = [
  'Run the api tests. While they run, list the packages. Then tell me what failed.',
  'Run the tests for the other package and compare the results.',
];

export default function ChatAnthropicAsyncToolCalling() {
  const { error, status, sendMessage, messages, regenerate } =
    useChat<AnthropicAsyncToolCallingMessage>({
      transport: new DefaultChatTransport({
        api: '/api/chat/anthropic-async-tool-calling',
      }),
    });

  const prompt = prompts[messages.filter(m => m.role === 'user').length];

  return (
    <div className="flex flex-col gap-5 pt-10 pb-28 mx-auto w-full max-w-md">
      <h1 className="text-xl font-bold">Anthropic Async Tool Calling</h1>
      <p className="text-sm text-gray-600">
        Claude can use other tools while a simulated test suite runs. Ask a
        follow-up to compare results across turns.
      </p>

      {messages.map(message => {
        const steps = message.parts.filter(part => part.type === 'step-start');

        return (
          <div key={message.id} className="flex flex-col gap-2">
            <div className="font-semibold">
              {message.role === 'user' ? 'You' : 'Claude'}
            </div>
            {message.parts.map((part, index) => {
              if (part.type === 'text') {
                return <Response key={index}>{part.text}</Response>;
              }

              if (isStaticToolUIPart(part)) {
                const step = message.parts
                  .slice(0, index)
                  .filter(p => p.type === 'step-start').length;

                return (
                  <AnthropicAsyncToolCallView
                    key={part.toolCallId}
                    part={part}
                    step={step}
                    steps={steps}
                  />
                );
              }
            })}
          </div>
        );
      })}

      {status === 'ready' && prompt && (
        <button
          type="button"
          className="rounded-md border border-blue-500 p-3 text-left text-sm text-blue-600"
          onClick={() => sendMessage({ text: prompt })}
        >
          {prompt}
        </button>
      )}

      {error && (
        <div className="text-red-500">
          An error occurred.{' '}
          <button
            type="button"
            className="underline"
            onClick={() => regenerate()}
          >
            Retry
          </button>
        </div>
      )}

      <ChatInput status={status} onSubmit={text => sendMessage({ text })} />
    </div>
  );
}
