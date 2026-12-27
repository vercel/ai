'use client';

import type { SubquadraticToolsAgentMessage } from '@/agent/subquadratic/tools-agent';
import { Response } from '@/components/ai-elements/response';
import ChatInput from '@/components/chat-input';
import { ReasoningView } from '@/components/reasoning-view';
import WeatherView from '@/components/tool/weather-view';
import { useChat } from '@ai-sdk/react';
import { DefaultChatTransport } from 'ai';

export default function ChatSubquadraticTools() {
  const { error, status, sendMessage, messages, regenerate, stop } =
    useChat<SubquadraticToolsAgentMessage>({
      transport: new DefaultChatTransport({
        api: '/api/chat/subquadratic-tools',
      }),
    });

  return (
    <div className="flex flex-col py-24 mx-auto w-full max-w-md stretch">
      <h1 className="mb-4 text-xl font-bold">SubQ Reasoning and Tools</h1>
      <p className="mb-6 text-sm text-gray-500">
        Ask for the weather in San Francisco, then ask &ldquo;What about
        Boston?&rdquo; and &ldquo;Compare the two.&rdquo; Expand a reasoning
        entry to inspect its encrypted trace.
      </p>

      {messages.map(message => (
        <div key={message.id} className="mb-4 whitespace-pre-wrap">
          {message.role === 'user' ? 'User: ' : 'AI: '}
          {message.parts.map((part, index) => {
            switch (part.type) {
              case 'text': {
                return <Response key={index}>{part.text}</Response>;
              }
              case 'reasoning': {
                const encryptedContent =
                  part.providerMetadata?.subquadratic?.encryptedContent;

                return typeof encryptedContent === 'string' ? (
                  <details key={index} className="my-2 text-sm text-gray-500">
                    <summary className="cursor-pointer">
                      Encrypted reasoning
                    </summary>
                    <pre className="mt-2 whitespace-pre-wrap break-all">
                      {encryptedContent}
                    </pre>
                  </details>
                ) : (
                  <ReasoningView part={part} key={index} />
                );
              }
              case 'tool-weather': {
                return <WeatherView invocation={part} key={index} />;
              }
            }
          })}
        </div>
      ))}

      {error && (
        <div className="mt-4">
          <div className="text-red-500">{error.message}</div>
          <button
            type="button"
            className="px-4 py-2 mt-4 text-blue-500 rounded-md border border-blue-500"
            onClick={() => regenerate()}
          >
            Retry
          </button>
        </div>
      )}

      <ChatInput
        status={status}
        onSubmit={text => sendMessage({ text })}
        stop={stop}
      />
    </div>
  );
}
