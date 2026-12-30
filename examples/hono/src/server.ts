import { openai } from '@ai-sdk/openai';
import { serve } from '@hono/node-server';
import {
  createAgentUIStreamResponse,
  createTextStreamResponse,
  createUIMessageStream,
  createUIMessageStreamResponse,
  streamText,
  toTextStream,
  toUIMessageStream,
} from 'ai';
import 'dotenv/config';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { openaiWebSearchAgent } from './openai-web-search-agent';

const app = new Hono();

// CORS setup to allow calls from localhost:3000
app.use(
  '/chat/*',
  cors({
    origin: 'http://localhost:3000',
    allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Authorization'],
    maxAge: 86400,
  }),
);

app.post('/', async () => {
  console.log('POST /');
  const result = streamText({
    model: openai('gpt-6-astra'),
    prompt: 'Invent a new holiday and describe its traditions.',
  });
  const response = createUIMessageStreamResponse({
    stream: toUIMessageStream({ stream: result.stream }),
  });
  // Prevent nginx reverse proxies (e.g. Cloud Run) from buffering the SSE stream.
  response.headers.set('X-Accel-Buffering', 'no');
  return response;
});

app.post('/text', async () => {
  console.log('POST /text');
  const result = streamText({
    model: openai('gpt-6-astra'),
    prompt: 'Write a short poem about coding.',
  });
  const response = createTextStreamResponse({
    stream: toTextStream({ stream: result.stream }),
  });
  response.headers.set('X-Accel-Buffering', 'no');
  return response;
});

app.post('/stream-data', async () => {
  console.log('POST /stream-data');

  // immediately start streaming the response
  const stream = createUIMessageStream({
    execute: ({ writer }) => {
      writer.write({ type: 'start' });

      writer.write({
        type: 'data-custom',
        data: {
          custom: 'Hello, world!',
        },
      });

      const result = streamText({
        model: openai('gpt-6-astra'),
        prompt: 'Invent a new holiday and describe its traditions.',
      });

      writer.merge(
        toUIMessageStream({
          stream: result.stream,
          sendStart: false,
          onError: error => {
            // Error messages are masked by default for security reasons.
            // If you want to expose the error message to the client, you can do so here:
            return error instanceof Error ? error.message : String(error);
          },
        }),
      );
    },
  });
  const response = createUIMessageStreamResponse({ stream });
  response.headers.set('X-Accel-Buffering', 'no');
  return response;
});

// useChat example using Agent
app.post('/chat', async c => {
  console.log('POST /chat');

  const { messages } = await c.req.json();

  const response = createAgentUIStreamResponse({
    agent: openaiWebSearchAgent,
    uiMessages: messages,
  });
  response.headers.set('X-Accel-Buffering', 'no');
  return response;
});

app.get('/health', c => c.text('Hono AI SDK example server is running!'));

// Cloud Run injects PORT; fall back to 8080 for local development.
const port = parseInt(process.env.PORT ?? '8080', 10);
console.log(`Server starting on http://localhost:${port}`);
serve({ fetch: app.fetch, port });
