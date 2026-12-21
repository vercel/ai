import { describe, expect, it, vi } from 'vitest';
import { createMeta } from '../meta-provider';
import { MetaRealtimeModel } from './meta-realtime-model';

const createModel = () =>
  new MetaRealtimeModel('muse-realtime-voice-1.0', {
    provider: 'meta.realtime',
    baseURL: 'https://api.meta.ai/v1',
    apiKey: async () => 'test-key',
    headers: () => ({ 'x-custom': 'value', omitted: undefined }),
  });

describe('MetaRealtimeModel', () => {
  describe('server connection', () => {
    it('connects to the voice endpoint without sending the key as a header', async () => {
      const { url, headers } = await createMeta({
        apiKey: 'test-key',
        headers: { 'x-custom': 'value' },
      })
        .experimental_realtime('muse-realtime-voice-1.0')
        .getServerWebSocketConfig();

      expect(url).toBe('wss://api.meta.ai/v1/voice/realtime');
      expect(headers['x-custom']).toBe('value');
      expect(headers['user-agent']).toContain('ai-sdk-meta/');
      expect(Object.keys(headers).map(key => key.toLowerCase())).not.toContain(
        'authorization',
      );
    });

    it('rejects a transcription intent', async () => {
      const model = createModel();
      const options = { intent: 'transcription' } as const;
      await expect(model.getServerWebSocketConfig(options)).rejects.toThrow(
        /does not support/,
      );
      await expect(
        model.serializeClientEvent({ type: 'response-create' }, options),
      ).rejects.toThrow(/does not support/);
    });
  });

  describe('session handshake', () => {
    it('sends the key, the model and the session settings', async () => {
      expect(
        await createModel().serializeClientEvent({
          type: 'session-update',
          config: {
            instructions: 'Keep answers short.',
            voice: 'rain',
            inputAudioFormat: { type: 'audio/pcm', rate: 24000 },
            turnDetection: { type: 'server-vad', silenceDurationMs: 400 },
            providerOptions: {
              meta: {
                createResponse: false,
                maxOutputTokens: 512,
                delegationInstructions: 'The backend can look up orders.',
                preseededHistory: [{ role: 'user', text: 'Hi.' }],
                safetyIdentifier: 'user-1',
              },
            },
          },
        }),
      ).toEqual({
        model: 'muse-realtime-voice-1.0',
        authorization: { access_token: 'test-key' },
        session: {
          instructions: 'Keep answers short.',
          audio: {
            input: {
              format: { type: 'audio/pcm', rate: 24000 },
              turn_detection: {
                create_response: false,
                vad_settings: { type: 'native_vad', endpointing_delay_ms: 400 },
              },
            },
            output: {
              format: { type: 'audio/pcm', rate: 24000 },
              voice: 'rain',
            },
          },
          max_output_tokens: 512,
          delegation_instructions: 'The backend can look up orders.',
          preseeded_history: [{ role: 'user', text: 'Hi.' }],
          safety_identifier: 'user-1',
        },
      });
    });

    it.each([[{ type: 'disabled' } as const], [null]])(
      'maps %j turn detection to push-to-talk',
      async turnDetection => {
        expect(
          await createModel().buildSessionConfig({ turnDetection }),
        ).toMatchObject({
          audio: {
            input: {
              turn_detection: {
                create_response: true,
                vad_settings: { type: 'manual_endpointing' },
              },
            },
          },
        });
      },
    );

    it.each([
      {
        delegation: { type: 'client' },
        expected: { type: 'CLIENT' },
      },
      {
        delegation: {
          type: 'responses',
          model: 'muse-ember-1.1',
          instructions: 'Answer briefly.',
          reasoningEffort: 'low',
          tools: [{ type: 'web_search' }],
        },
        expected: {
          type: 'RESPONSES',
          responses: {
            model: 'muse-ember-1.1',
            instructions: 'Answer briefly.',
            reasoning: { effort: 'low' },
            tools: [{ type: 'web_search' }],
          },
        },
      },
    ])('maps $delegation.type delegation', async ({ delegation, expected }) => {
      expect(
        await createModel().buildSessionConfig({
          providerOptions: { meta: { delegation } },
        }),
      ).toMatchObject({ delegation: expected });
    });

    it.each([
      {
        name: 'session tools',
        config: { tools: [{ type: 'function', name: 'f', parameters: {} }] },
        error: 'AI_UnsupportedFunctionalityError',
      },
      {
        name: 'text output',
        config: { outputModalities: ['text'] },
        error: 'AI_UnsupportedFunctionalityError',
      },
      {
        name: 'another audio format',
        config: { inputAudioFormat: { type: 'audio/pcm', rate: 16000 } },
        error: 'AI_InvalidArgumentError',
      },
      {
        name: 'semantic turn detection',
        config: { turnDetection: { type: 'semantic-vad' } },
        error: 'AI_UnsupportedFunctionalityError',
      },
      {
        name: 'an unsupported silence duration',
        config: {
          turnDetection: { type: 'server-vad', silenceDurationMs: 500 },
        },
        error: 'AI_InvalidArgumentError',
      },
      {
        name: 'a custom transcription model',
        config: { inputAudioTranscription: { model: 'x' } },
        error: 'AI_UnsupportedFunctionalityError',
      },
      {
        name: 'function tools in server-side delegation',
        config: {
          providerOptions: {
            meta: {
              delegation: { type: 'responses', tools: [{ type: 'function' }] },
            },
          },
        },
        error: 'AI_InvalidArgumentError',
      },
    ])('rejects $name', async ({ config, error }) => {
      await expect(
        createModel().buildSessionConfig(config as never),
      ).rejects.toMatchObject({ name: error });
    });

    it('ignores undefined settings and default transcription', async () => {
      expect(
        await createModel().buildSessionConfig({
          instructions: 'Hi.',
          tools: undefined,
          inputAudioTranscription: {},
          outputAudioTranscription: undefined,
        }),
      ).toMatchObject({ instructions: 'Hi.' });
    });

    it('holds replies with createResponse and no turn detection', async () => {
      expect(
        await createModel().buildSessionConfig({
          providerOptions: { meta: { createResponse: false } },
        }),
      ).toMatchObject({
        audio: {
          input: {
            turn_detection: {
              create_response: false,
              vad_settings: { type: 'native_vad' },
            },
          },
        },
      });
    });

    it('refuses to build the handshake in a browser', async () => {
      vi.stubGlobal('window', {});
      vi.stubGlobal('document', {});
      try {
        await expect(
          createModel().serializeClientEvent({
            type: 'session-update',
            config: {},
          }),
        ).rejects.toThrow(/must start on a server/);
      } finally {
        vi.unstubAllGlobals();
      }
    });
  });

  describe('client events', () => {
    it.each([
      {
        event: { type: 'input-audio-append', audio: 'AAAA', eventId: 'e1' },
        expected: {
          event_id: 'e1',
          type: 'input_audio_buffer.append',
          message: { type: 'input_audio_buffer.append', audio: 'AAAA' },
        },
      },
      {
        event: { type: 'input-audio-commit' },
        expected: {
          type: 'input_audio_buffer.commit',
          message: { type: 'input_audio_buffer.commit' },
        },
      },
      {
        event: { type: 'response-create' },
        expected: {
          type: 'response.create',
          message: { type: 'response.create' },
        },
      },
      {
        event: { type: 'response-cancel' },
        expected: {
          type: 'response.cancel',
          message: { type: 'response.cancel' },
        },
      },
      {
        event: {
          type: 'context-append',
          content: 'Greet the user.',
          delegationId: null,
        },
        expected: {
          type: 'conversation.item.create',
          message: {
            type: 'conversation.item.create',
            item: {
              type: 'instruction',
              role: 'developer',
              content: [{ type: 'input_text', text: 'Greet the user.' }],
            },
          },
        },
      },
      {
        event: {
          type: 'context-append',
          content: 'It is sunny.',
          delegationId: 'dlg_1',
        },
        expected: {
          type: 'conversation.item.create',
          message: {
            type: 'conversation.item.create',
            item: {
              type: 'commentary',
              role: 'delegation_output',
              delegation_id: 'dlg_1',
              content: [{ type: 'input_text', text: 'It is sunny.' }],
            },
          },
        },
      },
    ] as const)('serializes $event.type', async ({ event, expected }) => {
      expect(await createModel().serializeClientEvent(event)).toEqual(expected);
    });

    it.each([
      { type: 'session-start', config: {} },
      { type: 'input-audio-clear' },
      {
        type: 'conversation-item-truncate',
        itemId: 'i',
        contentIndex: 0,
        audioEndMs: 0,
      },
      {
        type: 'conversation-item-create',
        item: { type: 'text-message', role: 'user', text: 'Hi' },
      },
      { type: 'response-create', options: { instructions: 'Be brief.' } },
    ] as const)('rejects $type without a Meta equivalent', async event => {
      await expect(createModel().serializeClientEvent(event)).rejects.toThrow(
        /not supported/,
      );
    });
  });

  describe('server events', () => {
    const wire = (type: string, message: Record<string, unknown>) => ({
      event_id: 'evt-1',
      type,
      message: { type, ...message },
    });

    it.each([
      {
        raw: wire('session.created', { session: { id: 'sess-1' } }),
        expected: { type: 'session-created', sessionId: 'sess-1' },
      },
      {
        raw: wire('input_audio_buffer.committed', {
          item_id: 'msg-2',
          previous_item_id: 'msg-1',
        }),
        expected: {
          type: 'audio-committed',
          itemId: 'msg-2',
          previousItemId: 'msg-1',
        },
      },
      {
        raw: wire('conversation.item.input_audio_transcription.completed', {
          item_id: 'msg-2',
          transcript: 'Hi there',
        }),
        expected: {
          type: 'input-transcription-completed',
          itemId: 'msg-2',
          transcript: 'Hi there',
        },
      },
      {
        raw: wire('response.output_audio.delta', {
          response_id: 'resp-1',
          item_id: 'msg-3',
          delta: 'AAAA',
        }),
        expected: {
          type: 'audio-delta',
          responseId: 'resp-1',
          itemId: 'msg-3',
          delta: 'AAAA',
        },
      },
      {
        raw: wire('response.output_audio_transcript.done', {
          response_id: 'resp-1',
          item_id: 'msg-3',
          transcript: 'Hello!',
        }),
        expected: {
          type: 'audio-transcript-done',
          responseId: 'resp-1',
          itemId: 'msg-3',
          transcript: 'Hello!',
        },
      },
      {
        raw: wire('response.done', {
          response: {
            id: 'resp-1',
            status: 'cancelled',
            usage: { total_tokens: 688 },
          },
        }),
        expected: {
          type: 'response-done',
          responseId: 'resp-1',
          status: 'cancelled',
        },
      },
      {
        raw: wire('conversation.delegation.created', {
          delegation_id: 'dlg_1',
        }),
        expected: { type: 'delegation-created', delegationId: 'dlg_1' },
      },
      {
        raw: wire('delegation.response.done', {
          delegation_id: 'dlg_1',
          status: 'completed',
          output_text: 'It is sunny.',
          usage: { input_tokens: 36182, output_tokens: 2122 },
        }),
        expected: { type: 'custom', rawType: 'delegation.response.done' },
      },
      {
        raw: wire('error', {
          error: {
            type: 'invalid_request_error',
            message: 'Commit is not allowed with native_vad.',
            event_id: 'evt_commit_1',
          },
        }),
        expected: {
          type: 'error',
          message: 'Commit is not allowed with native_vad.',
          code: 'invalid_request_error',
          clientEventId: 'evt_commit_1',
        },
      },
      {
        raw: wire('safety_violation', { violation_type: 'PROMPT' }),
        expected: { type: 'custom', rawType: 'safety_violation' },
      },
    ])('parses $raw.type', ({ raw, expected }) => {
      expect(createModel().parseServerEvent(raw)).toEqual({ ...expected, raw });
    });
  });
});
