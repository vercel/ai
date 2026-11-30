import type { CapabilityCase } from '../capabilities';
import { at, openRealtimeSocket } from '../observations';

// Realtime catalog fields. Each case creates
// `openai.experimental_realtime(modelId, { api })` and drives its own recorded
// WebSocket with the model's event serializer and parser, as in
// examples/ai-functions/src/realtime/openai/server.ts.
export const realtimeCapabilityChecks = {
  'capabilities.realtime.conversation': {
    'turn-based-text-response': {
      expected:
        'One response-create on the Realtime API produces one completed text turn.',
      sources: [
        'examples/ai-functions/src/realtime/openai/server.ts',
        'packages/openai/src/realtime/openai-realtime-model.ts',
      ],
      run: async ({ openai, modelId, webSocket, sentFrames }, record) => {
        const model = openai.experimental_realtime(modelId, {
          api: 'realtime',
        });
        const options = { intent: 'conversation' } as const;
        const { url, headers, protocols } =
          await model.getServerWebSocketConfig(options);
        const socket = await openRealtimeSocket({
          webSocket,
          url,
          headers,
          protocols,
        });
        const events: string[] = [];
        let text = '';
        try {
          for (;;) {
            const event = model.parseServerEvent(await socket.next());
            events.push(event.type);
            if (event.type === 'session-created') {
              socket.send(
                await model.serializeClientEvent(
                  {
                    type: 'session-update',
                    config: {
                      outputModalities: ['text'],
                      instructions: 'Reply with OK only.',
                    },
                  },
                  options,
                ),
              );
            } else if (event.type === 'session-updated') {
              socket.send(
                await model.serializeClientEvent(
                  {
                    type: 'conversation-item-create',
                    item: {
                      type: 'text-message',
                      role: 'user',
                      text: 'Reply with OK only.',
                    },
                  },
                  options,
                ),
              );
              socket.send(
                await model.serializeClientEvent(
                  {
                    type: 'response-create',
                    options: { modalities: ['text'] },
                  },
                  options,
                ),
              );
            } else if (event.type === 'text-delta') {
              text += event.delta;
            } else if (event.type === 'response-done') {
              break;
            } else if (event.type === 'error') {
              throw new Error(event.message);
            }
          }
        } finally {
          socket.close();
        }
        await record({ type: 'model-output', output: { text } });

        return {
          requestChecks: {
            'Session update sent':
              at(sentFrames[0], 'type') === 'session.update',
          },
          behaviorChecks: {
            'Session created': events.includes('session-created'),
            'Text response completed':
              /ok/i.test(text) && events.includes('response-done'),
          },
          observation: { events, text },
        };
      },
    },
    'continuous-live-session': {
      expected:
        'Continuous conversation would need live microphone audio and turn-taking observation.',
      sources: [
        'examples/ai-functions/src/realtime/openai/README.md',
        'packages/openai/src/live/openai-realtime-model-live.ts',
      ],
      manual: true,
      run: async () => {
        return {
          requestChecks: {},
          behaviorChecks: {},
          observation:
            'Continuous turn-taking needs streamed microphone audio and listening review; it is not observable from a text-only Node session.',
        };
      },
    },
  },
  'capabilities.realtime.transports': {
    'websocket-realtime-api': {
      expected: 'A Realtime API WebSocket session completes a text turn.',
      sources: [
        'examples/ai-functions/src/realtime/openai/server.ts',
        'packages/openai/src/realtime/openai-realtime-model.ts',
      ],
      run: async ({ openai, modelId, webSocket, sentFrames }, record) => {
        const model = openai.experimental_realtime(modelId, {
          api: 'realtime',
        });
        const options = { intent: 'conversation' } as const;
        const { url, headers, protocols } =
          await model.getServerWebSocketConfig(options);
        const socket = await openRealtimeSocket({
          webSocket,
          url,
          headers,
          protocols,
        });
        const events: string[] = [];
        let text = '';
        try {
          for (;;) {
            const event = model.parseServerEvent(await socket.next());
            events.push(event.type);
            if (event.type === 'session-created') {
              socket.send(
                await model.serializeClientEvent(
                  {
                    type: 'session-update',
                    config: {
                      outputModalities: ['text'],
                      instructions: 'Reply with OK only.',
                    },
                  },
                  options,
                ),
              );
            } else if (event.type === 'session-updated') {
              socket.send(
                await model.serializeClientEvent(
                  {
                    type: 'conversation-item-create',
                    item: {
                      type: 'text-message',
                      role: 'user',
                      text: 'Reply with OK only.',
                    },
                  },
                  options,
                ),
              );
              socket.send(
                await model.serializeClientEvent(
                  {
                    type: 'response-create',
                    options: { modalities: ['text'] },
                  },
                  options,
                ),
              );
            } else if (event.type === 'text-delta') {
              text += event.delta;
            } else if (event.type === 'response-done') {
              break;
            } else if (event.type === 'error') {
              throw new Error(event.message);
            }
          }
        } finally {
          socket.close();
        }
        await record({ type: 'model-output', output: { text } });

        return {
          requestChecks: {
            'Session update sent':
              at(sentFrames[0], 'type') === 'session.update',
          },
          behaviorChecks: {
            'Session created': events.includes('session-created'),
            'Text response completed':
              /ok/i.test(text) && events.includes('response-done'),
          },
          observation: { events, text },
        };
      },
    },
    'websocket-live-api': {
      expected: 'A Live API WebSocket session starts and closes.',
      sources: [
        'examples/ai-functions/src/realtime/openai/README.md',
        'packages/openai/src/live/openai-realtime-model-live.ts',
        'packages/openai/src/live/openai-live-event-mapper.ts',
      ],
      run: async ({ openai, modelId, webSocket, sentFrames }, record) => {
        const model = openai.experimental_realtime(modelId, { api: 'live' });
        const options = { intent: 'conversation' } as const;
        const { url, headers } = await model.getServerWebSocketConfig(options);
        const socket = await openRealtimeSocket({ webSocket, url, headers });
        const events: string[] = [];
        try {
          socket.send(
            await model.serializeClientEvent(
              {
                type: 'session-start',
                config: { instructions: 'Greet the user briefly.' },
              },
              options,
            ),
          );
          let closed = false;
          while (!closed) {
            // The Live parser can return several events for one frame.
            const parsed = model.parseServerEvent(await socket.next());
            for (const event of Array.isArray(parsed) ? parsed : [parsed]) {
              events.push(event.type);
              if (event.type === 'session-started') {
                socket.send(
                  await model.serializeClientEvent(
                    { type: 'session-close' },
                    options,
                  ),
                );
              } else if (event.type === 'session-closed') {
                closed = true;
              } else if (event.type === 'error') {
                throw new Error(event.message);
              }
            }
          }
        } finally {
          socket.close();
        }
        await record({
          type: 'model-output',
          output: { serverEvents: events },
        });

        return {
          requestChecks: {
            'Session start sent': at(sentFrames[0], 'type') === 'session.start',
          },
          behaviorChecks: {
            'Session started': events.includes('session-started'),
            'Session closed': events.includes('session-closed'),
          },
          observation: { events },
        };
      },
    },
    webrtc: {
      expected: 'A WebRTC transport would need a browser peer connection.',
      sources: [
        'examples/ai-functions/src/realtime/openai/README.md',
        'packages/openai/src/live/openai-realtime-model-live.ts',
      ],
      manual: true,
      run: async () => {
        return {
          requestChecks: {},
          behaviorChecks: {},
          observation:
            'WebRTC needs a browser peer connection and SDP offer; the audit runs in Node without a WebRTC stack. Use the examples/ai-e2e-next realtime page.',
        };
      },
    },
  },
  'capabilities.realtime.connections': {
    'server-websocket-realtime-api': {
      expected:
        'A server-side WebSocket to the Realtime API completes a text turn.',
      sources: [
        'examples/ai-functions/src/realtime/openai/server.ts',
        'packages/openai/src/realtime/openai-realtime-model.ts',
      ],
      run: async ({ openai, modelId, webSocket, sentFrames }, record) => {
        const model = openai.experimental_realtime(modelId, {
          api: 'realtime',
        });
        const options = { intent: 'conversation' } as const;
        const { url, headers, protocols } =
          await model.getServerWebSocketConfig(options);
        const socket = await openRealtimeSocket({
          webSocket,
          url,
          headers,
          protocols,
        });
        const events: string[] = [];
        let text = '';
        try {
          for (;;) {
            const event = model.parseServerEvent(await socket.next());
            events.push(event.type);
            if (event.type === 'session-created') {
              socket.send(
                await model.serializeClientEvent(
                  {
                    type: 'session-update',
                    config: {
                      outputModalities: ['text'],
                      instructions: 'Reply with OK only.',
                    },
                  },
                  options,
                ),
              );
            } else if (event.type === 'session-updated') {
              socket.send(
                await model.serializeClientEvent(
                  {
                    type: 'conversation-item-create',
                    item: {
                      type: 'text-message',
                      role: 'user',
                      text: 'Reply with OK only.',
                    },
                  },
                  options,
                ),
              );
              socket.send(
                await model.serializeClientEvent(
                  {
                    type: 'response-create',
                    options: { modalities: ['text'] },
                  },
                  options,
                ),
              );
            } else if (event.type === 'text-delta') {
              text += event.delta;
            } else if (event.type === 'response-done') {
              break;
            } else if (event.type === 'error') {
              throw new Error(event.message);
            }
          }
        } finally {
          socket.close();
        }
        await record({ type: 'model-output', output: { text } });

        return {
          requestChecks: {
            'Session update sent':
              at(sentFrames[0], 'type') === 'session.update',
          },
          behaviorChecks: {
            'Session created': events.includes('session-created'),
            'Text response completed':
              /ok/i.test(text) && events.includes('response-done'),
          },
          observation: { events, text },
        };
      },
    },
    'server-websocket-live-api': {
      expected:
        'A server-side WebSocket to the Live API starts and closes a session.',
      sources: [
        'examples/ai-functions/src/realtime/openai/README.md',
        'packages/openai/src/live/openai-realtime-model-live.ts',
        'packages/openai/src/live/openai-live-event-mapper.ts',
      ],
      run: async ({ openai, modelId, webSocket, sentFrames }, record) => {
        const model = openai.experimental_realtime(modelId, { api: 'live' });
        const options = { intent: 'conversation' } as const;
        const { url, headers } = await model.getServerWebSocketConfig(options);
        const socket = await openRealtimeSocket({ webSocket, url, headers });
        const events: string[] = [];
        try {
          socket.send(
            await model.serializeClientEvent(
              {
                type: 'session-start',
                config: { instructions: 'Greet the user briefly.' },
              },
              options,
            ),
          );
          let closed = false;
          while (!closed) {
            // The Live parser can return several events for one frame.
            const parsed = model.parseServerEvent(await socket.next());
            for (const event of Array.isArray(parsed) ? parsed : [parsed]) {
              events.push(event.type);
              if (event.type === 'session-started') {
                socket.send(
                  await model.serializeClientEvent(
                    { type: 'session-close' },
                    options,
                  ),
                );
              } else if (event.type === 'session-closed') {
                closed = true;
              } else if (event.type === 'error') {
                throw new Error(event.message);
              }
            }
          }
        } finally {
          socket.close();
        }
        await record({
          type: 'model-output',
          output: { serverEvents: events },
        });

        return {
          requestChecks: {
            'Session start sent': at(sentFrames[0], 'type') === 'session.start',
          },
          behaviorChecks: {
            'Session started': events.includes('session-started'),
            'Session closed': events.includes('session-closed'),
          },
          observation: { events },
        };
      },
    },
    'client-secret-websocket': {
      expected:
        'A client secret is minted and a WebSocket authenticated with it completes a text turn.',
      sources: [
        'packages/openai/src/realtime/openai-realtime-model.ts',
        'packages/ai/src/realtime/browser-realtime-transport.ts',
      ],
      run: async (
        { openai, modelId, webSocket, requests, sentFrames },
        record,
      ) => {
        const model = openai.experimental_realtime(modelId, {
          api: 'realtime',
        });
        const options = { intent: 'conversation' } as const;
        const secret = await model.doCreateClientSecret({
          sessionConfig: {
            outputModalities: ['text'],
            instructions: 'Reply with OK only.',
          },
        });
        const { url, protocols } = model.getWebSocketConfig({
          token: secret.token,
          url: secret.url,
        });
        const socket = await openRealtimeSocket({ webSocket, url, protocols });
        const events: string[] = [];
        let text = '';
        try {
          for (;;) {
            const event = model.parseServerEvent(await socket.next());
            events.push(event.type);
            if (event.type === 'session-created') {
              socket.send(
                await model.serializeClientEvent(
                  {
                    type: 'conversation-item-create',
                    item: {
                      type: 'text-message',
                      role: 'user',
                      text: 'Reply with OK only.',
                    },
                  },
                  options,
                ),
              );
              socket.send(
                await model.serializeClientEvent(
                  {
                    type: 'response-create',
                    options: { modalities: ['text'] },
                  },
                  options,
                ),
              );
            } else if (event.type === 'text-delta') {
              text += event.delta;
            } else if (event.type === 'response-done') {
              break;
            } else if (event.type === 'error') {
              throw new Error(event.message);
            }
          }
        } finally {
          socket.close();
        }
        await record({ type: 'model-output', output: { text } });

        return {
          requestChecks: {
            'Client secret requested for this model':
              at(requests[0], 'session.model') === modelId,
            'Response requested': sentFrames.some(
              frame => at(frame, 'type') === 'response.create',
            ),
          },
          behaviorChecks: {
            'Session created with the client secret':
              events.includes('session-created'),
            'Text response completed': /ok/i.test(text),
          },
          observation: { events, text },
        };
      },
    },
    webrtc: {
      expected: 'A WebRTC connection would need a browser peer connection.',
      sources: [
        'examples/ai-functions/src/realtime/openai/README.md',
        'packages/openai/src/live/openai-realtime-model-live.ts',
      ],
      manual: true,
      run: async () => {
        return {
          requestChecks: {},
          behaviorChecks: {},
          observation:
            'WebRTC needs a browser peer connection and SDP offer; the audit runs in Node without a WebRTC stack. Use the examples/ai-e2e-next realtime page.',
        };
      },
    },
  },
  'requestConfig.realtime.api': {
    'realtime-api': {
      expected:
        "The model serves a session through the SDK's Realtime API protocol.",
      sources: [
        'examples/ai-functions/src/realtime/openai/server.ts',
        'packages/openai/src/realtime/openai-realtime-model.ts',
        'packages/openai/src/openai-model-catalog.ts',
      ],
      run: async ({ openai, modelId, webSocket, sentFrames }, record) => {
        const model = openai.experimental_realtime(modelId, {
          api: 'realtime',
        });
        const options = { intent: 'conversation' } as const;
        const { url, headers, protocols } =
          await model.getServerWebSocketConfig(options);
        const socket = await openRealtimeSocket({
          webSocket,
          url,
          headers,
          protocols,
        });
        const events: string[] = [];
        let text = '';
        try {
          for (;;) {
            const event = model.parseServerEvent(await socket.next());
            events.push(event.type);
            if (event.type === 'session-created') {
              socket.send(
                await model.serializeClientEvent(
                  {
                    type: 'session-update',
                    config: {
                      outputModalities: ['text'],
                      instructions: 'Reply with OK only.',
                    },
                  },
                  options,
                ),
              );
            } else if (event.type === 'session-updated') {
              socket.send(
                await model.serializeClientEvent(
                  {
                    type: 'conversation-item-create',
                    item: {
                      type: 'text-message',
                      role: 'user',
                      text: 'Reply with OK only.',
                    },
                  },
                  options,
                ),
              );
              socket.send(
                await model.serializeClientEvent(
                  {
                    type: 'response-create',
                    options: { modalities: ['text'] },
                  },
                  options,
                ),
              );
            } else if (event.type === 'text-delta') {
              text += event.delta;
            } else if (event.type === 'response-done') {
              break;
            } else if (event.type === 'error') {
              throw new Error(event.message);
            }
          }
        } finally {
          socket.close();
        }
        await record({ type: 'model-output', output: { text } });

        return {
          requestChecks: {
            'Session update sent':
              at(sentFrames[0], 'type') === 'session.update',
          },
          behaviorChecks: {
            'Session created': events.includes('session-created'),
            'Text response completed':
              /ok/i.test(text) && events.includes('response-done'),
          },
          observation: { events, text },
        };
      },
    },
    'live-api': {
      expected:
        "The model serves a session through the SDK's Live API protocol.",
      sources: [
        'examples/ai-functions/src/realtime/openai/README.md',
        'packages/openai/src/live/openai-realtime-model-live.ts',
        'packages/openai/src/openai-model-catalog.ts',
      ],
      run: async ({ openai, modelId, webSocket, sentFrames }, record) => {
        const model = openai.experimental_realtime(modelId, { api: 'live' });
        const options = { intent: 'conversation' } as const;
        const { url, headers } = await model.getServerWebSocketConfig(options);
        const socket = await openRealtimeSocket({ webSocket, url, headers });
        const events: string[] = [];
        try {
          socket.send(
            await model.serializeClientEvent(
              {
                type: 'session-start',
                config: { instructions: 'Greet the user briefly.' },
              },
              options,
            ),
          );
          let closed = false;
          while (!closed) {
            // The Live parser can return several events for one frame.
            const parsed = model.parseServerEvent(await socket.next());
            for (const event of Array.isArray(parsed) ? parsed : [parsed]) {
              events.push(event.type);
              if (event.type === 'session-started') {
                socket.send(
                  await model.serializeClientEvent(
                    { type: 'session-close' },
                    options,
                  ),
                );
              } else if (event.type === 'session-closed') {
                closed = true;
              } else if (event.type === 'error') {
                throw new Error(event.message);
              }
            }
          }
        } finally {
          socket.close();
        }
        await record({
          type: 'model-output',
          output: { serverEvents: events },
        });

        return {
          requestChecks: {
            'Session start sent': at(sentFrames[0], 'type') === 'session.start',
          },
          behaviorChecks: {
            'Session started': events.includes('session-started'),
            'Session closed': events.includes('session-closed'),
          },
          observation: { events },
        };
      },
    },
  },
  'requestConfig.realtime.startup': {
    'session-update': {
      expected:
        'A session-update startup is acknowledged with session-updated on the Realtime API.',
      sources: [
        'examples/ai-functions/src/realtime/openai/server.ts',
        'packages/openai/src/realtime/openai-realtime-model.ts',
      ],
      run: async ({ openai, modelId, webSocket, sentFrames }, record) => {
        const model = openai.experimental_realtime(modelId, {
          api: 'realtime',
        });
        const options = { intent: 'conversation' } as const;
        const { url, headers, protocols } =
          await model.getServerWebSocketConfig(options);
        const socket = await openRealtimeSocket({
          webSocket,
          url,
          headers,
          protocols,
        });
        const events: string[] = [];
        let text = '';
        try {
          for (;;) {
            const event = model.parseServerEvent(await socket.next());
            events.push(event.type);
            if (event.type === 'session-created') {
              socket.send(
                await model.serializeClientEvent(
                  {
                    type: 'session-update',
                    config: {
                      outputModalities: ['text'],
                      instructions: 'Reply with OK only.',
                    },
                  },
                  options,
                ),
              );
            } else if (event.type === 'session-updated') {
              socket.send(
                await model.serializeClientEvent(
                  {
                    type: 'conversation-item-create',
                    item: {
                      type: 'text-message',
                      role: 'user',
                      text: 'Reply with OK only.',
                    },
                  },
                  options,
                ),
              );
              socket.send(
                await model.serializeClientEvent(
                  {
                    type: 'response-create',
                    options: { modalities: ['text'] },
                  },
                  options,
                ),
              );
            } else if (event.type === 'text-delta') {
              text += event.delta;
            } else if (event.type === 'response-done') {
              break;
            } else if (event.type === 'error') {
              throw new Error(event.message);
            }
          }
        } finally {
          socket.close();
        }
        await record({ type: 'model-output', output: { text } });

        return {
          requestChecks: {
            'Session update sent':
              at(sentFrames[0], 'type') === 'session.update',
          },
          behaviorChecks: {
            'Session update acknowledged': events.includes('session-updated'),
          },
          observation: { events, text },
        };
      },
    },
    'session-start': {
      expected:
        'A session-start startup is acknowledged with session-started on the Live API.',
      sources: [
        'packages/openai/src/live/openai-realtime-model-live.ts',
        'packages/openai/src/live/openai-live-event-mapper.ts',
      ],
      run: async ({ openai, modelId, webSocket, sentFrames }, record) => {
        const model = openai.experimental_realtime(modelId, { api: 'live' });
        const options = { intent: 'conversation' } as const;
        const { url, headers } = await model.getServerWebSocketConfig(options);
        const socket = await openRealtimeSocket({ webSocket, url, headers });
        const events: string[] = [];
        try {
          socket.send(
            await model.serializeClientEvent(
              {
                type: 'session-start',
                config: { instructions: 'Greet the user briefly.' },
              },
              options,
            ),
          );
          let closed = false;
          while (!closed) {
            // The Live parser can return several events for one frame.
            const parsed = model.parseServerEvent(await socket.next());
            for (const event of Array.isArray(parsed) ? parsed : [parsed]) {
              events.push(event.type);
              if (event.type === 'session-started') {
                socket.send(
                  await model.serializeClientEvent(
                    { type: 'session-close' },
                    options,
                  ),
                );
              } else if (event.type === 'session-closed') {
                closed = true;
              } else if (event.type === 'error') {
                throw new Error(event.message);
              }
            }
          }
        } finally {
          socket.close();
        }
        await record({
          type: 'model-output',
          output: { serverEvents: events },
        });

        return {
          requestChecks: {
            'Session start sent': at(sentFrames[0], 'type') === 'session.start',
          },
          behaviorChecks: {
            'Session start acknowledged': events.includes('session-started'),
          },
          observation: { events },
        };
      },
    },
  },
  'requestConfig.realtime.finalization': {
    'session-close': {
      expected:
        'A session-close command is answered with session-closed on the Live API.',
      sources: [
        'packages/openai/src/live/openai-realtime-model-live.ts',
        'packages/openai/src/live/openai-live-event-mapper.ts',
      ],
      run: async ({ openai, modelId, webSocket, sentFrames }, record) => {
        const model = openai.experimental_realtime(modelId, { api: 'live' });
        const options = { intent: 'conversation' } as const;
        const { url, headers } = await model.getServerWebSocketConfig(options);
        const socket = await openRealtimeSocket({ webSocket, url, headers });
        const events: string[] = [];
        try {
          socket.send(
            await model.serializeClientEvent(
              {
                type: 'session-start',
                config: { instructions: 'Greet the user briefly.' },
              },
              options,
            ),
          );
          let closed = false;
          while (!closed) {
            // The Live parser can return several events for one frame.
            const parsed = model.parseServerEvent(await socket.next());
            for (const event of Array.isArray(parsed) ? parsed : [parsed]) {
              events.push(event.type);
              if (event.type === 'session-started') {
                socket.send(
                  await model.serializeClientEvent(
                    { type: 'session-close' },
                    options,
                  ),
                );
              } else if (event.type === 'session-closed') {
                closed = true;
              } else if (event.type === 'error') {
                throw new Error(event.message);
              }
            }
          }
        } finally {
          socket.close();
        }
        await record({
          type: 'model-output',
          output: { serverEvents: events },
        });

        return {
          requestChecks: {
            'Session close sent': sentFrames.some(
              frame => at(frame, 'type') === 'session.close',
            ),
          },
          behaviorChecks: {
            'Session closed by provider': events.includes('session-closed'),
          },
          observation: { events },
        };
      },
    },
    'transport-close': {
      expected:
        'A Realtime API turn completes and the client finalizes by closing the transport.',
      sources: [
        'examples/ai-functions/src/realtime/openai/server.ts',
        'packages/openai/src/realtime/openai-realtime-model.ts',
      ],
      note: 'Acceptance only: closing the socket is a client action with no provider acknowledgement to check.',
      run: async ({ openai, modelId, webSocket, sentFrames }, record) => {
        const model = openai.experimental_realtime(modelId, {
          api: 'realtime',
        });
        const options = { intent: 'conversation' } as const;
        const { url, headers, protocols } =
          await model.getServerWebSocketConfig(options);
        const socket = await openRealtimeSocket({
          webSocket,
          url,
          headers,
          protocols,
        });
        const events: string[] = [];
        let text = '';
        try {
          for (;;) {
            const event = model.parseServerEvent(await socket.next());
            events.push(event.type);
            if (event.type === 'session-created') {
              socket.send(
                await model.serializeClientEvent(
                  {
                    type: 'session-update',
                    config: {
                      outputModalities: ['text'],
                      instructions: 'Reply with OK only.',
                    },
                  },
                  options,
                ),
              );
            } else if (event.type === 'session-updated') {
              socket.send(
                await model.serializeClientEvent(
                  {
                    type: 'conversation-item-create',
                    item: {
                      type: 'text-message',
                      role: 'user',
                      text: 'Reply with OK only.',
                    },
                  },
                  options,
                ),
              );
              socket.send(
                await model.serializeClientEvent(
                  {
                    type: 'response-create',
                    options: { modalities: ['text'] },
                  },
                  options,
                ),
              );
            } else if (event.type === 'text-delta') {
              text += event.delta;
            } else if (event.type === 'response-done') {
              break;
            } else if (event.type === 'error') {
              throw new Error(event.message);
            }
          }
        } finally {
          socket.close();
        }
        await record({ type: 'model-output', output: { text } });

        return {
          requestChecks: {
            'Session update sent':
              at(sentFrames[0], 'type') === 'session.update',
          },
          behaviorChecks: {},
          observation: { events, text },
        };
      },
    },
  },
} satisfies Record<string, Record<string, CapabilityCase>>;
