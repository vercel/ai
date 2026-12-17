![hero illustration](https://github.com/vercel/ai/blob/HEAD/assets/hero.gif)

# AI SDK

The [AI SDK](https://ai-sdk.dev/docs) is the TypeScript library for working with AI models—whether you're building a Node.js script, a backend API, a multi-step agent, or a full-stack web app.

To learn more, check out the [Documentation](https://ai-sdk.dev/docs) and [API Reference](https://ai-sdk.dev/docs/reference).

## Why AI SDK?

Even if you only use a single model provider, AI SDK gives you a cleaner, safer TypeScript API than raw REST SDKs:

- **Type-safe structured outputs** — Validate model responses directly against Zod, Valibot, or JSON Schema via `Output.object()`.
- **Automatic multi-step tool loops** — Define typed tools with `tool()` and let `generateText`, `streamText`, or `ToolLoopAgent` handle execution loops and message state.
- **Ergonomic streaming** — Consume `textStream` or `fullStream` as standard async iterables without manual SSE parsing.
- **Beyond text** — First-class APIs for embeddings, reranking, image generation, speech, transcription, video, and realtime—not just chat.
- **Built for production & testing** — Includes mock models (`ai/test`), middleware, MCP clients, OpenTelemetry, batch and file APIs, and local [DevTools](https://ai-sdk.dev/docs/ai-sdk-core/devtools).
- **Any model, zero lock-in** — Access 100+ models out of the box through [Vercel AI Gateway](https://vercel.com/docs/ai-gateway) with `'provider/model'` strings, or connect directly via provider packages like `@ai-sdk/openai`, `@ai-sdk/anthropic`, and `@ai-sdk/google`.
- **Optional UI layer** — Add `@ai-sdk/react`, `@ai-sdk/vue`, `@ai-sdk/svelte`, `@ai-sdk/angular`, or `@ai-sdk/tui` only when you need streaming UI state, and import client-side UI utilities, transports, and types from `ai/ui` to keep browser bundles free of server-only code.

## Installation

You will need Node.js 22+ and npm (or another package manager) installed on your local development machine.

```shell
npm install ai
```

## Skill for Coding Agents

If you use coding agents such as Claude Code, Codex, or Cursor, we highly recommend adding the AI SDK skill to your repository:

```shell
npx skills add vercel/ai
```

## Usage

### Generating Text

```ts
import { generateText } from 'ai';

const { text } = await generateText({
  model: 'openai/gpt-6-astra',
  prompt: 'What is an agent?',
});
```

### Streaming Text

```ts
import { streamText } from 'ai';

const result = streamText({
  model: 'anthropic/claude-opus-5.5',
  prompt: 'Write a short explanation of how HTTP streaming works.',
});

for await (const delta of result.textStream) {
  process.stdout.write(delta);
}
```

### Generating Structured Data

```ts
import { generateText, Output } from 'ai';
import { z } from 'zod';

const { output } = await generateText({
  model: 'openai/gpt-6-astra',
  output: Output.object({
    schema: z.object({
      recipe: z.object({
        name: z.string(),
        ingredients: z.array(
          z.object({ name: z.string(), amount: z.string() }),
        ),
        steps: z.array(z.string()),
      }),
    }),
  }),
  prompt: 'Generate a lasagna recipe.',
});
```

### Tool Calling & Agents

```ts
import { ToolLoopAgent, tool } from 'ai';
import { z } from 'zod';

const weatherAgent = new ToolLoopAgent({
  model: 'openai/gpt-6-astra',
  instructions: 'You are a helpful weather assistant.',
  tools: {
    getWeather: tool({
      description: 'Get the current weather for a city',
      inputSchema: z.object({
        city: z.string().describe('The city to get the weather for'),
      }),
      execute: async ({ city }) => ({
        city,
        temperature: 72,
        condition: 'sunny',
      }),
    }),
  },
});

const { text, steps } = await weatherAgent.generate({
  prompt: 'What is the weather in San Francisco?',
});
```

### Testing Without Network Calls

```ts
import { generateText } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';

const { text } = await generateText({
  model: new MockLanguageModelV4({
    doGenerate: async () => ({
      content: [{ type: 'text', text: 'Hello, world!' }],
      finishReason: { unified: 'stop', raw: undefined },
      usage: {
        inputTokens: {
          total: 10,
          noCache: 10,
          cacheRead: undefined,
          cacheWrite: undefined,
        },
        outputTokens: {
          total: 20,
          text: 20,
          reasoning: undefined,
        },
      },
      warnings: [],
    }),
  }),
  prompt: 'Hello, test!',
});
```

### Beyond Text (Images, Audio, Video, Embeddings & More)

Use the same library across modalities—no need to install separate provider SDKs for media or retrieval:

| Capability          | Functions                           | Docs                                                                     |
| ------------------- | ----------------------------------- | ------------------------------------------------------------------------ |
| Embeddings          | `embed`, `embedMany`                | [Embeddings](https://ai-sdk.dev/docs/ai-sdk-core/embeddings)             |
| Reranking           | `rerank`                            | [Reranking](https://ai-sdk.dev/docs/ai-sdk-core/reranking)               |
| Image Generation    | `generateImage`                     | [Image Generation](https://ai-sdk.dev/docs/ai-sdk-core/image-generation) |
| Speech (TTS)        | `generateSpeech`                    | [Speech](https://ai-sdk.dev/docs/ai-sdk-core/speech)                     |
| Transcription (STT) | `transcribe`, `streamTranscription` | [Transcription](https://ai-sdk.dev/docs/ai-sdk-core/transcription)       |
| Video Generation    | `experimental_generateVideo`        | [Video Generation](https://ai-sdk.dev/docs/ai-sdk-core/video-generation) |
| Realtime Audio      | Realtime sessions                   | [Realtime](https://ai-sdk.dev/docs/ai-sdk-core/realtime)                 |

## Models and Providers

By default, the AI SDK uses the [Vercel AI Gateway](https://vercel.com/docs/ai-gateway) so you can call models from [OpenAI](https://ai-sdk.dev/providers/ai-sdk-providers/openai), [Anthropic](https://ai-sdk.dev/providers/ai-sdk-providers/anthropic), [Google](https://ai-sdk.dev/providers/ai-sdk-providers/google), and [more](https://ai-sdk.dev/providers/ai-sdk-providers) with a single API key (`AI_GATEWAY_API_KEY`, or automatic OIDC auth on Vercel):

```ts
const result = await generateText({
  model: 'anthropic/claude-opus-5.5', // or 'openai/gpt-6-astra', 'google/gemini-3.8-flash', etc.
  prompt: 'Hello!',
});
```

You can also connect directly to providers using their dedicated packages:

```shell
npm install @ai-sdk/openai @ai-sdk/anthropic @ai-sdk/google
```

```ts
import { anthropic } from '@ai-sdk/anthropic';
import { generateText } from 'ai';

const result = await generateText({
  model: anthropic('claude-opus-5-5'), // or openai('gpt-6-astra'), google('gemini-3.8-flash'), etc.
  prompt: 'Hello!',
});
```

## Optional UI Integration

When building a web frontend, [AI SDK UI](https://ai-sdk.dev/docs/ai-sdk-ui/overview) provides end-to-end typed hooks for React, Next.js, Svelte, Vue, and Angular. Install only the package for your framework:

```shell
npm install @ai-sdk/react
```

Stream any `ToolLoopAgent` from an HTTP handler with `createAgentUIStreamResponse` and consume typed messages on the client with `useChat`:

```ts
// Server route (e.g. Next.js, Hono, Express, or Web Standard Request/Response)
import { createAgentUIStreamResponse } from 'ai';
import { weatherAgent } from './weather-agent';

export async function POST(req: Request) {
  const { messages } = await req.json();

  return createAgentUIStreamResponse({
    agent: weatherAgent,
    messages,
  });
}
```

```tsx
'use client';

import { useChat } from '@ai-sdk/react';
import { useState } from 'react';

export function Chat() {
  const { messages, sendMessage, status } = useChat();
  const [input, setInput] = useState('');

  return (
    <div>
      {messages.map(message => (
        <div key={message.id}>
          {message.parts.map((part, i) =>
            part.type === 'text' ? <p key={i}>{part.text}</p> : null,
          )}
        </div>
      ))}
      <form
        onSubmit={e => {
          e.preventDefault();
          sendMessage({ text: input });
          setInput('');
        }}
      >
        <input
          value={input}
          onChange={e => setInput(e.target.value)}
          disabled={status !== 'ready'}
        />
      </form>
    </div>
  );
}
```

In client components, import UI transports, message guards, and types (`DefaultChatTransport`, `isToolUIPart`, `getToolName`, `UIMessage`, etc.) from `ai/ui` rather than `ai` so browser bundles exclude server-only generation and gateway code.

See the [AI SDK UI documentation](https://ai-sdk.dev/docs/ai-sdk-ui/overview) for full framework guides and generative UI examples.

## Templates

We've built [templates](https://ai-sdk.dev/docs/introduction#templates) that include AI SDK integrations for different use cases, providers, and frameworks. You can use these templates to get started with your AI-powered application.

## Community

The AI SDK community can be found on [the Vercel Community](https://community.vercel.com/c/ai-sdk/62) where you can ask questions, voice ideas, and share your projects with other people.

## Contributing

Contributions to the AI SDK are welcome and highly appreciated. However, before you jump right into it, we would like you to review our [Contribution Guidelines](https://github.com/vercel/ai/blob/main/CONTRIBUTING.md) to make sure you have smooth experience contributing to AI SDK.

## Authors

This library is created by [Vercel](https://vercel.com) and [Next.js](https://nextjs.org) team members, with contributions from the [Open Source Community](https://github.com/vercel/ai/graphs/contributors).
