'use client';

import type { SummaryCompactionAgentMessage } from '@/agent/anthropic/summary-compaction-agent';
import { Response } from '@/components/ai-elements/response';
import ChatInput from '@/components/chat-input';
import { useChat } from '@ai-sdk/react';
import { DefaultChatTransport } from 'ai';

export default function TestAnthropicSummaryCompaction() {
  const { error, status, sendMessage, messages, regenerate } =
    useChat<SummaryCompactionAgentMessage>({
      transport: new DefaultChatTransport({
        api: '/api/chat/anthropic-summary-compaction',
      }),
    });

  return (
    <div className="flex flex-col py-24 mx-auto w-full max-w-md stretch">
      <h1 className="mb-4 text-xl font-bold">Anthropic Summary Compaction</h1>
      <p className="mb-4 text-sm text-zinc-500">
        Try asking: &quot;Read all chapters of the guide and write a study
        plan.&quot; Each compaction shows up in the chat.
      </p>

      {messages.map(message => (
        <div key={message.id} className="whitespace-pre-wrap">
          {message.role === 'user' ? 'User: ' : 'AI: '}
          {message.parts.map((part, index) => {
            switch (part.type) {
              case 'text': {
                return <Response key={index}>{part.text}</Response>;
              }
              case 'tool-readChapter': {
                return (
                  <div key={index} className="text-sm text-zinc-500">
                    Read chapter {part.input?.chapter}
                  </div>
                );
              }
              case 'data-compaction': {
                return (
                  <div key={index} className="text-sm text-amber-600">
                    Context compacted: {part.data.messagesBefore} messages into{' '}
                    {part.data.messagesAfter}
                  </div>
                );
              }
            }
          })}
        </div>
      ))}

      {error && (
        <div className="mt-4">
          <div className="text-red-500">An error occurred.</div>
          <button
            type="button"
            className="px-4 py-2 mt-4 text-blue-500 rounded-md border border-blue-500"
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
