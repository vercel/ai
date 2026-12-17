import { meta } from '@ai-sdk/meta';
import { parseJSON } from '@ai-sdk/provider-utils';
import type { Experimental_RealtimeClientEvent } from 'ai';
import { WebSocket } from 'ws';
import { run } from '../../lib/run';

run(async () => {
  const model = meta.experimental_realtime('muse-realtime-voice-1.0');
  const { url, headers } = await model.getServerWebSocketConfig();
  const socket = new WebSocket(url, { headers, handshakeTimeout: 10_000 });

  await new Promise<void>((resolve, reject) => {
    let done = false;
    let audioBytes = 0;
    const timeout = setTimeout(
      () => finish(new Error('Session timed out')),
      60_000,
    );
    const finish = (error?: Error) => {
      if (done) return;
      done = true;
      clearTimeout(timeout);
      // The session is billed while the socket is open, so close it promptly.
      if (socket.readyState === WebSocket.OPEN) socket.close(1000);
      else socket.terminate();
      if (error) reject(error);
      else resolve();
    };
    const send = async (event: Experimental_RealtimeClientEvent) => {
      const wire = await model.serializeClientEvent(event);
      if (wire == null || done || socket.readyState !== WebSocket.OPEN) return;
      socket.send(JSON.stringify(wire));
    };

    socket.on('open', () => {
      // The first event is the session handshake, which carries the API key.
      void send({
        type: 'session-update',
        config: {
          instructions: 'You are a friendly assistant. Keep answers short.',
          voice: 'rain',
        },
      }).catch(finish);
    });
    socket.on('error', finish);
    socket.on('close', () => finish());
    socket.on('message', data => {
      if (done) return;
      void (async () => {
        const raw = await parseJSON({ text: data.toString() });
        const event = model.parseServerEvent(raw);
        switch (event.type) {
          case 'session-created':
            // Without microphone audio, ask the model to speak first.
            await send({
              type: 'context-append',
              content: 'Greet the user and share one fun fact about otters.',
              delegationId: null,
            });
            await send({ type: 'response-create' });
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
            finish();
            break;
          case 'error':
            finish(new Error(event.message));
            break;
        }
      })().catch(finish);
    });
  });
});
