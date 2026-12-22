import { describe, expect, it } from 'vitest';
import { createOpenAI } from '../index';

const model = createOpenAI().experimental_realtime('gpt-live-1');

describe('OpenAI Live server events', () => {
  it.each([
    [
      {
        type: 'session.started',
        session: { id: 'session-1', model: 'gpt-live-1' },
      },
      { type: 'session-started', sessionId: 'session-1' },
    ],
    [
      {
        type: 'session.closed',
        session: { id: 'session-1' },
        usage: { seconds: 12 },
        reason: 'close_requested',
      },
      {
        type: 'session-closed',
        sessionId: 'session-1',
        usage: { seconds: 12 },
        reason: 'close_requested',
      },
    ],
    [
      {
        type: 'session.closed',
        usage: { seconds: 0 },
        reason: 'connection_lost',
      },
      {
        type: 'session-closed',
        usage: { seconds: 0 },
        reason: 'connection_lost',
      },
    ],
    [
      {
        type: 'session.usage.updated',
        usage: { seconds: 12 },
        context_window: { usage_ratio: 0.42 },
      },
      {
        type: 'session-usage',
        usage: { seconds: 12 },
        contextWindowUsageRatio: 0.42,
      },
    ],
    [
      { type: 'session.output_audio.delta', delta: 'AAAA' },
      { type: 'audio-chunk', delta: 'AAAA' },
    ],
    [
      {
        type: 'session.input_transcript.delta',
        delta: ' hello',
        start_ms: 100,
        end_ms: 200,
      },
      {
        type: 'transcript-fragment',
        speaker: 'user',
        delta: ' hello',
        startMs: 100,
        endMs: 200,
      },
    ],
    [
      {
        type: 'session.output_transcript.delta',
        delta: 'Hi ',
        start_ms: 120,
        end_ms: 210,
      },
      {
        type: 'transcript-fragment',
        speaker: 'assistant',
        delta: 'Hi ',
        startMs: 120,
        endMs: 210,
      },
    ],
    [
      {
        type: 'session.delegation.created',
        offset_ms: 1000,
        delegation: {
          id: 'opaque-delegation',
          target: 'client',
          type: 'delegation',
        },
      },
      {
        type: 'delegation-created',
        delegationId: 'opaque-delegation',
        target: 'client',
        offsetMs: 1000,
      },
    ],
    [
      { type: 'session.input_audio.muted', client_event_id: 'mute-1' },
      {
        type: 'command-acknowledged',
        command: 'session.input_audio.mute',
        clientEventId: 'mute-1',
      },
    ],
    [
      { type: 'session.input_audio.unmuted' },
      { type: 'command-acknowledged', command: 'session.input_audio.unmute' },
    ],
    [
      {
        type: 'session.updated',
        session: { id: 'session-1' },
        client_event_id: 'update-1',
      },
      {
        type: 'command-acknowledged',
        command: 'session.update',
        clientEventId: 'update-1',
      },
    ],
    [
      {
        type: 'session.instructions.appended',
        client_event_id: 'append-1',
        start_ms: 10,
        end_ms: 20,
      },
      {
        type: 'command-acknowledged',
        command: 'session.instructions.append',
        clientEventId: 'append-1',
      },
    ],
    [
      { type: 'session.thinking.appended', start_ms: 10, end_ms: 20 },
      { type: 'command-acknowledged', command: 'session.thinking.append' },
    ],
    [
      { type: 'session.commentary.appended', start_ms: 10, end_ms: 20 },
      { type: 'command-acknowledged', command: 'session.commentary.append' },
    ],
    [
      {
        type: 'error',
        error: {
          message: 'Rejected',
          code: 'immutable_field_update',
          client_event_id: 'update-1',
        },
      },
      {
        type: 'error',
        message: 'Rejected',
        code: 'immutable_field_update',
        clientEventId: 'update-1',
      },
    ],
  ])('normalizes %j and retains the original event', (raw, expected) => {
    const parsed = model.parseServerEvent(raw);
    expect(parsed).toMatchObject([expected]);
    expect(parsed[0].raw).toBe(raw);
    expect(parsed[0]).not.toHaveProperty('itemId');
    expect(parsed[0]).not.toHaveProperty('responseId');
  });

  it('retains cumulative usage snapshots rather than summing updates', () => {
    for (const seconds of [1, 2, 2, 3]) {
      expect(
        model.parseServerEvent({
          type: 'session.usage.updated',
          usage: { seconds },
        }),
      ).toMatchObject([{ type: 'session-usage', usage: { seconds } }]);
    }
  });

  it.each([
    {
      type: 'session.usage.updated',
      usage: { seconds: 20, active_seconds: 14, paused_seconds: 6 },
      context_window: { usage_ratio: 0.1 },
    },
    {
      type: 'session.closed',
      reason: 'close_requested',
      usage: { seconds: 20, active_seconds: 14, paused_seconds: 6 },
    },
  ])('keeps the active and paused usage split on raw only: $type', raw => {
    const [event] = model.parseServerEvent(raw);
    expect(event).toMatchObject({ usage: { seconds: 20 }, raw });
    expect('usage' in event && event.usage).toEqual({ seconds: 20 });
  });

  it('maps gpt-live-1.2 WebSocket session frames as captured from OpenAI', () => {
    const session = {
      id: 'live_1',
      expires_at: 1797885224,
      model: 'gpt-live-1.2',
      instructions: 'Be concise.',
      audio: {
        output: { voice: 'marin' },
        format: { type: 'audio/pcm', rate: 24000 },
      },
      delegation: { type: 'client' },
      status: 'active',
      speech_eagerness: 'high',
      input: [],
    };
    expect(
      model.parseServerEvent({
        event_id: 'event_1',
        type: 'session.started',
        client_event_id: 'evt_start',
        session,
      }),
    ).toMatchObject([
      {
        type: 'session-started',
        sessionId: 'live_1',
        delegationMode: 'client',
      },
    ]);
    expect(
      model.parseServerEvent({
        event_id: 'event_2',
        type: 'session.closed',
        reason: 'close_requested',
        session,
        usage: { seconds: 18 },
        client_event_id: 'evt_close',
      }),
    ).toMatchObject([
      {
        type: 'session-closed',
        sessionId: 'live_1',
        usage: { seconds: 18 },
        reason: 'close_requested',
      },
    ]);
    expect(
      model.parseServerEvent({
        type: 'error',
        event_id: 'event_3',
        error: {
          type: 'invalid_request_error',
          code: 'invalid_value',
          message:
            "Invalid value: 'extreme'. Supported values are: 'low', 'medium', and 'high'.",
          param: 'session.speech_eagerness',
        },
      }),
    ).toMatchObject([{ type: 'error', code: 'invalid_value' }]);
  });

  it.each([null, undefined, 'rejected'])(
    'handles an error code of %s and keeps the raw value',
    code => {
      const raw = { type: 'error', error: { message: 'Rejected', code } };
      expect(model.parseServerEvent(raw)).toEqual([
        {
          type: 'error',
          message: 'Rejected',
          code: code ?? undefined,
          clientEventId: undefined,
          raw,
        },
      ]);
    },
  );

  it.each(['opaque-delegation', null, undefined])(
    'preserves response.event as custom with opaque ID %s',
    delegationId => {
      const event = {
        type: 'response.completed',
        response: { id: 'response-1', output: [], usage: { input_tokens: 10 } },
        additional: { future: true },
      };
      const raw = {
        type: 'response.event',
        delegation_id: delegationId,
        event,
      };
      const parsed = model.parseServerEvent(raw);
      expect(parsed).toEqual([
        {
          type: 'custom',
          rawType: 'response.event',
          raw,
        },
      ]);
      expect(parsed[0].raw).toBe(raw);
    },
  );

  it.each(['future.event', 'response.completed', 'response.output_text.delta'])(
    'preserves unknown %s events as custom',
    type => {
      const raw = { type, additional: true };
      expect(model.parseServerEvent(raw)).toEqual([
        {
          type: 'custom',
          rawType: type,
          raw,
        },
      ]);
    },
  );

  it.each([
    null,
    'not an event object',
    {},
    { type: 'session.started' },
    { type: 'session.started', session: { id: '' } },
    {
      type: 'session.closed',
      session: { id: 'session-1' },
      reason: 'close_requested',
    },
    { type: 'session.closed', usage: { seconds: 1 } },
    {
      type: 'session.closed',
      session: { id: 123 },
      usage: { seconds: 1 },
      reason: 'expired',
    },
    { type: 'session.usage.updated', usage: { seconds: -1 } },
    { type: 'session.usage.updated', usage: { seconds: '1' } },
    {
      type: 'session.usage.updated',
      usage: { seconds: 1 },
      context_window: { usage_ratio: '0.2' },
    },
    { type: 'session.output_audio.delta', delta: 123 },
    { type: 'session.input_transcript.delta', delta: 'hi' },
    {
      type: 'session.output_transcript.delta',
      delta: 'hi',
      start_ms: 20,
      end_ms: 10,
    },
    { type: 'session.delegation.created', delegation: {} },
    { type: 'session.updated' },
    { type: 'session.input_audio.muted', client_event_id: 123 },
    { type: 'session.instructions.appended', client_event_id: 'append-1' },
    { type: 'error', error: { message: 'bad', code: 42 } },
  ])(
    'reports invalid known events without signaling readiness or finalization: %j',
    raw => {
      const parsed = model.parseServerEvent(raw);
      expect(parsed).toMatchObject([
        {
          type: 'error',
          code: 'invalid_server_event',
        },
      ]);
      expect(parsed[0].raw).toBe(raw);
    },
  );

  it.each([
    [undefined, 'client'],
    [null, 'client'],
    [{ type: 'client' }, 'client'],
    [{ type: 'responses' }, 'provider'],
  ])(
    'preserves confirmed delegation mode %j as %s',
    (delegation, delegationMode) => {
      const raw = {
        type: 'session.started',
        session: { id: 'session-1', delegation },
      };
      for (const parse of [
        model.createServerEventParser(),
        (raw: unknown) => model.parseServerEvent(raw),
      ]) {
        expect(parse(raw)).toEqual([
          {
            type: 'session-started',
            sessionId: 'session-1',
            delegationMode,
            raw,
          },
        ]);
      }
    },
  );

  it('preserves delegation metadata without inventing response identity', () => {
    for (const responseId of [undefined, 'opaque-response']) {
      const raw = {
        type: 'session.delegation.created',
        delegation: {
          id: 'opaque-delegation',
          target: 'responses',
          response_id: responseId,
        },
      };
      expect(model.parseServerEvent(raw)).toEqual([
        {
          type: 'delegation-created',
          delegationId: 'opaque-delegation',
          target: 'provider',
          offsetMs: undefined,
          ...(responseId !== undefined ? { responseId } : {}),
          raw,
        },
      ]);
    }
  });

  it('returns fresh pure parsers and preserves unknown envelopes without normalization', () => {
    const first = model.createServerEventParser();
    const second = model.createServerEventParser();
    expect(first).not.toBe(second);
    for (const raw of [
      {
        type: 'response.event',
        event: { type: 'response.created', response: { id: 'response-1' } },
      },
      { type: 'response.event', event: null },
      { type: 'response.event' },
    ]) {
      for (const parse of [
        first,
        second,
        (raw: unknown) => model.parseServerEvent(raw),
      ]) {
        const parsed = parse(raw);
        expect(parsed).toEqual([
          { type: 'custom', rawType: 'response.event', raw },
        ]);
        expect(parsed[0].raw).toBe(raw);
      }
    }
  });
});
