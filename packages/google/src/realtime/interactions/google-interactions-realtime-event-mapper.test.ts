import { describe, expect, it } from 'vitest';
import {
  GoogleInteractionsRealtimeParser,
  GoogleInteractionsRealtimeSerializer,
  buildGoogleInteractionsRealtimeCreate,
} from './google-interactions-realtime-event-mapper';

const tool = {
  type: 'function' as const,
  name: 'get_weather',
  description: 'Get the weather.',
  parameters: {
    type: 'object' as const,
    properties: { location: { type: 'string' as const } },
    required: ['location'],
  },
};

function started(
  conversation: 'continuous' | 'turn-based' = 'turn-based',
  config: Parameters<GoogleInteractionsRealtimeSerializer['serialize']>[0] = {
    type: 'session-update',
    config: {},
  },
) {
  const serializer = new GoogleInteractionsRealtimeSerializer(
    'test-model',
    conversation,
  );
  serializer.serialize(config);
  return serializer;
}

describe('GoogleInteractionsRealtimeSerializer', () => {
  describe('session-update', () => {
    it('creates the interaction with store false and the model path', () => {
      const serializer = new GoogleInteractionsRealtimeSerializer(
        'test-model',
        'turn-based',
      );
      expect(
        serializer.serialize({ type: 'session-update', config: {} }),
      ).toStrictEqual({
        event_type: 'interaction.create',
        model: 'test-model',
        store: false,
      });
    });

    it('maps instructions, voice, language, tools, search, thinking and audio settings', () => {
      const serializer = new GoogleInteractionsRealtimeSerializer(
        'test-model',
        'turn-based',
      );
      expect(
        serializer.serialize({
          type: 'session-update',
          config: {
            instructions: 'Be brief.',
            voice: 'Kore',
            tools: [tool],
            turnDetection: { type: 'disabled' },
            inputAudioFormat: { type: 'audio/pcm', rate: 24000 },
            outputAudioFormat: { type: 'audio/pcm', rate: 24000 },
            providerOptions: {
              google: {
                language: 'en-US',
                googleSearch: true,
                thinkingConfig: { thinkingLevel: 'minimal' },
              },
            },
          },
        }),
      ).toStrictEqual({
        event_type: 'interaction.create',
        model: 'test-model',
        store: false,
        system_instruction: 'Be brief.',
        tools: [
          {
            type: 'function',
            name: 'get_weather',
            description: 'Get the weather.',
            parameters: tool.parameters,
          },
          { type: 'google_search' },
        ],
        generation_config: {
          speech_config: [{ voice: 'Kore', language: 'en-US' }],
          thinking_level: 'minimal',
          audio_config: {
            vad_mode: 'manual',
            input_stream: 'audio/pcm;rate=24000',
          },
        },
      });
    });

    it('treats null turn detection as manual and omits automatic detection', () => {
      expect(
        buildGoogleInteractionsRealtimeCreate(
          { turnDetection: null },
          'm',
          'turn-based',
        ),
      ).toMatchObject({
        generation_config: { audio_config: { vad_mode: 'manual' } },
      });
      expect(
        buildGoogleInteractionsRealtimeCreate(
          { turnDetection: { type: 'server-vad' } },
          'm',
          'turn-based',
        ),
      ).not.toHaveProperty('generation_config');
    });

    it('passes the model ID through unchanged', () => {
      expect(
        buildGoogleInteractionsRealtimeCreate({}, 'models/m', 'turn-based'),
      ).toMatchObject({ model: 'models/m' });
    });

    it('maps automatic turn detection tuning in turn-based conversations', () => {
      expect(
        buildGoogleInteractionsRealtimeCreate(
          {
            turnDetection: {
              type: 'server-vad',
              silenceDurationMs: 500,
              prefixPaddingMs: 300,
            },
          },
          'm',
          'turn-based',
        ),
      ).toMatchObject({
        generation_config: {
          audio_config: { silence_duration_ms: 500, prefix_padding_ms: 300 },
        },
      });
    });

    it('rejects turn detection tuning in continuous conversations', () => {
      expect(() =>
        buildGoogleInteractionsRealtimeCreate(
          { turnDetection: { type: 'server-vad', silenceDurationMs: 500 } },
          'm',
          'continuous',
        ),
      ).toThrow(/turn detection tuning/);
    });

    it('omits the input stream when no rate is set', () => {
      expect(
        buildGoogleInteractionsRealtimeCreate(
          { inputAudioFormat: { type: 'audio/pcm' } },
          'm',
          'turn-based',
        ),
      ).not.toHaveProperty('generation_config');
    });

    it.each([
      [{ inputAudioFormat: { type: 'audio/pcmu' } }, /input audio format/],
      [
        { outputAudioFormat: { type: 'audio/pcm', rate: 16000 } },
        /output audio format/,
      ],
    ])('rejects unsupported audio formats %#', (config, message) => {
      expect(() =>
        buildGoogleInteractionsRealtimeCreate(config, 'm', 'turn-based'),
      ).toThrow(message);
    });

    it('rejects unknown thinking levels', () => {
      expect(() =>
        buildGoogleInteractionsRealtimeCreate(
          {
            providerOptions: {
              google: { thinkingConfig: { thinkingLevel: 'max' } },
            },
          },
          'm',
          'turn-based',
        ),
      ).toThrow(/thinking level/);
    });

    it('rejects manual turn detection in continuous conversations', () => {
      expect(() =>
        buildGoogleInteractionsRealtimeCreate(
          { turnDetection: { type: 'disabled' } },
          'm',
          'continuous',
        ),
      ).toThrow(/manual turn detection/);
    });

    it('updates instructions and tools mid-session', () => {
      const serializer = started('turn-based', {
        type: 'session-update',
        config: { instructions: 'A', voice: 'Kore', tools: [tool] },
      });
      expect(
        serializer.serialize({
          type: 'session-update',
          config: { instructions: 'B', voice: 'Kore' },
        }),
      ).toStrictEqual({
        event_type: 'interaction.update',
        system_instruction: 'B',
      });
      expect(
        serializer.serialize({
          type: 'session-update',
          config: {
            tools: [],
            providerOptions: { google: { googleSearch: true } },
          },
        }),
      ).toStrictEqual({
        event_type: 'interaction.update',
        tools: [{ type: 'google_search' }],
      });
    });

    it('sends the current tools when only Google Search changes', () => {
      const serializer = started('turn-based', {
        type: 'session-update',
        config: { tools: [tool] },
      });
      expect(
        serializer.serialize({
          type: 'session-update',
          config: { providerOptions: { google: { googleSearch: true } } },
        }),
      ).toMatchObject({
        event_type: 'interaction.update',
        tools: [{ name: 'get_weather' }, { type: 'google_search' }],
      });
    });

    it('returns null for an update without changes', () => {
      expect(
        started().serialize({ type: 'session-update', config: {} }),
      ).toBeNull();
    });

    it.each([
      [{ voice: 'Puck' }, /voice/],
      [{ turnDetection: { type: 'disabled' as const } }, /turnDetection/],
      [
        { providerOptions: { google: { language: 'en-GB' } } },
        /providerOptions\.google\.language/,
      ],
    ])('rejects other mid-session changes %#', (config, message) => {
      expect(() =>
        started().serialize({ type: 'session-update', config }),
      ).toThrow(message);
    });

    it('updates only custom function tools in continuous conversations', () => {
      const serializer = started('continuous', {
        type: 'session-update',
        config: {
          instructions: 'A',
          providerOptions: { google: { googleSearch: true } },
        },
      });
      expect(
        serializer.serialize({
          type: 'session-update',
          config: { instructions: 'A', tools: [tool] },
        }),
      ).toStrictEqual({
        event_type: 'interaction.update',
        tools: [
          {
            type: 'function',
            name: 'get_weather',
            description: 'Get the weather.',
            parameters: tool.parameters,
          },
        ],
      });
    });

    it.each([
      [{ instructions: 'B' }, /instructions; only custom function tools/],
      [
        { providerOptions: { google: { googleSearch: true } } },
        /providerOptions\.google\.googleSearch; only custom function tools/,
      ],
    ])(
      'rejects other mid-session changes in continuous conversations %#',
      (config, message) => {
        expect(() =>
          started('continuous').serialize({ type: 'session-update', config }),
        ).toThrow(message);
      },
    );
  });

  it.each(['turn-based', 'continuous'] as const)(
    'maps audio and video input (%s)',
    conversation => {
      const serializer = started(conversation);
      expect(
        serializer.serialize({ type: 'input-audio-append', audio: 'AA==' }),
      ).toStrictEqual({ event_type: 'input.audio.append', data: 'AA==' });
      expect(
        serializer.serialize({
          type: 'input-video-append',
          frame: 'jpeg',
          mediaType: 'image/jpeg',
          eventId: 'frame-1',
        }),
      ).toStrictEqual({
        event_type: 'input.video.append',
        mime_type: 'image/jpeg',
        data: 'jpeg',
      });
    },
  );

  it('brackets manual turns with activity start and end', () => {
    const serializer = started('turn-based', {
      type: 'session-update',
      config: { turnDetection: { type: 'disabled' } },
    });
    expect(serializer.serialize({ type: 'input-audio-clear' })).toStrictEqual({
      event_type: 'input.audio.activity_start',
    });
    expect(
      serializer.serialize({ type: 'input-audio-append', audio: 'AA==' }),
    ).toStrictEqual({ event_type: 'input.audio.append', data: 'AA==' });
    expect(serializer.serialize({ type: 'input-audio-commit' })).toStrictEqual({
      event_type: 'input.audio.activity_end',
    });
  });

  it.each(['turn-based', 'continuous'] as const)(
    'drops turn commands under automatic turn detection (%s)',
    conversation => {
      const serializer = started(conversation);
      for (const type of [
        'input-audio-commit',
        'input-audio-clear',
        'response-create',
        'response-cancel',
      ] as const) {
        expect(serializer.serialize({ type })).toBeNull();
      }
      expect(
        serializer.serialize({
          type: 'conversation-item-truncate',
          itemId: 'i',
          contentIndex: 0,
          audioEndMs: 10,
        }),
      ).toBeNull();
    },
  );

  it('sends text turns in turn-based conversations', () => {
    expect(
      started().serialize({
        type: 'conversation-item-create',
        item: { type: 'text-message', role: 'user', text: 'Hi' },
      }),
    ).toStrictEqual({
      event_type: 'input',
      content: [{ type: 'text', text: 'Hi' }],
    });
  });

  it('rejects text turns in continuous conversations', () => {
    expect(() =>
      started('continuous').serialize({
        type: 'conversation-item-create',
        item: { type: 'text-message', role: 'user', text: 'Hi' },
      }),
    ).toThrow(/text input/);
  });

  it.each(['turn-based', 'continuous'] as const)(
    'rejects audio message items (%s)',
    conversation => {
      expect(() =>
        started(conversation).serialize({
          type: 'conversation-item-create',
          item: { type: 'audio-message', role: 'user', audio: 'AA==' },
        }),
      ).toThrow(/audio message/);
    },
  );

  it.each([
    ['{"temperature":"66F"}', { temperature: '66F' }],
    ['sunny', { output: 'sunny' }],
    ['[1,2]', { output: [1, 2] }],
    ['42', { output: 42 }],
  ])(
    'serializes function output %s as a function result',
    async (output, result) => {
      await expect(
        started().serialize({
          type: 'conversation-item-create',
          item: {
            type: 'function-call-output',
            callId: 'call-1',
            name: 'get_weather',
            output,
          },
        }),
      ).resolves.toStrictEqual({
        event_type: 'function_result',
        call_id: 'call-1',
        name: 'get_weather',
        is_error: false,
        result,
      });
    },
  );

  it('omits the function name when the output has none', async () => {
    await expect(
      started('continuous').serialize({
        type: 'conversation-item-create',
        item: { type: 'function-call-output', callId: 'call-1', output: '{}' },
      }),
    ).resolves.toStrictEqual({
      event_type: 'function_result',
      call_id: 'call-1',
      is_error: false,
      result: {},
    });
  });

  it('uses the function name from the matching call when the output has none', async () => {
    const callNames = new Map([['call-1', 'get_weather']]);
    const serializer = new GoogleInteractionsRealtimeSerializer(
      'test-model',
      'turn-based',
      callNames,
    );
    await expect(
      serializer.serialize({
        type: 'conversation-item-create',
        item: { type: 'function-call-output', callId: 'call-1', output: '{}' },
      }),
    ).resolves.toMatchObject({ call_id: 'call-1', name: 'get_weather' });
  });

  it.each(['turn-based', 'continuous'] as const)(
    'completes the interaction on session-close (%s)',
    conversation => {
      expect(
        started(conversation).serialize({ type: 'session-close' }),
      ).toStrictEqual({ event_type: 'interaction.complete' });
    },
  );

  it.each([
    { type: 'session-start', config: {} },
    { type: 'input-audio-mute' },
    { type: 'input-audio-unmute' },
    { type: 'context-append', content: 'x', delegationId: null },
  ] as const)('rejects $type', event => {
    expect(() => started().serialize(event)).toThrow(
      `Gemini Live Interactions API client event: ${event.type}`,
    );
  });
});

describe('GoogleInteractionsRealtimeParser', () => {
  it.each([
    { event_type: 'interaction.created', interaction_id: 'int-1' },
    {
      event_type: 'interaction.created',
      interaction: { id: 'int-1', status: 'in_progress' },
    },
    { event_type: 'interaction.connected', interaction_id: 'int-1' },
  ])('maps $event_type to session-created and session-started', raw => {
    expect(
      new GoogleInteractionsRealtimeParser('turn-based').parse(raw),
    ).toStrictEqual([
      { type: 'session-created', sessionId: 'int-1', raw },
      { type: 'session-started', sessionId: 'int-1', raw },
    ]);
  });

  it('maps interaction.connected without an ID to session-created', () => {
    const raw = { event_type: 'interaction.connected' };
    expect(
      new GoogleInteractionsRealtimeParser('continuous').parse(raw),
    ).toStrictEqual({ type: 'session-created', raw });
  });

  it.each([
    ['requires_action', 'requires_action'],
    ['completed', 'completed'],
    ['failed', 'failed'],
    ['cancelled', 'cancelled'],
    ['incomplete', 'incomplete'],
  ])('closes the open response on status %s', (status, expected) => {
    const parser = new GoogleInteractionsRealtimeParser('turn-based');
    parser.parse({
      event_type: 'interaction.status_update',
      status: 'in_progress',
    });
    expect(
      parser.parse({ event_type: 'interaction.status_update', status }),
    ).toMatchObject({
      type: 'response-done',
      responseId: 'google-resp-1',
      status: expected,
    });
  });

  it.each(['queued', 'requires_continuation'])(
    'keeps the response open on status %s',
    status => {
      const parser = new GoogleInteractionsRealtimeParser('turn-based');
      parser.parse({
        event_type: 'interaction.status_update',
        status: 'in_progress',
      });
      expect(
        parser.parse({ event_type: 'interaction.status_update', status }),
      ).toMatchObject({ type: 'custom', rawType: 'interaction.status_update' });
      expect(
        parser.parse({
          event_type: 'interaction.status_update',
          status: 'idle',
        }),
      ).toMatchObject({ type: 'response-done', responseId: 'google-resp-1' });
    },
  );

  it.each([
    ['interaction.completed', 'completed'],
    ['interaction.cancelled', 'cancelled'],
    ['interaction.canceled', 'cancelled'],
  ])(
    'maps %s to session-closed and closes the open response',
    (eventType, reason) => {
      const parser = new GoogleInteractionsRealtimeParser('turn-based');
      parser.parse({ event_type: 'output.audio.append', data: 'AA' });
      const raw = {
        event_type: eventType,
        interaction: { id: 'int-1', status: reason },
      };
      expect(parser.parse(raw)).toStrictEqual([
        {
          type: 'audio-done',
          responseId: 'google-resp-1',
          itemId: 'google-item-1',
          raw,
        },
        {
          type: 'response-done',
          responseId: 'google-resp-1',
          status: reason,
          raw,
        },
        {
          type: 'session-closed',
          sessionId: 'int-1',
          usage: { seconds: 0 },
          reason,
          raw,
        },
      ]);
    },
  );

  it('ignores an intermediate completion that requires continuation', () => {
    const raw = {
      event_type: 'interaction.completed',
      interaction: { id: 'int-1', status: 'requires_continuation' },
    };
    expect(
      new GoogleInteractionsRealtimeParser('turn-based').parse(raw),
    ).toStrictEqual({ type: 'custom', rawType: 'interaction.completed', raw });
  });

  it('keeps reconnection notices as custom events', () => {
    const raw = { event_type: 'interaction.requires_reconnection' };
    expect(
      new GoogleInteractionsRealtimeParser('turn-based').parse(raw),
    ).toStrictEqual({
      type: 'custom',
      rawType: 'interaction.requires_reconnection',
      raw,
    });
  });

  it('records function names for the matching function result', () => {
    const callNames = new Map<string, string>();
    new GoogleInteractionsRealtimeParser('continuous', callNames).parse({
      event_type: 'function_call',
      call_id: 'call-1',
      name: 'get_weather',
      arguments: {},
    });
    expect(callNames.get('call-1')).toBe('get_weather');
  });

  describe('turn-based', () => {
    it('maps a spoken turn to response, audio and transcript events', () => {
      const parser = new GoogleInteractionsRealtimeParser('turn-based');
      const frames = [
        { event_type: 'interaction.status_update', status: 'in_progress' },
        {
          event_type: 'output.transcript.start',
          transcript_id: 'u1',
          source: 'user',
        },
        {
          event_type: 'output.transcript.delta',
          transcript_id: 'u1',
          source: 'user',
          text: 'Hi ',
          transcription_type: 'interim',
        },
        {
          event_type: 'output.transcript.delta',
          transcript_id: 'u1',
          source: 'user',
          text: 'Hi',
        },
        {
          event_type: 'output.transcript.delta',
          transcript_id: 'u1',
          source: 'user',
          text: ' there',
        },
        { event_type: 'output.transcript.stop', transcript_id: 'u1' },
        { event_type: 'output.audio.start', mime_type: 'audio/pcm;rate=24000' },
        {
          event_type: 'output.audio.append',
          mime_type: 'audio/pcm;rate=24000',
          data: 'AAAA',
        },
        {
          event_type: 'output.transcript.start',
          transcript_id: 'm1',
          source: 'model',
        },
        {
          event_type: 'output.transcript.delta',
          transcript_id: 'm1',
          text: 'Hello',
        },
        { event_type: 'output.transcript.stop', transcript_id: 'm1' },
        { event_type: 'output.audio.stop' },
        { event_type: 'interaction.status_update', status: 'idle' },
      ];
      const events = frames.flatMap(frame => parser.parse(frame));
      expect(events.map(({ raw: _raw, ...event }) => event)).toStrictEqual([
        { type: 'response-created', responseId: 'google-resp-1' },
        { type: 'custom', rawType: 'output.transcript.start' },
        { type: 'custom', rawType: 'output.transcript.delta' },
        {
          type: 'input-transcription-completed',
          itemId: 'google-input-u1',
          transcript: 'Hi',
        },
        {
          type: 'input-transcription-completed',
          itemId: 'google-input-u1',
          transcript: 'Hi there',
        },
        {
          type: 'input-transcription-completed',
          itemId: 'google-input-u1',
          transcript: 'Hi there',
        },
        { type: 'custom', rawType: 'output.audio.start' },
        {
          type: 'audio-delta',
          responseId: 'google-resp-1',
          itemId: 'google-item-1',
          delta: 'AAAA',
        },
        { type: 'custom', rawType: 'output.transcript.start' },
        {
          type: 'audio-transcript-delta',
          responseId: 'google-resp-1',
          itemId: 'google-item-1',
          delta: 'Hello',
        },
        {
          type: 'audio-transcript-done',
          responseId: 'google-resp-1',
          itemId: 'google-item-1',
          transcript: 'Hello',
        },
        {
          type: 'audio-done',
          responseId: 'google-resp-1',
          itemId: 'google-item-1',
        },
        {
          type: 'response-done',
          responseId: 'google-resp-1',
          status: 'completed',
        },
      ]);
      expect(events.every(event => event.raw != null)).toBe(true);
    });

    it('opens a response lazily for audio and closes open audio on idle', () => {
      const parser = new GoogleInteractionsRealtimeParser('turn-based');
      expect(
        parser.parse({ event_type: 'output.audio.append', data: 'AA' }),
      ).toMatchObject([
        { type: 'response-created', responseId: 'google-resp-1' },
        { type: 'audio-delta', responseId: 'google-resp-1' },
      ]);
      expect(
        parser.parse({
          event_type: 'interaction.status_update',
          status: 'idle',
        }),
      ).toMatchObject([
        { type: 'audio-done', responseId: 'google-resp-1' },
        { type: 'response-done', responseId: 'google-resp-1' },
      ]);
      expect(
        parser.parse({
          event_type: 'interaction.status_update',
          status: 'in_progress',
        }),
      ).toMatchObject({
        type: 'response-created',
        responseId: 'google-resp-2',
      });
    });

    it('keeps idle without an open response and unknown statuses as custom events', () => {
      const parser = new GoogleInteractionsRealtimeParser('turn-based');
      expect(
        parser.parse({
          event_type: 'interaction.status_update',
          status: 'idle',
        }),
      ).toMatchObject({ type: 'custom', rawType: 'interaction.status_update' });
      expect(
        parser.parse({
          event_type: 'interaction.status_update',
          status: 'waiting',
        }),
      ).toMatchObject({ type: 'custom', rawType: 'interaction.status_update' });
    });

    it('maps function calls with stringified arguments', () => {
      const raw = {
        event_type: 'function_call',
        call_id: 'call-1',
        name: 'get_weather',
        arguments: { location: 'Paris' },
      };
      expect(
        new GoogleInteractionsRealtimeParser('turn-based').parse(raw),
      ).toStrictEqual([
        { type: 'response-created', responseId: 'google-resp-1', raw },
        {
          type: 'function-call-arguments-delta',
          responseId: 'google-resp-1',
          itemId: 'google-item-1',
          callId: 'call-1',
          delta: '{"location":"Paris"}',
          raw,
        },
        {
          type: 'function-call-arguments-done',
          responseId: 'google-resp-1',
          itemId: 'google-item-1',
          callId: 'call-1',
          name: 'get_weather',
          arguments: '{"location":"Paris"}',
          raw,
        },
      ]);
    });
  });

  describe('continuous', () => {
    it('emits audio chunks and transcripts without turn-based audio events', () => {
      const parser = new GoogleInteractionsRealtimeParser('continuous');
      const frames = [
        { event_type: 'output.audio.start' },
        { event_type: 'output.audio.append', data: 'AAAA' },
        {
          event_type: 'output.transcript.start',
          transcript_id: 't1',
          source: 'model',
        },
        {
          event_type: 'output.transcript.delta',
          transcript_id: 't1',
          text: 'Hi',
        },
        { event_type: 'output.transcript.stop', transcript_id: 't1' },
        {
          event_type: 'output.transcript.delta',
          transcript_id: 't2',
          source: 'user',
          text: 'Yo',
        },
        { event_type: 'output.audio.stop' },
        {
          event_type: 'function_call',
          call_id: 'c1',
          name: 'f',
          arguments: {},
        },
      ];
      expect(
        frames
          .flatMap(frame => parser.parse(frame))
          .map(({ raw: _raw, ...event }) => event),
      ).toStrictEqual([
        { type: 'custom', rawType: 'output.audio.start' },
        { type: 'audio-chunk', delta: 'AAAA' },
        { type: 'custom', rawType: 'output.transcript.start' },
        {
          type: 'audio-transcript-delta',
          responseId: 'google-resp-0',
          itemId: 'google-transcript-t1',
          delta: 'Hi',
        },
        {
          type: 'audio-transcript-done',
          responseId: 'google-resp-0',
          itemId: 'google-transcript-t1',
          transcript: 'Hi',
        },
        {
          type: 'input-transcription-completed',
          itemId: 'google-input-t2',
          transcript: 'Yo',
        },
        { type: 'custom', rawType: 'output.audio.stop' },
        {
          type: 'function-call-arguments-delta',
          responseId: 'google-resp-0',
          itemId: 'google-item-0',
          callId: 'c1',
          delta: '{}',
        },
        {
          type: 'function-call-arguments-done',
          responseId: 'google-resp-0',
          itemId: 'google-item-0',
          callId: 'c1',
          name: 'f',
          arguments: '{}',
        },
      ]);
    });

    it('maps status updates to synthetic responses', () => {
      const parser = new GoogleInteractionsRealtimeParser('continuous');
      expect(
        parser.parse({
          event_type: 'interaction.status_update',
          status: 'in_progress',
        }),
      ).toMatchObject({
        type: 'response-created',
        responseId: 'google-resp-1',
      });
      expect(
        parser.parse({
          event_type: 'interaction.status_update',
          status: 'idle',
        }),
      ).toMatchObject({ type: 'response-done', responseId: 'google-resp-1' });
    });
  });

  it.each([
    [
      { event_type: 'error', error: { code: 400, message: 'Bad request' } },
      { message: 'Bad request', code: '400' },
    ],
    [
      { event_type: 'error', message: 'Oops', code: 'invalid_request' },
      { message: 'Oops', code: 'invalid_request' },
    ],
    [{ event_type: 'error' }, { message: 'Gemini Live Interactions error' }],
  ])('maps error frames %#', (raw, expected) => {
    expect(
      new GoogleInteractionsRealtimeParser('turn-based').parse(raw),
    ).toStrictEqual({ type: 'error', ...expected, raw });
  });

  it('maps interruptions to speech-started', () => {
    const raw = { event_type: 'output.interrupted' };
    expect(
      new GoogleInteractionsRealtimeParser('turn-based').parse(raw),
    ).toStrictEqual({ type: 'speech-started', raw });
  });

  describe('batched frames', () => {
    it('parses each event of a turn-based batch in order with its own raw payload', () => {
      const created = {
        event_type: 'interaction.created',
        interaction_id: 'int-1',
      };
      const audio = { event_type: 'output.audio.append', data: 'AAAA' };
      const transcript = {
        event_type: 'output.transcript.delta',
        transcript_id: 'm1',
        source: 'model',
        text: 'Hi',
      };
      const call = {
        event_type: 'function_call',
        call_id: 'call-1',
        name: 'get_weather',
        arguments: { location: 'Paris' },
      };
      const idle = { event_type: 'interaction.status_update', status: 'idle' };
      const completed = {
        event_type: 'interaction.completed',
        interaction: { id: 'int-1', status: 'completed' },
      };
      const parser = new GoogleInteractionsRealtimeParser('turn-based');

      expect(
        parser.parse({
          ack_input_seq_num: 3,
          events: [created, audio, transcript, call, idle, completed],
        }),
      ).toStrictEqual([
        { type: 'session-created', sessionId: 'int-1', raw: created },
        { type: 'session-started', sessionId: 'int-1', raw: created },
        { type: 'response-created', responseId: 'google-resp-1', raw: audio },
        {
          type: 'audio-delta',
          responseId: 'google-resp-1',
          itemId: 'google-item-1',
          delta: 'AAAA',
          raw: audio,
        },
        {
          type: 'audio-transcript-delta',
          responseId: 'google-resp-1',
          itemId: 'google-item-1',
          delta: 'Hi',
          raw: transcript,
        },
        {
          type: 'function-call-arguments-delta',
          responseId: 'google-resp-1',
          itemId: 'google-item-1',
          callId: 'call-1',
          delta: '{"location":"Paris"}',
          raw: call,
        },
        {
          type: 'function-call-arguments-done',
          responseId: 'google-resp-1',
          itemId: 'google-item-1',
          callId: 'call-1',
          name: 'get_weather',
          arguments: '{"location":"Paris"}',
          raw: call,
        },
        {
          type: 'audio-done',
          responseId: 'google-resp-1',
          itemId: 'google-item-1',
          raw: idle,
        },
        {
          type: 'response-done',
          responseId: 'google-resp-1',
          status: 'completed',
          raw: idle,
        },
        {
          type: 'session-closed',
          sessionId: 'int-1',
          usage: { seconds: 0 },
          reason: 'completed',
          raw: completed,
        },
      ]);
    });

    it('parses a continuous batch and keeps state across frames', () => {
      const parser = new GoogleInteractionsRealtimeParser('continuous');
      parser.parse({
        events: [
          {
            event_type: 'output.transcript.start',
            transcript_id: 'u1',
            source: 'user',
          },
          {
            event_type: 'output.transcript.delta',
            transcript_id: 'u1',
            text: 'Hel',
          },
        ],
      });
      const events = [
        parser.parse({
          events: [
            { event_type: 'output.audio.append', data: 'BBBB' },
            {
              event_type: 'output.transcript.delta',
              transcript_id: 'u1',
              text: 'lo',
            },
            { event_type: 'output.transcript.stop', transcript_id: 'u1' },
          ],
        }),
      ].flat();
      expect(events.map(({ raw: _raw, ...event }) => event)).toStrictEqual([
        { type: 'audio-chunk', delta: 'BBBB' },
        {
          type: 'input-transcription-completed',
          itemId: 'google-input-u1',
          transcript: 'Hello',
        },
        {
          type: 'input-transcription-completed',
          itemId: 'google-input-u1',
          transcript: 'Hello',
        },
      ]);
    });

    it('returns a single event for a one-event batch and nothing for an empty batch', () => {
      const raw = { event_type: 'interaction.requires_reconnection' };
      const parser = new GoogleInteractionsRealtimeParser('turn-based');
      expect(parser.parse({ events: [raw] })).toStrictEqual({
        type: 'custom',
        rawType: 'interaction.requires_reconnection',
        raw,
      });
      expect(parser.parse({ events: [] })).toStrictEqual([]);
    });

    it('sums usage_update deltas delivered inside a batch', () => {
      const parser = new GoogleInteractionsRealtimeParser('turn-based');
      expect(
        parser.parse({
          events: [
            { event_type: 'interaction.status_update', status: 'in_progress' },
            {
              event_type: 'usage_update',
              usage: { total_input_tokens: 7, total_output_tokens: 3 },
            },
            { event_type: 'interaction.status_update', status: 'idle' },
          ],
        }),
      ).toMatchObject([
        { type: 'response-created' },
        { type: 'custom', rawType: 'usage_update' },
        { type: 'response-done', usage: { inputTokens: 7, outputTokens: 3 } },
      ]);
    });
  });

  it('keeps unknown frames as custom events', () => {
    const raw = { event_type: 'output.something', value: 1 };
    expect(
      new GoogleInteractionsRealtimeParser('turn-based').parse(raw),
    ).toStrictEqual({ type: 'custom', rawType: 'output.something', raw });
    expect(
      new GoogleInteractionsRealtimeParser('turn-based').parse({}),
    ).toMatchObject({
      type: 'custom',
      rawType: 'unknown',
    });
  });

  describe('usage', () => {
    const usage = {
      total_input_tokens: 100,
      total_output_tokens: 40,
      total_thought_tokens: 5,
      total_tool_use_tokens: 3,
      total_cached_tokens: 20,
      input_tokens_by_modality: [
        { modality: 'AUDIO', tokens: 70 },
        { modality: 'TEXT', tokens: 25 },
        { modality: 'IMAGE', tokens: 5 },
      ],
      output_tokens_by_modality: [{ modality: 'audio', tokens: 40 }],
      cached_tokens_by_modality: [{ modality: 'TEXT', tokens: 20 }],
    };
    const mapped = {
      inputTokens: 103,
      outputTokens: 45,
      cachedInputTokens: 20,
      inputTextTokens: 25,
      inputAudioTokens: 70,
      outputAudioTokens: 40,
      cachedInputTextTokens: 20,
    };

    it('sums usage_update deltas onto the response-done of the open response', () => {
      const parser = new GoogleInteractionsRealtimeParser('turn-based');
      parser.parse({
        event_type: 'interaction.status_update',
        status: 'in_progress',
      });
      expect(parser.parse({ event_type: 'usage_update', usage })).toMatchObject(
        {
          type: 'custom',
          rawType: 'usage_update',
        },
      );
      parser.parse({
        event_type: 'usage_update',
        usage: { total_input_tokens: 10, total_output_tokens: 2 },
      });
      expect(
        parser.parse({
          event_type: 'interaction.status_update',
          status: 'idle',
        }),
      ).toMatchObject({
        type: 'response-done',
        usage: { ...mapped, inputTokens: 113, outputTokens: 47 },
      });
      parser.parse({
        event_type: 'interaction.status_update',
        status: 'in_progress',
      });
      expect(
        parser.parse({
          event_type: 'interaction.status_update',
          status: 'idle',
        }),
      ).not.toHaveProperty('usage');
    });

    it('accepts usage_update token fields at the top level', () => {
      const parser = new GoogleInteractionsRealtimeParser('turn-based');
      parser.parse({
        event_type: 'interaction.status_update',
        status: 'in_progress',
      });
      parser.parse({ event_type: 'usage_update', ...usage });
      expect(
        parser.parse({
          event_type: 'interaction.status_update',
          status: 'idle',
        }),
      ).toMatchObject({ type: 'response-done', usage: mapped });
    });

    it('emits a usage_update outside a response as a custom usage event', () => {
      const raw = { event_type: 'usage_update', usage };
      expect(
        new GoogleInteractionsRealtimeParser('turn-based').parse(raw),
      ).toStrictEqual({
        type: 'custom',
        rawType: 'usage_update',
        usage: mapped,
        raw,
      });
    });

    it('keeps cumulative token usage on status updates in raw', () => {
      const parser = new GoogleInteractionsRealtimeParser('turn-based');
      parser.parse({
        event_type: 'interaction.status_update',
        status: 'in_progress',
      });
      const raw = {
        event_type: 'interaction.status_update',
        status: 'idle',
        usage,
      };
      expect(parser.parse(raw)).toStrictEqual({
        type: 'response-done',
        responseId: 'google-resp-1',
        status: 'completed',
        raw,
      });
    });

    it('reports cumulative session time as session-usage', () => {
      const raw = {
        event_type: 'interaction.status_update',
        status: 'in_progress',
        usage: {
          total_audio_seconds: 30,
          total_audio_video_seconds: 12.5,
          total_thought_tokens: 100,
        },
      };
      expect(
        new GoogleInteractionsRealtimeParser('continuous').parse(raw),
      ).toStrictEqual([
        { type: 'response-created', responseId: 'google-resp-1', raw },
        { type: 'session-usage', usage: { seconds: 42.5 }, raw },
      ]);
    });

    it('reports final session time on session-closed', () => {
      const raw = {
        event_type: 'interaction.completed',
        interaction: {
          id: 'int-1',
          status: 'completed',
          usage: { total_audio_seconds: 60 },
        },
      };
      expect(
        new GoogleInteractionsRealtimeParser('continuous').parse(raw),
      ).toStrictEqual({
        type: 'session-closed',
        sessionId: 'int-1',
        usage: { seconds: 60 },
        reason: 'completed',
        raw,
      });
    });

    it('leaves unrecognized usage shapes in raw', () => {
      const raw = {
        event_type: 'usage_update',
        usage_metadata: { promptTokenCount: 1 },
        usage: { tokens: 3 },
      };
      expect(
        new GoogleInteractionsRealtimeParser('turn-based').parse(raw),
      ).toStrictEqual({ type: 'custom', rawType: 'usage_update', raw });
    });
  });
});
