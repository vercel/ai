import { openai } from '@ai-sdk/openai';
import { experimental_connectRealtime as connectRealtime } from 'ai';
import { WebSocket } from 'ws';
import { run } from '../../lib/run';

run(async () => {
  const session = await connectRealtime({
    model: openai.experimental_realtime('gpt-realtime-2.1', {
      api: 'realtime',
    }),
    sessionConfig: {
      outputModalities: ['text'],
      instructions: 'Reply with OK only.',
    },
    webSocket: WebSocket,
    abortSignal: AbortSignal.timeout(30_000),
  });

  for await (const event of session.events) {
    switch (event.type) {
      case 'session-updated':
        await session.send({
          type: 'conversation-item-create',
          item: {
            type: 'text-message',
            role: 'user',
            text: 'Reply with OK only.',
          },
        });
        await session.send({
          type: 'response-create',
          options: { modalities: ['text'] },
        });
        break;
      case 'text-delta':
        process.stdout.write(event.delta);
        break;
      case 'response-done':
        console.log('\nUsage:', event.usage);
        return;
      case 'error':
        throw new Error(event.message);
    }
  }
  throw new Error('Socket closed before completion');
});
