import { meta } from '@ai-sdk/meta';
import { experimental_connectRealtime as connectRealtime } from 'ai';
import { WebSocket } from 'ws';
import { run } from '../../lib/run';

run(async () => {
  // The session handshake carries the API key, so connect from the server.
  const session = await connectRealtime({
    model: meta.experimental_realtime('muse-realtime-voice-1.0'),
    sessionConfig: {
      instructions: 'You are a friendly assistant. Keep answers short.',
      voice: 'rain',
    },
    webSocket: WebSocket,
    abortSignal: AbortSignal.timeout(60_000),
  });

  let audioBytes = 0;
  for await (const event of session.events) {
    switch (event.type) {
      case 'session-created':
        // Without microphone audio, ask the model to speak first.
        await session.send({
          type: 'context-append',
          content: 'Greet the user and share one fun fact about otters.',
          delegationId: null,
        });
        await session.send({ type: 'response-create' });
        break;
      case 'audio-delta':
        audioBytes += Buffer.from(event.delta, 'base64').length;
        break;
      case 'audio-transcript-delta':
        process.stdout.write(event.delta);
        break;
      case 'response-done':
        console.log(
          `\nStatus: ${event.status}, audio: ${(audioBytes / 48_000).toFixed(1)}s`,
        );
        // The session is billed while the socket is open, so close it promptly.
        void session.close();
        break;
      case 'error':
        throw new Error(event.message);
    }
  }
});
