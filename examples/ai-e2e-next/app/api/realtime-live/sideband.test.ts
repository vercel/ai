import { createOpenAI } from '@ai-sdk/openai';
import { secureJsonParse } from '@ai-sdk/provider-utils';
import { once } from 'node:events';
import { expect, it, vi } from 'vitest';
import { WebSocketServer } from 'ws';
import { answerDelegation } from './answer-delegation';
import { attachSideband } from './sideband';

vi.mock('./answer-delegation', () => ({
  answerDelegation: vi.fn().mockResolvedValue('It is noon.'),
}));

it('answers a replayed delegation once on the attached session and closes with Live', async () => {
  const server = new WebSocketServer({ host: '127.0.0.1', port: 0 });
  try {
    await once(server, 'listening');
    const address = server.address();
    if (typeof address !== 'object' || !address)
      throw new Error('Missing address');
    const provider = createOpenAI({
      baseURL: `http://127.0.0.1:${address.port}/v1`,
      apiKey: 'test',
    });
    const connected = once(server, 'connection');
    await attachSideband(
      provider.experimental_realtime('gpt-live-1.1'),
      'live_123',
      new AbortController().signal,
    );
    const [socket, request] = await connected;
    expect(request.url).toBe('/v1/live/sessions/live_123/attach');
    const reply = once(socket, 'message');
    socket.send(
      JSON.stringify({
        type: 'session.input_transcript.delta',
        delta: 'What time is it?',
        start_ms: 0,
        end_ms: 800,
      }),
    );
    const delegation = JSON.stringify({
      type: 'session.delegation.created',
      delegation: { id: 'item_123', target: 'client' },
    });
    socket.send(delegation);
    socket.send(delegation);
    const [data] = await reply;
    expect(secureJsonParse(data.toString())).toEqual({
      type: 'session.commentary.append',
      delegation_id: 'item_123',
      content: 'It is noon.',
    });
    const closed = once(socket, 'close');
    socket.send(
      JSON.stringify({
        type: 'session.closed',
        usage: { seconds: 5 },
        reason: 'close_requested',
      }),
    );
    await closed;
    expect(answerDelegation).toHaveBeenCalledTimes(1);
    expect(answerDelegation).toHaveBeenCalledWith(
      '\nuser: What time is it?',
      expect.any(AbortSignal),
    );
    expect(vi.mocked(answerDelegation).mock.calls[0][1].aborted).toBe(true);
  } finally {
    for (const socket of server.clients) socket.terminate();
    server.close();
  }
});
