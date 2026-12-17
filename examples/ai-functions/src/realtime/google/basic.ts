import { google } from '@ai-sdk/google';
import { parseJSON } from '@ai-sdk/provider-utils';
import type { Experimental_RealtimeClientEvent } from 'ai';
import { readFile } from 'node:fs/promises';
import { WebSocket } from 'ws';
import { run } from '../../lib/run';

// Optional: pass a JPEG path to send it as a video frame before asking.
const framePath = process.argv[2];

run(async () => {
  const model = google.experimental_realtime('gemini-live-1', {
    api: 'interactions',
  });
  const { url, headers } = await model.getServerWebSocketConfig();
  const socket = new WebSocket(url, { headers, handshakeTimeout: 10_000 });
  const frame =
    framePath != null ? (await readFile(framePath)).toString('base64') : null;

  await new Promise<void>((resolve, reject) => {
    let done = false;
    const timeout = setTimeout(
      () => finish(new Error('Session timed out')),
      60_000,
    );
    const finish = (error?: Error) => {
      if (done) return;
      done = true;
      clearTimeout(timeout);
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
      void send({
        type: 'session-update',
        config: { instructions: 'Answer in one or two short sentences.' },
      });
    });
    socket.on('error', finish);
    socket.on('close', () => finish());
    socket.on('message', data => {
      if (done) return;
      void (async () => {
        const raw = await parseJSON({ text: data.toString() });
        const events = [model.parseServerEvent(raw)].flat();
        for (const event of events) {
          switch (event.type) {
            case 'session-created':
              console.log('Interaction:', event.sessionId);
              if (frame != null) {
                await send({
                  type: 'input-video-append',
                  frame,
                  mediaType: 'image/jpeg',
                });
              }
              await send({
                type: 'conversation-item-create',
                item: {
                  type: 'text-message',
                  role: 'user',
                  text:
                    frame != null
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
              // Completes the interaction; the server confirms with
              // `session-closed`.
              await send({ type: 'session-close' });
              break;
            case 'session-closed':
              finish();
              break;
            case 'error':
              finish(new Error(event.message));
              break;
          }
        }
      })().catch(finish);
    });
  });
});
