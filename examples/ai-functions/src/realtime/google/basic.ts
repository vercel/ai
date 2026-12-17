import { google } from '@ai-sdk/google';
import { experimental_connectRealtime as connectRealtime } from 'ai';
import { readFile } from 'node:fs/promises';
import { WebSocket } from 'ws';
import { run } from '../../lib/run';

// Optional: pass a JPEG path to send it as a video frame before asking.
const framePath = process.argv[2];

run(async () => {
  const session = await connectRealtime({
    model: google.experimental_realtime('gemini-live-1', {
      api: 'interactions',
    }),
    sessionConfig: { instructions: 'Answer in one or two short sentences.' },
    webSocket: WebSocket,
    abortSignal: AbortSignal.timeout(60_000),
  });

  for await (const event of session.events) {
    switch (event.type) {
      case 'session-created':
        if (framePath != null) {
          await session.send({
            type: 'input-video-append',
            frame: (await readFile(framePath)).toString('base64'),
            mediaType: 'image/jpeg',
          });
        }
        await session.send({
          type: 'conversation-item-create',
          item: {
            type: 'text-message',
            role: 'user',
            text:
              framePath != null
                ? 'Describe what you see.'
                : 'Why does the sky turn orange at sunset?',
          },
        });
        break;
      case 'audio-transcript-delta':
        process.stdout.write(event.delta);
        break;
      case 'response-done':
        console.log('\nUsage:', event.usage);
        // Completes the interaction; the events end once the server closes.
        void session.close();
        break;
      case 'error':
        throw new Error(event.message);
    }
  }
});
