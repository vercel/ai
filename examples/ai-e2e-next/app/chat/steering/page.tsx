'use client';

import type { OpenAISteeringMessage } from '@/agent/openai/steering-agent';
import { Response } from '@/components/ai-elements/response';
import WeatherView from '@/components/tool/weather-view';
import { useChat } from '@ai-sdk/react';
import { DefaultChatTransport } from 'ai';
import { useState } from 'react';

function getText(message: OpenAISteeringMessage) {
  return message.parts
    .map(part => (part.type === 'text' ? part.text : ''))
    .join('');
}

export default function Steering() {
  const {
    status,
    sendMessage,
    messages,
    experimental_queuedMessages,
    experimental_queuedSteeringMessages,
    experimental_sendSteeringMessage,
    experimental_sendQueuedSteeringMessageNow,
    experimental_removeQueuedSteeringMessage,
  } = useChat<OpenAISteeringMessage>({
    transport: new DefaultChatTransport({ api: '/api/chat/steering' }),
    experimental_queue: true,
  });
  const [text, setText] = useState('');

  const isRunning = status === 'submitted' || status === 'streaming';

  return (
    <div className="flex flex-col py-24 mx-auto w-full max-w-md stretch">
      <h1 className="mb-4 text-xl font-bold">Steering</h1>
      <p className="mb-6 text-sm text-gray-600">
        Ask for the weather in a few cities. While the assistant is working,
        steer it with a correction or queue a follow-up for when it is done.
      </p>

      {messages.map(message => (
        <div key={message.id} className="mb-4 whitespace-pre-wrap">
          <strong>{message.role === 'user' ? 'User: ' : 'AI: '}</strong>

          {message.parts.map((part, index) => {
            switch (part.type) {
              case 'text':
                return <Response key={index}>{part.text}</Response>;
              case 'tool-weather':
                return <WeatherView key={index} invocation={part} />;
              case 'steering-message':
                return (
                  <div
                    key={index}
                    className="p-2 my-2 ml-8 bg-blue-50 rounded border border-blue-200"
                  >
                    <strong>User: </strong>
                    {part.parts.map(content =>
                      content.type === 'text' ? content.text : null,
                    )}
                  </div>
                );
            }
          })}
        </div>
      ))}

      {experimental_queuedSteeringMessages.map(message => (
        <div
          key={message.id}
          className="flex gap-2 items-center mb-2 text-sm text-gray-500"
        >
          <span className="flex-1">
            Waiting for the next step: {getText(message)}
          </span>
          <button
            type="button"
            className="underline"
            onClick={() =>
              experimental_sendQueuedSteeringMessageNow(message.id)
            }
          >
            Send now
          </button>
          <button
            type="button"
            className="underline"
            onClick={() => experimental_removeQueuedSteeringMessage(message.id)}
          >
            Remove
          </button>
        </div>
      ))}

      {experimental_queuedMessages.map(message => (
        <div key={message.id} className="mb-2 text-sm text-gray-500">
          Queued: {getText(message)}
        </div>
      ))}

      <form
        className="flex gap-2 mt-4"
        onSubmit={event => {
          event.preventDefault();
          if (text.trim() === '') return;

          experimental_sendSteeringMessage({ text });
          setText('');
        }}
      >
        <input
          className="flex-1 p-2 rounded border border-gray-300"
          placeholder={
            isRunning ? 'Steer or queue a message...' : 'Say something...'
          }
          value={text}
          onChange={event => setText(event.target.value)}
        />
        {isRunning ? (
          <>
            <button
              type="submit"
              className="px-3 py-2 rounded border border-gray-300"
            >
              Steer
            </button>
            <button
              type="button"
              className="px-3 py-2 rounded border border-gray-300"
              onClick={() => {
                if (text.trim() === '') return;

                sendMessage({ text });
                setText('');
              }}
            >
              Queue
            </button>
          </>
        ) : (
          <button
            type="submit"
            className="px-3 py-2 rounded border border-gray-300"
          >
            Send
          </button>
        )}
      </form>
    </div>
  );
}
