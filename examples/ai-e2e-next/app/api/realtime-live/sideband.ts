import type { Experimental_OpenAIRealtimeModelLive } from '@ai-sdk/openai';
import { secureJsonParse } from '@ai-sdk/provider-utils';
import { once } from 'node:events';
import { WebSocket } from 'ws';
import { createDelegationHandler } from '../../realtime-live/delegation';
import { answerDelegation } from './answer-delegation';

// Attach only to the session created by this server. The peer owns the audio.
export async function attachSideband(
  model: Experimental_OpenAIRealtimeModelLive,
  sessionId: string,
  signal: AbortSignal,
) {
  const { url, headers } = await model.getServerWebSocketConfig();
  signal.throwIfAborted();
  const socket = new WebSocket(
    `${url}/${encodeURIComponent(sessionId)}/attach`,
    {
      headers,
      handshakeTimeout: 10000,
    },
  );
  const handler = createDelegationHandler(
    async event => {
      socket.send(JSON.stringify(model.serializeClientEvent(event)));
    },
    () => console.error('Live sideband delegation failed'),
    answerDelegation,
  );

  function close() {
    handler.stop();
    socket.close();
  }

  const deadline = setTimeout(close, 10 * 60 * 1000);
  socket.once('close', () => {
    clearTimeout(deadline);
    handler.stop();
  });
  socket.on('error', close);
  socket.on('message', data => {
    try {
      const raw = secureJsonParse(data.toString());
      for (const event of model.parseServerEvent(raw)) {
        if (event.type === 'session-closed') {
          close();
          return;
        }
        handler.receive(event);
      }
    } catch {
      close();
    }
  });

  // Wait for the attachment before returning the SDP answer. Afterwards the
  // socket outlives the setup request and closes with the Live session.
  try {
    await once(socket, 'open', { signal });
  } catch (error) {
    close();
    throw error;
  }
}
