import { createTestServer } from '@ai-sdk/test-server/with-vitest';
import {
  convertArrayToReadableStream,
  convertReadableStreamToArray,
} from '@ai-sdk/provider-utils/test';
import { APICallError, UnsupportedFunctionalityError } from '@ai-sdk/provider';
import { ElevenLabsTranscriptionModel } from './elevenlabs-transcription-model';
import { createElevenLabs } from './elevenlabs-provider';
import { readFile } from 'node:fs/promises';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('./version', () => ({
  VERSION: '0.0.0-test',
}));

const audioData = await readFile(path.join(__dirname, 'transcript-test.mp3'));
const provider = createElevenLabs({ apiKey: 'test-api-key' });
const model = provider.transcription('scribe_v1');

const server = createTestServer({
  'https://api.elevenlabs.io/v1/speech-to-text': {},
});

class MockWebSocket {
  static instances: MockWebSocket[] = [];

  readyState = 0;
  bufferedAmount = 0;
  send = vi.fn();
  close = vi.fn(() => {
    this.readyState = 3;
  });
  onopen: ((event: unknown) => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  onclose: ((event: unknown) => void) | null = null;

  constructor(
    public url: string | URL,
    public protocols?: string | string[],
    public options?: { headers?: Record<string, string | undefined> },
  ) {
    MockWebSocket.instances.push(this);
  }

  open() {
    this.readyState = 1;
    this.onopen?.({});
  }

  message(value: unknown) {
    this.onmessage?.({ data: JSON.stringify(value) });
  }

  remoteClose(event: { code?: number; reason?: string } = {}) {
    this.readyState = 3;
    this.onclose?.(event);
  }

  error() {
    this.onerror?.({});
  }
}

const flush = () => new Promise(resolve => setTimeout(resolve, 0));

function prepareJsonFixtureResponse(
  filename: string,
  headers?: Record<string, string>,
) {
  server.urls['https://api.elevenlabs.io/v1/speech-to-text'].response = {
    type: 'json-value',
    headers,
    body: JSON.parse(
      fs.readFileSync(`src/__fixtures__/${filename}.json`, 'utf8'),
    ),
  };
}

describe('doGenerate', () => {
  it.each(['scribe_v2_realtime', 'scribe_v3_live'])(
    'should reject %s for non-streaming transcription',
    async modelId => {
      await expect(
        provider.transcription(modelId).doGenerate({
          audio: audioData,
          mediaType: 'audio/wav',
        }),
      ).rejects.toBeInstanceOf(UnsupportedFunctionalityError);
    },
  );

  it('warns when streaming options are passed to batch transcription', async () => {
    prepareJsonFixtureResponse('elevenlabs-transcription');

    const result = await model.doGenerate({
      audio: audioData,
      mediaType: 'audio/wav',
      providerOptions: {
        elevenlabs: {
          streaming: { includeTimestamps: true },
        },
      },
    });

    expect(result.warnings).toEqual([
      {
        type: 'unsupported',
        feature: 'providerOptions.elevenlabs.streaming',
        details:
          'ElevenLabs batch transcription does not support streaming options.',
      },
    ]);
  });

  describe('transcription', () => {
    beforeEach(() => prepareJsonFixtureResponse('elevenlabs-transcription'));

    describe('duration', () => {
      const words = [{ text: 'Hello', type: 'word', start: 0, end: 2.06 }];

      it.each([
        ['includes trailing silence', 4.24, words, 4.24],
        ['does not require word timestamps', 4.24, null, 4.24],
        ['preserves a reported zero', 0, words, 0],
        ['falls back when audio duration is absent', undefined, words, 2.06],
        ['falls back when audio duration is null', null, words, 2.06],
      ])('%s', async (_name, audioDuration, words, expectedDuration) => {
        server.urls['https://api.elevenlabs.io/v1/speech-to-text'].response = {
          type: 'json-value',
          body: {
            audio_duration_secs: audioDuration,
            language_code: 'en',
            language_probability: 1,
            text: 'Hello',
            words,
          },
        };

        const result = await model.doGenerate({
          audio: audioData,
          mediaType: 'audio/wav',
        });

        expect(result.durationInSeconds).toBe(expectedDuration);
      });
    });

    it('should pass the model', async () => {
      await model.doGenerate({
        audio: audioData,
        mediaType: 'audio/wav',
      });

      expect(await server.calls[0].requestBodyMultipart).toMatchObject({
        model_id: 'scribe_v1',
      });
    });

    it('should pass headers', async () => {
      const provider = createElevenLabs({
        apiKey: 'test-api-key',
        headers: {
          'Custom-Provider-Header': 'provider-header-value',
        },
      });

      await provider.transcription('scribe_v1').doGenerate({
        audio: audioData,
        mediaType: 'audio/wav',
        headers: {
          'Custom-Request-Header': 'request-header-value',
        },
      });

      expect(server.calls[0].requestHeaders).toMatchObject({
        'xi-api-key': 'test-api-key',
        'content-type': expect.stringMatching(
          /^multipart\/form-data; boundary=----formdata-undici-\d+$/,
        ),
        'custom-provider-header': 'provider-header-value',
        'custom-request-header': 'request-header-value',
      });
      expect(server.calls[0].requestUserAgent).toContain(
        `ai-sdk-elevenlabs/0.0.0-test`,
      );
    });

    it('should extract the transcription text', async () => {
      const result = await model.doGenerate({
        audio: audioData,
        mediaType: 'audio/wav',
      });

      expect(result.text).toMatchInlineSnapshot(
        `"Hello from the Vercel AI SDK."`,
      );
    });

    it('should preserve word metadata in provider metadata', async () => {
      server.urls['https://api.elevenlabs.io/v1/speech-to-text'].response = {
        type: 'json-value',
        body: {
          language_code: 'eng',
          language_probability: 1,
          text: 'hi (laughter)',
          words: [
            {
              text: 'hi',
              type: 'word',
              start: 0,
              end: 0.4,
              speaker_id: 'speaker_1',
            },
            {
              text: ' ',
              type: 'spacing',
              start: 0.4,
              end: 0.5,
            },
            {
              text: '(laughter)',
              type: 'audio_event',
              start: 0.5,
              end: 1.2,
              speaker_id: 'speaker_1',
            },
          ],
        },
      };

      const result = await model.doGenerate({
        audio: audioData,
        mediaType: 'audio/wav',
        providerOptions: {
          elevenlabs: {
            diarize: true,
          },
        },
      });

      expect(result.providerMetadata).toEqual({
        elevenlabs: {
          words: [
            {
              text: 'hi',
              type: 'word',
              start: 0,
              end: 0.4,
              speaker_id: 'speaker_1',
            },
            {
              text: ' ',
              type: 'spacing',
              start: 0.4,
              end: 0.5,
            },
            {
              text: '(laughter)',
              type: 'audio_event',
              start: 0.5,
              end: 1.2,
              speaker_id: 'speaker_1',
            },
          ],
          languageProbability: 1,
        },
      });
    });

    it('should return the language probability, transcription id, and word log probabilities', async () => {
      const result = await model.doGenerate({
        audio: audioData,
        mediaType: 'audio/wav',
      });

      expect(result.providerMetadata?.elevenlabs).toMatchObject({
        languageProbability: 0.8905608654022217,
        transcriptionId: 'dRgXxwt3SzzliHA3nDAQ',
        words: expect.arrayContaining([
          expect.objectContaining({ text: 'Hello', logprob: 0 }),
        ]),
      });
    });

    it('should report the character cost header as usage', async () => {
      prepareJsonFixtureResponse('elevenlabs-transcription', {
        'character-cost': '7',
      });

      const result = await model.doGenerate({
        audio: audioData,
        mediaType: 'audio/wav',
      });

      expect(result.usage).toEqual({ credits: 7 });
    });

    it('should not report usage for a non-numeric character cost header', async () => {
      prepareJsonFixtureResponse('elevenlabs-transcription', {
        'character-cost': 'n/a',
      });

      const result = await model.doGenerate({
        audio: audioData,
        mediaType: 'audio/wav',
      });

      expect(result.usage).toBeUndefined();
    });

    it('should not report usage without the character cost header', async () => {
      const result = await model.doGenerate({
        audio: audioData,
        mediaType: 'audio/wav',
      });

      expect(result.usage).toBeUndefined();
    });

    it('should pass provider options correctly', async () => {
      await model.doGenerate({
        audio: audioData,
        mediaType: 'audio/wav',
        providerOptions: {
          elevenlabs: {
            languageCode: 'en',
            fileFormat: 'pcm_s16le_16',
            tagAudioEvents: false,
            numSpeakers: 2,
            timestampsGranularity: 'character',
            diarize: true,
          },
        },
      });

      const body = await server.calls[0].requestBodyMultipart;
      expect(body!.file).toBeInstanceOf(File);
      const { file: _, ...rest } = body!;
      expect(rest).toMatchInlineSnapshot(`
        {
          "diarize": "true",
          "file_format": "pcm_s16le_16",
          "language_code": "en",
          "model_id": "scribe_v1",
          "num_speakers": "2",
          "tag_audio_events": "false",
          "timestamps_granularity": "character",
        }
      `);
    });

    it('should pass the number format and secondary language codes', async () => {
      let formData: FormData | undefined;
      await createElevenLabs({
        apiKey: 'test-api-key',
        fetch: async (_url, init) => {
          formData = init?.body as FormData;
          return new Response(
            JSON.stringify({
              language_code: 'en',
              language_probability: 1,
              text: 'We expect forty-two people.',
            }),
            { headers: { 'content-type': 'application/json' } },
          );
        },
      })
        .transcription('scribe_v3')
        .doGenerate({
          audio: audioData,
          mediaType: 'audio/wav',
          providerOptions: {
            elevenlabs: {
              languageCode: 'en',
              numbersFormat: 'words',
              secondaryLanguageCodes: ['es', 'fr'],
            },
          },
        });

      expect(formData?.get('model_id')).toBe('scribe_v3');
      expect(formData?.get('numbers_format')).toBe('words');
      expect(formData?.getAll('secondary_language_codes')).toEqual([
        'es',
        'fr',
      ]);
    });

    it.each([
      ['scribe_v2', 'warns and omits them on a listed model that', true],
      ['scribe_v9_custom', 'sends them for an unlisted model id, which', false],
    ])(
      '%s: %s does not declare the number format and secondary language codes',
      async (modelId, _label, omitted) => {
        let formData: FormData | undefined;
        const result = await createElevenLabs({
          apiKey: 'test-api-key',
          fetch: async (_url, init) => {
            formData = init?.body as FormData;
            return new Response(
              JSON.stringify({
                language_code: 'en',
                language_probability: 1,
                text: 'We expect 42 people.',
              }),
              { headers: { 'content-type': 'application/json' } },
            );
          },
        })
          .transcription(modelId)
          .doGenerate({
            audio: audioData,
            mediaType: 'audio/wav',
            providerOptions: {
              elevenlabs: {
                languageCode: 'en',
                numbersFormat: 'words',
                secondaryLanguageCodes: ['es'],
              },
            },
          });

        expect(formData?.get('model_id')).toBe(modelId);
        expect(formData?.get('numbers_format')).toBe(omitted ? null : 'words');
        expect(formData?.getAll('secondary_language_codes')).toEqual(
          omitted ? [] : ['es'],
        );
        expect(result.warnings).toEqual(
          omitted
            ? [
                {
                  type: 'unsupported',
                  feature: 'providerOptions.elevenlabs.numbersFormat',
                  details:
                    'scribe_v2 does not support numbersFormat, so it was not sent.',
                },
                {
                  type: 'unsupported',
                  feature: 'providerOptions.elevenlabs.secondaryLanguageCodes',
                  details:
                    'scribe_v2 does not support secondaryLanguageCodes, so it was not sent.',
                },
              ]
            : [],
        );
      },
    );

    it('rejects an empty transcriptEdit, which ElevenLabs would receive as transcript_edit=', async () => {
      await expect(
        createElevenLabs({
          apiKey: 'test-api-key',
          webSocket: MockWebSocket,
        }).transcription('scribe_v3_live').doStream!({
          audio: convertArrayToReadableStream([]),
          inputAudioFormat: { type: 'audio/pcm', rate: 16000 },
          providerOptions: {
            elevenlabs: { streaming: { transcriptEdit: '' } },
          },
        }),
      ).rejects.toThrow('invalid elevenlabs provider options');
    });

    it('should not send the number format or secondary language codes by default', async () => {
      await model.doGenerate({ audio: audioData, mediaType: 'audio/wav' });

      const body = await server.calls[0].requestBodyMultipart;
      expect(body).not.toHaveProperty('numbers_format');
      expect(body).not.toHaveProperty('secondary_language_codes');
    });

    it('should send source_url instead of a file when sourceUrl is set', async () => {
      const result = await model.doGenerate({
        audio: new Uint8Array(),
        mediaType: 'audio/mpeg',
        providerOptions: {
          elevenlabs: { sourceUrl: 'https://example.com/audio.mp3' },
        },
      });

      expect(await server.calls[0].requestBodyMultipart).toMatchInlineSnapshot(`
        {
          "diarize": "true",
          "file_format": "other",
          "model_id": "scribe_v1",
          "source_url": "https://example.com/audio.mp3",
          "tag_audio_events": "true",
          "timestamps_granularity": "word",
        }
      `);
      expect(result.warnings).toEqual([]);
    });

    it('should warn that audio is ignored when sourceUrl is set', async () => {
      const result = await model.doGenerate({
        audio: audioData,
        mediaType: 'audio/mpeg',
        providerOptions: {
          elevenlabs: { sourceUrl: 'https://example.com/audio.mp3' },
        },
      });

      const body = await server.calls[0].requestBodyMultipart;
      expect(body).not.toHaveProperty('file');
      expect(body).toMatchObject({
        source_url: 'https://example.com/audio.mp3',
      });
      expect(result.warnings).toEqual([
        {
          type: 'other',
          message:
            'ElevenLabs transcribes providerOptions.elevenlabs.sourceUrl; the audio input was ignored.',
        },
      ]);
    });

    it.each([
      ['without provider options', undefined, ['true']],
      ['with empty provider options', {}, ['true']],
      ['with an unrelated provider option', { languageCode: 'en' }, ['true']],
      ['when explicitly disabled', { diarize: false }, ['false']],
    ])(
      'should send diarize once %s',
      async (_name, elevenlabsOptions, expectedDiarizeValues) => {
        let diarizeValues: FormDataEntryValue[] | undefined;
        const provider = createElevenLabs({
          apiKey: 'test-api-key',
          fetch: async (_url, init) => {
            diarizeValues = (init!.body as FormData).getAll('diarize');
            return Response.json(
              JSON.parse(
                fs.readFileSync(
                  'src/__fixtures__/elevenlabs-transcription.json',
                  'utf8',
                ),
              ),
            );
          },
        });

        await provider.transcription('scribe_v1').doGenerate({
          audio: audioData,
          mediaType: 'audio/wav',
          providerOptions:
            elevenlabsOptions == null
              ? undefined
              : { elevenlabs: elevenlabsOptions },
        });

        expect(diarizeValues).toEqual(expectedDiarizeValues);
      },
    );
  });

  describe('response headers', () => {
    it('should include response data with timestamp, modelId and headers', async () => {
      prepareJsonFixtureResponse('elevenlabs-transcription', {
        'x-request-id': 'test-request-id',
        'x-ratelimit-remaining': '123',
      });

      const testDate = new Date(0);
      const customModel = new ElevenLabsTranscriptionModel('scribe_v1', {
        provider: 'test-provider',
        url: () => 'https://api.elevenlabs.io/v1/speech-to-text',
        headers: () => ({}),
        _internal: {
          currentDate: () => testDate,
        },
      });

      const result = await customModel.doGenerate({
        audio: audioData,
        mediaType: 'audio/wav',
      });

      expect(result.response).toMatchSnapshot();
    });
  });

  describe('response metadata', () => {
    it('should use real date when no custom date provider is specified', async () => {
      prepareJsonFixtureResponse('elevenlabs-transcription');

      const testDate = new Date(0);
      const customModel = new ElevenLabsTranscriptionModel('scribe_v1', {
        provider: 'test-provider',
        url: () => 'https://api.elevenlabs.io/v1/speech-to-text',
        headers: () => ({}),
        _internal: {
          currentDate: () => testDate,
        },
      });

      const result = await customModel.doGenerate({
        audio: audioData,
        mediaType: 'audio/wav',
      });

      expect(result.response.timestamp.getTime()).toEqual(testDate.getTime());
      expect(result.response.modelId).toBe('scribe_v1');
    });
  });

  describe('no additional formats', () => {
    it('should work when no additional formats are returned', async () => {
      prepareJsonFixtureResponse('elevenlabs-transcription');

      const testDate = new Date(0);
      const customModel = new ElevenLabsTranscriptionModel('scribe_v1', {
        provider: 'test-provider',
        url: () => 'https://api.elevenlabs.io/v1/speech-to-text',
        headers: () => ({}),
        _internal: {
          currentDate: () => testDate,
        },
      });

      const result = await customModel.doGenerate({
        audio: audioData,
        mediaType: 'audio/wav',
      });

      expect(result).toMatchSnapshot({
        providerMetadata: expect.anything(),
      });
    });
  });

  describe('errors', () => {
    it('should surface the ElevenLabs error message and code', async () => {
      server.urls['https://api.elevenlabs.io/v1/speech-to-text'].response = {
        type: 'error',
        status: 404,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          detail: {
            type: 'not_found',
            code: 'model_not_found',
            message: "A model with model_id 'scribe_v1' was not found.",
            status: 'model_not_found',
            request_id: 'req_test_transcription',
          },
        }),
      };

      const result = model.doGenerate({
        audio: audioData,
        mediaType: 'audio/wav',
      });

      await expect(result).rejects.toBeInstanceOf(APICallError);
      await expect(result).rejects.toMatchObject({
        message:
          "A model with model_id 'scribe_v1' was not found. (model_not_found)",
        statusCode: 404,
        data: { detail: { request_id: 'req_test_transcription' } },
      });
    });
  });
});

describe('doStream', () => {
  beforeEach(() => {
    MockWebSocket.instances = [];
  });

  it('streams Scribe v2 Realtime and maps partial, committed, and timestamped output', async () => {
    const testDate = new Date(0);
    const model = new ElevenLabsTranscriptionModel('scribe_v2_realtime', {
      provider: 'test-provider',
      url: ({ path }) => `https://api.elevenlabs.io${path}`,
      headers: () => ({
        'xi-api-key': 'test-api-key',
        'Custom-Provider-Header': 'provider-value',
      }),
      webSocket: MockWebSocket,
      _internal: { currentDate: () => testDate },
    });

    const result = await model.doStream({
      audio: convertArrayToReadableStream([new Uint8Array([1, 2, 3]), 'BAUG']),
      inputAudioFormat: { type: 'audio/pcm', rate: 16000 },
      headers: { 'Custom-Request-Header': 'request-value' },
      providerOptions: {
        elevenlabs: {
          languageCode: 'en',
          streaming: {
            commitStrategy: 'manual',
            enableLogging: false,
            includeLanguageDetection: true,
            includeTimestamps: true,
            keyterms: ['Vercel', 'AI SDK'],
            minSilenceDurationMs: 200,
            minSpeechDurationMs: 150,
            noVerbatim: true,
            previousText: 'Earlier context',
            secondaryLanguages: ['es', 'fr'],
            vadSilenceThresholdSecs: 1.2,
            vadThreshold: 0.5,
          },
        },
      },
    });

    const partsPromise = convertReadableStreamToArray(result.stream);
    const ws = MockWebSocket.instances[0];
    const url = new URL(ws.url);
    expect(url.origin + url.pathname).toBe(
      'wss://api.elevenlabs.io/v1/speech-to-text/realtime',
    );
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      audio_format: 'pcm_16000',
      commit_strategy: 'manual',
      enable_logging: 'false',
      include_language_detection: 'true',
      include_timestamps: 'true',
      language_code: 'en',
      min_silence_duration_ms: '200',
      min_speech_duration_ms: '150',
      model_id: 'scribe_v2_realtime',
      no_verbatim: 'true',
      vad_silence_threshold_secs: '1.2',
      vad_threshold: '0.5',
    });
    expect(url.searchParams.getAll('keyterms')).toEqual(['Vercel', 'AI SDK']);
    expect(url.searchParams.getAll('secondary_languages')).toEqual([
      'es',
      'fr',
    ]);
    expect(ws.options?.headers).toMatchObject({
      'xi-api-key': 'test-api-key',
      'Custom-Provider-Header': 'provider-value',
      'Custom-Request-Header': 'request-value',
    });

    ws.open();
    ws.message({
      message_type: 'session_started',
      session_id: 'session-1',
      config: {},
    });
    await flush();

    expect(ws.send.mock.calls.map(([value]) => JSON.parse(value))).toEqual([
      {
        message_type: 'input_audio_chunk',
        audio_base_64: 'AQID',
        commit: false,
        sample_rate: 16000,
        previous_text: 'Earlier context',
      },
      {
        message_type: 'input_audio_chunk',
        audio_base_64: 'BAUG',
        commit: false,
        sample_rate: 16000,
      },
      {
        message_type: 'input_audio_chunk',
        audio_base_64: '',
        commit: true,
        sample_rate: 16000,
      },
    ]);

    ws.message({ message_type: 'partial_transcript', text: 'Hello wor' });
    ws.message({
      message_type: 'committed_transcript',
      text: 'Hello world.',
    });
    ws.message({
      message_type: 'committed_transcript_with_timestamps',
      text: 'Hello world.',
      language_code: 'en',
      words: [
        { text: 'Hello', start: 0, end: 0.4, type: 'word' },
        { text: ' ', start: 0.4, end: 0.45, type: 'spacing' },
        { text: 'world.', start: 0.45, end: 0.9, type: 'word' },
      ],
    });

    await expect(partsPromise).resolves.toEqual([
      { type: 'stream-start', warnings: [] },
      {
        type: 'transcript-partial',
        id: 'session-1:0',
        text: 'Hello wor',
      },
      {
        type: 'transcript-final',
        id: 'session-1:0',
        text: 'Hello world.',
      },
      {
        type: 'finish',
        text: 'Hello world.',
        segments: [
          { text: 'Hello', startSecond: 0, endSecond: 0.4 },
          { text: ' ', startSecond: 0.4, endSecond: 0.45 },
          { text: 'world.', startSecond: 0.45, endSecond: 0.9 },
        ],
        language: 'en',
        durationInSeconds: 0.9,
        providerMetadata: {
          elevenlabs: {
            sessionId: 'session-1',
            committedTranscriptsWithTimestamps: [
              { text: 'Hello world.', language_code: 'en' },
            ],
          },
        },
      },
    ]);
    expect(result.response).toEqual({
      timestamp: testDate,
      modelId: 'scribe_v2_realtime',
    });
    expect(ws.close).toHaveBeenCalledWith(1000);
  });

  it('streams Scribe v3 Live with the turn prediction commit strategy', async () => {
    const result = await createElevenLabs({
      apiKey: 'test-api-key',
      webSocket: MockWebSocket,
    }).transcription('scribe_v3_live').doStream!({
      audio: convertArrayToReadableStream([new Uint8Array([1])]),
      inputAudioFormat: { type: 'audio/pcm', rate: 16000 },
      providerOptions: {
        elevenlabs: {
          streaming: { commitStrategy: 'turn_prediction' },
        },
      },
    });

    const partsPromise = convertReadableStreamToArray(result.stream);
    const ws = MockWebSocket.instances[0];
    const url = new URL(ws.url);
    expect(url.origin + url.pathname).toBe(
      'wss://api.elevenlabs.io/v1/speech-to-text/realtime',
    );
    expect(Object.fromEntries(url.searchParams)).toEqual({
      model_id: 'scribe_v3_live',
      audio_format: 'pcm_16000',
      commit_strategy: 'turn_prediction',
    });

    ws.open();
    ws.message({ message_type: 'session_started', session_id: 'session-1' });
    await flush();
    ws.message({ message_type: 'committed_transcript', text: 'Hello world.' });

    await expect(partsPromise).resolves.toEqual([
      { type: 'stream-start', warnings: [] },
      {
        type: 'transcript-final',
        id: 'session-1:0',
        text: 'Hello world.',
      },
      {
        type: 'finish',
        text: 'Hello world.',
        segments: [],
        language: undefined,
        durationInSeconds: undefined,
        providerMetadata: { elevenlabs: { sessionId: 'session-1' } },
      },
    ]);
    expect(result.response?.modelId).toBe('scribe_v3_live');
  });

  it('passes the Scribe v3 Live session options as query parameters', async () => {
    const provider = createElevenLabs({
      apiKey: 'test-api-key',
      webSocket: MockWebSocket,
    });

    const result = await provider.transcription('scribe_v3_live').doStream!({
      audio: convertArrayToReadableStream([]),
      inputAudioFormat: { type: 'audio/pcm', rate: 16000 },
      providerOptions: {
        elevenlabs: {
          streaming: {
            diarize: true,
            entityDetection: ['email_address', 'phone_number'],
            entityRedaction: 'pii',
            entityRedactionMode: 'entity_type',
            multilangMode: true,
          },
        },
      },
    });
    const url = new URL(MockWebSocket.instances[0].url);
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      diarize: 'true',
      entity_redaction: 'pii',
      entity_redaction_mode: 'entity_type',
      multilang_mode: 'true',
    });
    expect(url.searchParams.getAll('entity_detection')).toEqual([
      'email_address',
      'phone_number',
    ]);
    await result.stream.cancel();

    const editResult = await provider.transcription('scribe_v3_live').doStream!(
      {
        audio: convertArrayToReadableStream([]),
        inputAudioFormat: { type: 'audio/pcm', rate: 16000 },
        providerOptions: {
          elevenlabs: {
            streaming: { transcriptEdit: 'Write dates as YYYY-MM-DD' },
          },
        },
      },
    );
    expect(
      new URL(MockWebSocket.instances[1].url).searchParams.get(
        'transcript_edit',
      ),
    ).toBe('Write dates as YYYY-MM-DD');
    await editResult.stream.cancel();
  });

  it('returns diarized transcripts with merged speakers in provider metadata', async () => {
    vi.useFakeTimers();
    try {
      const result = await createElevenLabs({
        apiKey: 'test-api-key',
        webSocket: MockWebSocket,
      }).transcription('scribe_v3_live').doStream!({
        audio: convertArrayToReadableStream([new Uint8Array([1])]),
        inputAudioFormat: { type: 'audio/pcm', rate: 16000 },
        providerOptions: {
          elevenlabs: { streaming: { diarize: true } },
        },
      });

      let finished = false;
      const partsPromise = convertReadableStreamToArray(result.stream).then(
        parts => {
          finished = true;
          return parts;
        },
      );
      const ws = MockWebSocket.instances[0];
      ws.open();
      ws.message({ message_type: 'session_started', session_id: 'session-1' });
      await vi.advanceTimersByTimeAsync(0);
      const draftWords = [
        {
          text: 'Hello',
          start: null,
          end: null,
          type: 'word',
          speaker_id: null,
        },
      ];
      ws.message({
        message_type: 'partial_transcript',
        text: 'Hello',
        words: draftWords,
      });
      ws.message({
        message_type: 'committed_transcript',
        text: 'Hello there.',
        segment_index: 0,
      });
      ws.message({
        message_type: 'diarized_transcript',
        segment_index: 0,
        text: 'Hello there.',
        words: [
          { text: 'Hello', start: 0, end: 0.4, type: 'word', speaker_id: null },
          {
            text: 'there.',
            start: 0.5,
            end: 0.9,
            type: 'word',
            speaker_id: 'speaker_1',
          },
        ],
      });
      // The final commit has no text; ElevenLabs still sends its diarized event.
      ws.message({
        message_type: 'committed_transcript',
        text: '',
        segment_index: 1,
      });
      ws.message({
        message_type: 'diarized_transcript',
        segment_index: 1,
        text: '',
        words: [],
      });

      // Every diarized transcript has arrived, but a merge can still follow.
      await vi.advanceTimersByTimeAsync(4000);
      expect(finished).toBe(false);
      ws.message({
        message_type: 'speakers_merged',
        from_speaker_id: 'speaker_1',
        to_speaker_id: 'speaker_0',
      });

      await vi.advanceTimersByTimeAsync(999);
      expect(finished).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(finished).toBe(true);

      await expect(partsPromise).resolves.toEqual([
        { type: 'stream-start', warnings: [] },
        {
          type: 'transcript-partial',
          id: 'session-1:0',
          text: 'Hello',
          providerMetadata: { elevenlabs: { words: draftWords } },
        },
        {
          type: 'transcript-final',
          id: 'session-1:0',
          text: 'Hello there.',
          providerMetadata: { elevenlabs: { segmentIndex: 0 } },
        },
        {
          type: 'finish',
          text: 'Hello there.',
          segments: [],
          language: undefined,
          durationInSeconds: undefined,
          providerMetadata: {
            elevenlabs: {
              sessionId: 'session-1',
              diarizedTranscripts: [
                {
                  segment_index: 0,
                  text: 'Hello there.',
                  words: [
                    {
                      text: 'Hello',
                      start: 0,
                      end: 0.4,
                      type: 'word',
                      speaker_id: null,
                    },
                    {
                      text: 'there.',
                      start: 0.5,
                      end: 0.9,
                      type: 'word',
                      speaker_id: 'speaker_0',
                    },
                  ],
                },
              ],
            },
          },
        },
      ]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('drops per-character timing from diarized words', async () => {
    vi.useFakeTimers();
    try {
      const result = await createElevenLabs({
        apiKey: 'test-api-key',
        webSocket: MockWebSocket,
      }).transcription('scribe_v3_live').doStream!({
        audio: convertArrayToReadableStream([new Uint8Array([1])]),
        inputAudioFormat: { type: 'audio/pcm', rate: 16000 },
        providerOptions: {
          elevenlabs: { streaming: { diarize: true } },
        },
      });

      const partsPromise = convertReadableStreamToArray(result.stream);
      const ws = MockWebSocket.instances[0];
      ws.open();
      ws.message({ message_type: 'session_started', session_id: 'session-1' });
      await vi.advanceTimersByTimeAsync(0);
      ws.message({
        message_type: 'committed_transcript',
        text: 'Hi.',
        segment_index: 0,
      });
      ws.message({
        message_type: 'diarized_transcript',
        segment_index: 0,
        text: 'Hi.',
        words: [
          {
            text: 'Hi.',
            start: 0,
            end: 0.3,
            type: 'word',
            speaker_id: 'speaker_0',
            logprob: -0.1,
            characters: [{ text: 'H', start: 0, end: 0.1 }],
          },
        ],
      });
      await vi.advanceTimersByTimeAsync(5000);

      expect((await partsPromise).at(-1)).toEqual({
        type: 'finish',
        text: 'Hi.',
        segments: [],
        language: undefined,
        durationInSeconds: undefined,
        providerMetadata: {
          elevenlabs: {
            sessionId: 'session-1',
            diarizedTranscripts: [
              {
                segment_index: 0,
                text: 'Hi.',
                words: [
                  {
                    text: 'Hi.',
                    start: 0,
                    end: 0.3,
                    type: 'word',
                    speaker_id: 'speaker_0',
                    logprob: -0.1,
                  },
                ],
              },
            ],
          },
        },
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('waits for entity and redaction events that follow the final commit', async () => {
    const result = await createElevenLabs({
      apiKey: 'test-api-key',
      webSocket: MockWebSocket,
    }).transcription('scribe_v3_live').doStream!({
      audio: convertArrayToReadableStream([new Uint8Array([1])]),
      inputAudioFormat: { type: 'audio/pcm', rate: 16000 },
      providerOptions: {
        elevenlabs: {
          streaming: { entityDetection: 'all', entityRedaction: 'pii' },
        },
      },
    });

    const partsPromise = convertReadableStreamToArray(result.stream);
    const ws = MockWebSocket.instances[0];
    ws.open();
    ws.message({ message_type: 'session_started', session_id: 'session-1' });
    await flush();
    ws.message({
      message_type: 'committed_transcript',
      text: 'Call me at 555-0142.',
    });
    // Longer than the grace period that follows a final commit.
    await new Promise(resolve => setTimeout(resolve, 400));
    const entities = [
      {
        text: '555-0142',
        entity_type: 'phone_number',
        start_char: 11,
        end_char: 19,
      },
    ];
    ws.message({
      message_type: 'committed_transcript_entities',
      text: 'Call me at 555-0142.',
      entities,
    });
    ws.message({
      message_type: 'redacted_transcript',
      text: 'Call me at 555-0142.',
      redacted_text: 'Call me at {PHONE_NUMBER_0}.',
    });

    const parts = await partsPromise;
    expect(parts.at(-1)).toEqual({
      type: 'finish',
      text: 'Call me at 555-0142.',
      segments: [],
      language: undefined,
      durationInSeconds: undefined,
      providerMetadata: {
        elevenlabs: {
          sessionId: 'session-1',
          committedTranscriptEntities: [
            { text: 'Call me at 555-0142.', entities },
          ],
          redactedTranscripts: [
            {
              text: 'Call me at 555-0142.',
              redacted_text: 'Call me at {PHONE_NUMBER_0}.',
            },
          ],
        },
      },
    });
  });

  it('returns edited transcripts in provider metadata', async () => {
    const result = await createElevenLabs({
      apiKey: 'test-api-key',
      webSocket: MockWebSocket,
    }).transcription('scribe_v3_live').doStream!({
      audio: convertArrayToReadableStream([new Uint8Array([1])]),
      inputAudioFormat: { type: 'audio/pcm', rate: 16000 },
      providerOptions: {
        elevenlabs: {
          streaming: { transcriptEdit: 'Write dates as YYYY-MM-DD' },
        },
      },
    });

    const partsPromise = convertReadableStreamToArray(result.stream);
    const ws = MockWebSocket.instances[0];
    ws.open();
    ws.message({ message_type: 'session_started', session_id: 'session-1' });
    await flush();
    ws.message({
      message_type: 'committed_transcript',
      text: 'We meet on the 12th of July, 2026.',
    });
    ws.message({
      message_type: 'edited_transcript',
      text: 'We meet on the 12th of July, 2026.',
      edited_text: 'We meet on 2026-07-12.',
    });

    const parts = await partsPromise;
    expect(parts.at(-1)).toMatchObject({
      type: 'finish',
      text: 'We meet on the 12th of July, 2026.',
      providerMetadata: {
        elevenlabs: {
          editedTranscripts: [
            {
              text: 'We meet on the 12th of July, 2026.',
              edited_text: 'We meet on 2026-07-12.',
            },
          ],
        },
      },
    });
  });

  it('finishes after a timeout when an edited transcript never arrives', async () => {
    vi.useFakeTimers();
    try {
      const result = await createElevenLabs({
        apiKey: 'test-api-key',
        webSocket: MockWebSocket,
      }).transcription('scribe_v3_live').doStream!({
        audio: convertArrayToReadableStream([new Uint8Array([1])]),
        inputAudioFormat: { type: 'audio/pcm', rate: 16000 },
        providerOptions: {
          elevenlabs: {
            streaming: { transcriptEdit: 'Write dates as YYYY-MM-DD' },
          },
        },
      });

      let finished = false;
      const partsPromise = convertReadableStreamToArray(result.stream).then(
        parts => {
          finished = true;
          return parts;
        },
      );
      const ws = MockWebSocket.instances[0];
      ws.open();
      ws.message({ message_type: 'session_started', session_id: 'session-1' });
      await vi.advanceTimersByTimeAsync(0);
      ws.message({ message_type: 'committed_transcript', text: 'Hello' });

      await vi.advanceTimersByTimeAsync(4999);
      expect(finished).toBe(false);

      await vi.advanceTimersByTimeAsync(1);
      expect(finished).toBe(true);
      expect((await partsPromise).at(-1)).toEqual({
        type: 'finish',
        text: 'Hello',
        segments: [],
        language: undefined,
        durationInSeconds: undefined,
        providerMetadata: {
          elevenlabs: { sessionId: 'session-1', editedTranscripts: [] },
        },
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('fails at the follow-up deadline, without extending it, when a redacted transcript never arrives', async () => {
    vi.useFakeTimers();
    try {
      const result = await createElevenLabs({
        apiKey: 'test-api-key',
        webSocket: MockWebSocket,
      }).transcription('scribe_v3_live').doStream!({
        audio: convertArrayToReadableStream([new Uint8Array([1])]),
        inputAudioFormat: { type: 'audio/pcm', rate: 16000 },
        providerOptions: {
          elevenlabs: {
            streaming: { entityDetection: 'all', entityRedaction: 'pii' },
          },
        },
      });

      let settled: 'error' | 'finish' | undefined;
      const partsPromise = convertReadableStreamToArray(result.stream).then(
        parts => {
          settled = 'finish';
          return parts;
        },
        (error: unknown) => {
          settled = 'error';
          throw error;
        },
      );
      const assertion = expect(partsPromise).rejects.toThrow(
        'ElevenLabs realtime transcription ended without a redacted transcript for every committed transcript, so the result is not returned unredacted.',
      );
      const ws = MockWebSocket.instances[0];
      ws.open();
      ws.message({ message_type: 'session_started', session_id: 'session-1' });
      await vi.advanceTimersByTimeAsync(0);
      ws.message({ message_type: 'committed_transcript', text: 'Hello' });

      // The entities arrive late and the redacted transcript never does.
      await vi.advanceTimersByTimeAsync(4000);
      ws.message({
        message_type: 'committed_transcript_entities',
        text: 'Hello',
        entities: [],
      });
      await vi.advanceTimersByTimeAsync(999);
      expect(settled).toBeUndefined();

      await vi.advanceTimersByTimeAsync(1);
      expect(settled).toBe('error');
      await assertion;

      // An error event after the deadline changes nothing.
      ws.message({ message_type: 'error', error: 'Entity detection failed' });
      await vi.advanceTimersByTimeAsync(0);
      expect(ws.close).toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('fails when ElevenLabs closes the connection while a redacted transcript is pending', async () => {
    const result = await createElevenLabs({
      apiKey: 'test-api-key',
      webSocket: MockWebSocket,
    }).transcription('scribe_v3_live').doStream!({
      audio: convertArrayToReadableStream([new Uint8Array([1])]),
      inputAudioFormat: { type: 'audio/pcm', rate: 16000 },
      providerOptions: {
        elevenlabs: { streaming: { entityRedaction: 'pii' } },
      },
    });

    const partsPromise = convertReadableStreamToArray(result.stream);
    const ws = MockWebSocket.instances[0];
    ws.open();
    ws.message({ message_type: 'session_started', session_id: 'session-1' });
    await flush();
    ws.message({ message_type: 'committed_transcript', text: 'Call Jane.' });
    ws.message({ message_type: 'committed_transcript', text: 'Bye.' });
    ws.message({
      message_type: 'redacted_transcript',
      text: 'Bye.',
      redacted_text: 'Bye.',
    });
    ws.remoteClose();

    await expect(partsPromise).rejects.toThrow(
      'ended without a redacted transcript for every committed transcript',
    );
  });

  it('finishes once the final commit is edited, though an earlier segment was not', async () => {
    vi.useFakeTimers();
    try {
      const result = await createElevenLabs({
        apiKey: 'test-api-key',
        webSocket: MockWebSocket,
      }).transcription('scribe_v3_live').doStream!({
        audio: convertArrayToReadableStream([new Uint8Array([1])]),
        inputAudioFormat: { type: 'audio/pcm', rate: 16000 },
        providerOptions: {
          elevenlabs: {
            streaming: {
              commitStrategy: 'vad',
              transcriptEdit: 'Write numbers as digits.',
            },
          },
        },
      });

      let finished = false;
      const partsPromise = convertReadableStreamToArray(result.stream).then(
        parts => {
          finished = true;
          return parts;
        },
      );
      const ws = MockWebSocket.instances[0];
      ws.open();
      ws.message({ message_type: 'session_started', session_id: 'session-1' });
      // A segment committed before the input ends, which ElevenLabs does not
      // edit.
      ws.message({ message_type: 'committed_transcript', text: 'Hi there.' });
      await vi.advanceTimersByTimeAsync(0);
      ws.message({
        message_type: 'committed_transcript',
        text: 'I have two cats.',
      });
      await vi.advanceTimersByTimeAsync(400);
      ws.message({
        message_type: 'edited_transcript',
        text: 'I have two cats.',
        edited_text: 'I have 2 cats.',
      });

      await vi.advanceTimersByTimeAsync(250);
      expect(finished).toBe(true);
      expect((await partsPromise).at(-1)).toMatchObject({
        type: 'finish',
        text: 'Hi there. I have two cats.',
        providerMetadata: {
          elevenlabs: {
            editedTranscripts: [
              { text: 'I have two cats.', edited_text: 'I have 2 cats.' },
            ],
          },
        },
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('waits for the redaction of the final commit when an earlier commit has the same text', async () => {
    vi.useFakeTimers();
    try {
      const result = await createElevenLabs({
        apiKey: 'test-api-key',
        webSocket: MockWebSocket,
      }).transcription('scribe_v3_live').doStream!({
        audio: convertArrayToReadableStream([new Uint8Array([1])]),
        inputAudioFormat: { type: 'audio/pcm', rate: 16000 },
        providerOptions: {
          elevenlabs: {
            streaming: { commitStrategy: 'vad', entityRedaction: 'pii' },
          },
        },
      });

      let settled: 'error' | 'finish' | undefined;
      const partsPromise = convertReadableStreamToArray(result.stream).then(
        parts => {
          settled = 'finish';
          return parts;
        },
        (error: unknown) => {
          settled = 'error';
          throw error;
        },
      );
      const ws = MockWebSocket.instances[0];
      ws.open();
      ws.message({ message_type: 'session_started', session_id: 'session-1' });
      ws.message({ message_type: 'committed_transcript', text: 'Yes.' });
      await vi.advanceTimersByTimeAsync(0);
      ws.message({ message_type: 'committed_transcript', text: 'Yes.' });
      // The first commit's redaction arrives late, after the second commit.
      ws.message({
        message_type: 'redacted_transcript',
        text: 'Yes.',
        redacted_text: 'Yes.',
      });

      await vi.advanceTimersByTimeAsync(400);
      expect(settled).toBeUndefined();
      ws.message({
        message_type: 'redacted_transcript',
        text: 'Yes.',
        redacted_text: 'Yes.',
      });
      await vi.advanceTimersByTimeAsync(250);

      expect(settled).toBe('finish');
      expect((await partsPromise).at(-1)).toMatchObject({
        type: 'finish',
        providerMetadata: {
          elevenlabs: {
            redactedTranscripts: [
              { text: 'Yes.', redacted_text: 'Yes.' },
              { text: 'Yes.', redacted_text: 'Yes.' },
            ],
          },
        },
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('waits for an earlier commit redaction that arrives after the final commit redaction', async () => {
    vi.useFakeTimers();
    try {
      const result = await createElevenLabs({
        apiKey: 'test-api-key',
        webSocket: MockWebSocket,
      }).transcription('scribe_v3_live').doStream!({
        audio: convertArrayToReadableStream([new Uint8Array([1])]),
        inputAudioFormat: { type: 'audio/pcm', rate: 16000 },
        providerOptions: {
          elevenlabs: {
            streaming: { commitStrategy: 'vad', entityRedaction: 'pii' },
          },
        },
      });

      let settled: 'error' | 'finish' | undefined;
      const partsPromise = convertReadableStreamToArray(result.stream).then(
        parts => {
          settled = 'finish';
          return parts;
        },
        (error: unknown) => {
          settled = 'error';
          throw error;
        },
      );
      const ws = MockWebSocket.instances[0];
      ws.open();
      ws.message({ message_type: 'session_started', session_id: 'session-1' });
      ws.message({ message_type: 'committed_transcript', text: 'Call Jane.' });
      await vi.advanceTimersByTimeAsync(0);
      ws.message({ message_type: 'committed_transcript', text: 'Bye.' });
      ws.message({
        message_type: 'redacted_transcript',
        text: 'Bye.',
        redacted_text: 'Bye.',
      });

      await vi.advanceTimersByTimeAsync(400);
      expect(settled).toBeUndefined();
      ws.message({
        message_type: 'redacted_transcript',
        text: 'Call Jane.',
        redacted_text: 'Call {NAME_0}.',
      });
      await vi.advanceTimersByTimeAsync(250);

      expect(settled).toBe('finish');
      expect((await partsPromise).at(-1)).toMatchObject({
        type: 'finish',
        text: 'Call Jane. Bye.',
        providerMetadata: {
          elevenlabs: {
            redactedTranscripts: [
              { text: 'Bye.', redacted_text: 'Bye.' },
              { text: 'Call Jane.', redacted_text: 'Call {NAME_0}.' },
            ],
          },
        },
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('ignores follow-up events for a commit without text', async () => {
    vi.useFakeTimers();
    try {
      const result = await createElevenLabs({
        apiKey: 'test-api-key',
        webSocket: MockWebSocket,
      }).transcription('scribe_v3_live').doStream!({
        audio: convertArrayToReadableStream([new Uint8Array([1])]),
        inputAudioFormat: { type: 'audio/pcm', rate: 16000 },
        providerOptions: {
          elevenlabs: {
            streaming: { commitStrategy: 'vad', entityDetection: 'all' },
          },
        },
      });

      let finished = false;
      const partsPromise = convertReadableStreamToArray(result.stream).then(
        parts => {
          finished = true;
          return parts;
        },
      );
      const ws = MockWebSocket.instances[0];
      ws.open();
      ws.message({ message_type: 'session_started', session_id: 'session-1' });
      ws.message({ message_type: 'committed_transcript', text: '' });
      await vi.advanceTimersByTimeAsync(0);
      ws.message({ message_type: 'committed_transcript', text: 'Call Jane.' });
      ws.message({
        message_type: 'committed_transcript_entities',
        text: '',
        entities: [],
      });

      await vi.advanceTimersByTimeAsync(300);
      expect(finished).toBe(false);
      ws.message({
        message_type: 'committed_transcript_entities',
        text: 'Call Jane.',
        entities: [
          { text: 'Jane', entity_type: 'name', start_char: 5, end_char: 9 },
        ],
      });
      await vi.advanceTimersByTimeAsync(250);

      expect(finished).toBe(true);
      expect((await partsPromise).at(-1)).toMatchObject({
        type: 'finish',
        providerMetadata: {
          elevenlabs: {
            committedTranscriptEntities: [
              {
                text: 'Call Jane.',
                entities: [
                  {
                    text: 'Jane',
                    entity_type: 'name',
                    start_char: 5,
                    end_char: 9,
                  },
                ],
              },
            ],
          },
        },
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not re-arm the finish timer for a follow-up event after cancel', async () => {
    vi.useFakeTimers();
    try {
      const result = await createElevenLabs({
        apiKey: 'test-api-key',
        webSocket: MockWebSocket,
      }).transcription('scribe_v3_live').doStream!({
        audio: convertArrayToReadableStream([new Uint8Array([1])]),
        inputAudioFormat: { type: 'audio/pcm', rate: 16000 },
        providerOptions: {
          elevenlabs: { streaming: { diarize: true } },
        },
      });

      const reader = result.stream.getReader();
      const ws = MockWebSocket.instances[0];
      ws.open();
      ws.message({ message_type: 'session_started', session_id: 'session-1' });
      await vi.advanceTimersByTimeAsync(0);
      ws.message({
        message_type: 'committed_transcript',
        text: 'Hello',
        segment_index: 0,
      });
      await vi.advanceTimersByTimeAsync(0);
      expect(vi.getTimerCount()).toBe(1);

      await reader.cancel();
      expect(vi.getTimerCount()).toBe(0);
      ws.message({
        message_type: 'diarized_transcript',
        segment_index: 0,
        text: 'Hello',
        words: [],
      });
      await vi.advanceTimersByTimeAsync(0);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('finishes within the follow-up timeout when the last event arrives just before it', async () => {
    vi.useFakeTimers();
    try {
      const result = await createElevenLabs({
        apiKey: 'test-api-key',
        webSocket: MockWebSocket,
      }).transcription('scribe_v3_live').doStream!({
        audio: convertArrayToReadableStream([new Uint8Array([1])]),
        inputAudioFormat: { type: 'audio/pcm', rate: 16000 },
        providerOptions: {
          elevenlabs: {
            streaming: { transcriptEdit: 'Write dates as YYYY-MM-DD' },
          },
        },
      });

      let finished = false;
      const partsPromise = convertReadableStreamToArray(result.stream).then(
        parts => {
          finished = true;
          return parts;
        },
      );
      const ws = MockWebSocket.instances[0];
      ws.open();
      ws.message({ message_type: 'session_started', session_id: 'session-1' });
      await vi.advanceTimersByTimeAsync(0);
      ws.message({ message_type: 'committed_transcript', text: 'Hello' });

      await vi.advanceTimersByTimeAsync(4900);
      ws.message({
        message_type: 'edited_transcript',
        text: 'Hello',
        edited_text: 'Hello',
      });
      await vi.advanceTimersByTimeAsync(100);

      expect(finished).toBe(true);
      expect((await partsPromise).at(-1)).toMatchObject({
        type: 'finish',
        providerMetadata: {
          elevenlabs: {
            editedTranscripts: [{ text: 'Hello', edited_text: 'Hello' }],
          },
        },
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('returns the language of each committed transcript', async () => {
    const result = await createElevenLabs({
      apiKey: 'test-api-key',
      webSocket: MockWebSocket,
    }).transcription('scribe_v3_live').doStream!({
      audio: convertArrayToReadableStream([new Uint8Array([1])]),
      inputAudioFormat: { type: 'audio/pcm', rate: 16000 },
      providerOptions: {
        elevenlabs: {
          streaming: { includeLanguageDetection: true, multilangMode: true },
        },
      },
    });

    const partsPromise = convertReadableStreamToArray(result.stream);
    const ws = MockWebSocket.instances[0];
    ws.open();
    ws.message({ message_type: 'session_started', session_id: 'session-1' });
    await flush();
    ws.message({ message_type: 'committed_transcript', text: 'Thanks, John.' });
    ws.message({
      message_type: 'committed_transcript_with_timestamps',
      text: 'Thanks, John.',
      language_code: 'en',
      words: [{ text: 'Thanks,', start: 0, end: 0.4, type: 'word' }],
    });
    ws.message({ message_type: 'committed_transcript', text: 'Nos vemos.' });
    ws.message({
      message_type: 'committed_transcript_with_timestamps',
      text: 'Nos vemos.',
      language_code: 'es',
      words: [{ text: 'Nos', start: 1, end: 1.2, type: 'word' }],
    });
    // The final commit has no text and is not reported.
    ws.message({
      message_type: 'committed_transcript_with_timestamps',
      text: '',
      language_code: null,
    });
    ws.message({ message_type: 'committed_transcript', text: '' });

    expect((await partsPromise).at(-1)).toEqual({
      type: 'finish',
      text: 'Thanks, John. Nos vemos.',
      segments: [],
      language: 'es',
      durationInSeconds: undefined,
      providerMetadata: {
        elevenlabs: {
          sessionId: 'session-1',
          committedTranscriptsWithTimestamps: [
            { text: 'Thanks, John.', language_code: 'en' },
            { text: 'Nos vemos.', language_code: 'es' },
          ],
        },
      },
    });
  });

  it('detects language without returning timestamps unless requested', async () => {
    const result = await createElevenLabs({
      apiKey: 'test-api-key',
      webSocket: MockWebSocket,
    }).transcription('scribe_v2_realtime').doStream!({
      audio: convertArrayToReadableStream([new Uint8Array([1])]),
      inputAudioFormat: { type: 'audio/pcm', rate: 16000 },
      providerOptions: {
        elevenlabs: {
          streaming: {
            includeLanguageDetection: true,
            includeTimestamps: false,
          },
        },
      },
    });

    const partsPromise = convertReadableStreamToArray(result.stream);
    const ws = MockWebSocket.instances[0];
    const url = new URL(ws.url);
    expect(url.searchParams.get('include_language_detection')).toBe('true');
    expect(url.searchParams.get('include_timestamps')).toBe('true');

    ws.open();
    ws.message({ message_type: 'session_started', session_id: 'session-1' });
    await flush();
    ws.message({ message_type: 'committed_transcript', text: 'Hola' });
    ws.message({
      message_type: 'committed_transcript_with_timestamps',
      text: 'Hola',
      language_code: 'es',
      words: [{ text: 'Hola', start: 0, end: 0.4, type: 'word' }],
    });

    await expect(partsPromise).resolves.toEqual([
      { type: 'stream-start', warnings: [] },
      {
        type: 'transcript-final',
        id: 'session-1:0',
        text: 'Hola',
      },
      {
        type: 'finish',
        text: 'Hola',
        segments: [],
        language: 'es',
        durationInSeconds: undefined,
        providerMetadata: {
          elevenlabs: {
            sessionId: 'session-1',
            committedTranscriptsWithTimestamps: [
              { text: 'Hola', language_code: 'es' },
            ],
          },
        },
      },
    ]);
  });

  it('keeps the requested language when timestamps carry no language code', async () => {
    const result = await createElevenLabs({
      apiKey: 'test-api-key',
      webSocket: MockWebSocket,
    }).transcription('scribe_v3_live').doStream!({
      audio: convertArrayToReadableStream([new Uint8Array([1])]),
      inputAudioFormat: { type: 'audio/pcm', rate: 16000 },
      providerOptions: {
        elevenlabs: {
          languageCode: 'en',
          streaming: { includeTimestamps: true },
        },
      },
    });

    const partsPromise = convertReadableStreamToArray(result.stream);
    const ws = MockWebSocket.instances[0];
    ws.open();
    ws.message({ message_type: 'session_started', session_id: 'session-1' });
    await flush();
    ws.message({ message_type: 'committed_transcript', text: 'Hello' });
    // Without include_language_detection, ElevenLabs sends a null language.
    ws.message({
      message_type: 'committed_transcript_with_timestamps',
      text: 'Hello',
      language_code: null,
      words: [{ text: 'Hello', start: 0, end: 0.4, type: 'word' }],
    });

    expect((await partsPromise).at(-1)).toMatchObject({
      type: 'finish',
      text: 'Hello',
      language: 'en',
      providerMetadata: { elevenlabs: { sessionId: 'session-1' } },
    });
  });

  it('finishes with committed text when the socket closes before timestamps arrive', async () => {
    const result = await createElevenLabs({
      apiKey: 'test-api-key',
      webSocket: MockWebSocket,
    }).transcription('scribe_v2_realtime').doStream!({
      audio: convertArrayToReadableStream([new Uint8Array([1])]),
      inputAudioFormat: { type: 'audio/pcm', rate: 16000 },
      providerOptions: {
        elevenlabs: { streaming: { includeTimestamps: true } },
      },
    });

    const partsPromise = convertReadableStreamToArray(result.stream);
    const ws = MockWebSocket.instances[0];
    ws.open();
    ws.message({ message_type: 'session_started', session_id: 'session-1' });
    await flush();
    ws.message({ message_type: 'committed_transcript', text: 'Hello' });
    ws.remoteClose();

    await expect(partsPromise).resolves.toEqual([
      { type: 'stream-start', warnings: [] },
      {
        type: 'transcript-final',
        id: 'session-1:0',
        text: 'Hello',
      },
      {
        type: 'finish',
        text: 'Hello',
        segments: [],
        language: undefined,
        durationInSeconds: undefined,
        providerMetadata: { elevenlabs: { sessionId: 'session-1' } },
      },
    ]);
  });

  it('finishes a timestamp-only response to the final commit', async () => {
    const result = await createElevenLabs({
      apiKey: 'test-api-key',
      webSocket: MockWebSocket,
    }).transcription('scribe_v2_realtime').doStream!({
      audio: convertArrayToReadableStream([new Uint8Array([1])]),
      inputAudioFormat: { type: 'audio/pcm', rate: 16000 },
      providerOptions: {
        elevenlabs: { streaming: { includeTimestamps: true } },
      },
    });

    const partsPromise = convertReadableStreamToArray(result.stream);
    const ws = MockWebSocket.instances[0];
    ws.open();
    ws.message({ message_type: 'session_started', session_id: 'session-1' });
    await flush();
    ws.message({
      message_type: 'committed_transcript_with_timestamps',
      text: 'Hello',
      language_code: 'en',
      words: [{ text: 'Hello', start: 0, end: 0.4, type: 'word' }],
    });

    await expect(partsPromise).resolves.toEqual([
      { type: 'stream-start', warnings: [] },
      {
        type: 'transcript-final',
        id: 'session-1:0',
        text: 'Hello',
        startSecond: 0,
        endSecond: 0.4,
      },
      {
        type: 'finish',
        text: 'Hello',
        segments: [{ text: 'Hello', startSecond: 0, endSecond: 0.4 }],
        language: 'en',
        durationInSeconds: 0.4,
        providerMetadata: { elevenlabs: { sessionId: 'session-1' } },
      },
    ]);
  });

  it('waits for follow-up events after a timestamp-only final commit', async () => {
    vi.useFakeTimers();
    try {
      const result = await createElevenLabs({
        apiKey: 'test-api-key',
        webSocket: MockWebSocket,
      }).transcription('scribe_v3_live').doStream!({
        audio: convertArrayToReadableStream([new Uint8Array([1])]),
        inputAudioFormat: { type: 'audio/pcm', rate: 16000 },
        providerOptions: {
          elevenlabs: {
            streaming: {
              includeTimestamps: true,
              transcriptEdit: 'Write numbers as digits.',
            },
          },
        },
      });

      let finished = false;
      const partsPromise = convertReadableStreamToArray(result.stream).then(
        parts => {
          finished = true;
          return parts;
        },
      );
      const ws = MockWebSocket.instances[0];
      ws.open();
      ws.message({ message_type: 'session_started', session_id: 'session-1' });
      await vi.advanceTimersByTimeAsync(0);
      ws.message({
        message_type: 'committed_transcript_with_timestamps',
        text: 'I have two cats.',
        language_code: 'en',
        words: [{ text: 'I', start: 0, end: 0.1, type: 'word' }],
      });

      await vi.advanceTimersByTimeAsync(400);
      expect(finished).toBe(false);
      ws.message({
        message_type: 'edited_transcript',
        text: 'I have two cats.',
        edited_text: 'I have 2 cats.',
      });
      await vi.advanceTimersByTimeAsync(250);

      expect(finished).toBe(true);
      expect((await partsPromise).at(-1)).toMatchObject({
        type: 'finish',
        text: 'I have two cats.',
        providerMetadata: {
          elevenlabs: {
            editedTranscripts: [
              { text: 'I have two cats.', edited_text: 'I have 2 cats.' },
            ],
          },
        },
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('pairs timestamps with their commit after an empty commit', async () => {
    vi.useFakeTimers();
    try {
      const result = await createElevenLabs({
        apiKey: 'test-api-key',
        webSocket: MockWebSocket,
      }).transcription('scribe_v3_live').doStream!({
        audio: convertArrayToReadableStream([new Uint8Array([1])]),
        inputAudioFormat: { type: 'audio/pcm', rate: 16000 },
        providerOptions: {
          elevenlabs: {
            streaming: {
              includeTimestamps: true,
              transcriptEdit: 'Write numbers as digits.',
            },
          },
        },
      });

      let finished = false;
      const partsPromise = convertReadableStreamToArray(result.stream).then(
        parts => {
          finished = true;
          return parts;
        },
      );
      const ws = MockWebSocket.instances[0];
      ws.open();
      ws.message({ message_type: 'session_started', session_id: 'session-1' });
      await vi.advanceTimersByTimeAsync(0);
      ws.message({ message_type: 'committed_transcript', text: '' });
      ws.message({
        message_type: 'committed_transcript_with_timestamps',
        text: '',
        language_code: null,
      });
      ws.message({
        message_type: 'committed_transcript',
        text: 'I have two cats.',
      });
      ws.message({
        message_type: 'committed_transcript_with_timestamps',
        text: 'I have two cats.',
        language_code: null,
        words: [{ text: 'I', start: 0, end: 0.1, type: 'word' }],
      });
      ws.message({
        message_type: 'edited_transcript',
        text: 'I have two cats.',
        edited_text: 'I have 2 cats.',
      });

      // Nothing else is pending, so only the grace period remains.
      await vi.advanceTimersByTimeAsync(250);
      expect(finished).toBe(true);
      const parts = await partsPromise;
      expect(parts.filter(part => part.type === 'transcript-final')).toEqual([
        {
          type: 'transcript-final',
          id: 'session-1:0',
          text: 'I have two cats.',
        },
      ]);
      expect(parts.at(-1)).toMatchObject({
        type: 'finish',
        text: 'I have two cats.',
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('pairs timestamps with their commit after a timestamp-only commit', async () => {
    const result = await createElevenLabs({
      apiKey: 'test-api-key',
      webSocket: MockWebSocket,
    }).transcription('scribe_v2_realtime').doStream!({
      audio: convertArrayToReadableStream([new Uint8Array([1])]),
      inputAudioFormat: { type: 'audio/pcm', rate: 16000 },
      providerOptions: {
        elevenlabs: { streaming: { includeTimestamps: true } },
      },
    });

    const partsPromise = convertReadableStreamToArray(result.stream);
    const ws = MockWebSocket.instances[0];
    ws.open();
    ws.message({ message_type: 'session_started', session_id: 'session-1' });
    await flush();
    ws.message({
      message_type: 'committed_transcript_with_timestamps',
      text: 'Hello.',
      words: [{ text: 'Hello.', start: 0, end: 0.4, type: 'word' }],
    });
    ws.message({ message_type: 'committed_transcript', text: 'Goodbye.' });
    ws.message({
      message_type: 'committed_transcript_with_timestamps',
      text: 'Goodbye.',
      words: [{ text: 'Goodbye.', start: 1, end: 1.4, type: 'word' }],
    });

    const parts = await partsPromise;
    expect(
      parts
        .filter(part => part.type === 'transcript-final')
        .map(part => part.text),
    ).toEqual(['Hello.', 'Goodbye.']);
    expect(parts.at(-1)).toMatchObject({
      type: 'finish',
      text: 'Hello. Goodbye.',
    });
  });

  it('keeps the segment index on the final part of a timestamp-only commit', async () => {
    const result = await createElevenLabs({
      apiKey: 'test-api-key',
      webSocket: MockWebSocket,
    }).transcription('scribe_v3_live').doStream!({
      audio: convertArrayToReadableStream([new Uint8Array([1])]),
      inputAudioFormat: { type: 'audio/pcm', rate: 16000 },
      providerOptions: {
        elevenlabs: {
          streaming: { includeTimestamps: true },
        },
      },
    });

    const partsPromise = convertReadableStreamToArray(result.stream);
    const ws = MockWebSocket.instances[0];
    ws.open();
    ws.message({ message_type: 'session_started', session_id: 'session-1' });
    await flush();
    ws.message({
      message_type: 'committed_transcript_with_timestamps',
      segment_index: 7,
      text: 'Hello',
      words: [{ text: 'Hello', start: 0, end: 0.4, type: 'word' }],
    });

    expect((await partsPromise)[1]).toEqual({
      type: 'transcript-final',
      id: 'session-1:0',
      text: 'Hello',
      startSecond: 0,
      endSecond: 0.4,
      providerMetadata: { elevenlabs: { segmentIndex: 7 } },
    });
  });

  it('drains commits received after the input ends and correlates partial IDs', async () => {
    const result = await createElevenLabs({
      apiKey: 'test-api-key',
      webSocket: MockWebSocket,
    }).transcription('scribe_v2_realtime').doStream!({
      audio: convertArrayToReadableStream([new Uint8Array([1])]),
      inputAudioFormat: { type: 'audio/pcm', rate: 16000 },
    });

    const partsPromise = convertReadableStreamToArray(result.stream);
    const ws = MockWebSocket.instances[0];
    ws.open();
    ws.message({ message_type: 'session_started', session_id: 'session-1' });
    await flush();

    ws.message({ message_type: 'partial_transcript', text: 'First' });
    ws.message({ message_type: 'committed_transcript', text: ' First  ' });
    await flush();
    expect(ws.close).not.toHaveBeenCalled();

    // A server-initiated VAD/36-second commit can arrive just before the
    // explicit final commit. The first one must not finish the stream early.
    ws.message({ message_type: 'partial_transcript', text: 'Second' });
    ws.message({ message_type: 'committed_transcript', text: ' Second ' });

    await expect(partsPromise).resolves.toEqual([
      { type: 'stream-start', warnings: [] },
      {
        type: 'transcript-partial',
        id: 'session-1:0',
        text: 'First',
      },
      {
        type: 'transcript-final',
        id: 'session-1:0',
        text: 'First',
      },
      {
        type: 'transcript-partial',
        id: 'session-1:1',
        text: 'Second',
      },
      {
        type: 'transcript-final',
        id: 'session-1:1',
        text: 'Second',
      },
      {
        type: 'finish',
        text: 'First Second',
        segments: [],
        language: undefined,
        durationInSeconds: undefined,
        providerMetadata: { elevenlabs: { sessionId: 'session-1' } },
      },
    ]);
  });

  it('handles legacy final transcript event variants', async () => {
    const result = await createElevenLabs({
      apiKey: 'test-api-key',
      webSocket: MockWebSocket,
    }).transcription('scribe_v2_realtime').doStream!({
      audio: convertArrayToReadableStream([new Uint8Array([1])]),
      inputAudioFormat: { type: 'audio/pcm', rate: 16000 },
      providerOptions: {
        elevenlabs: { streaming: { includeTimestamps: true } },
      },
    });

    const partsPromise = convertReadableStreamToArray(result.stream);
    const ws = MockWebSocket.instances[0];
    ws.open();
    ws.message({ message_type: 'session_started', session_id: 'session-1' });
    await flush();
    ws.message({ message_type: 'final_transcript', text: 'Legacy final' });
    ws.message({
      message_type: 'final_transcript_with_timestamps',
      text: 'Legacy final',
      language_code: 'en',
      words: [{ text: 'Legacy final', start: 0, end: 0.5, type: 'word' }],
    });

    await expect(partsPromise).resolves.toEqual([
      { type: 'stream-start', warnings: [] },
      {
        type: 'transcript-final',
        id: 'session-1:0',
        text: 'Legacy final',
      },
      {
        type: 'finish',
        text: 'Legacy final',
        segments: [{ text: 'Legacy final', startSecond: 0, endSecond: 0.5 }],
        language: 'en',
        durationInSeconds: 0.5,
        providerMetadata: { elevenlabs: { sessionId: 'session-1' } },
      },
    ]);
  });

  it('finishes normally when the final empty commit is rejected', async () => {
    let audioController: ReadableStreamDefaultController<Uint8Array>;
    const audio = new ReadableStream<Uint8Array>({
      start(controller) {
        audioController = controller;
        controller.enqueue(new Uint8Array([1]));
      },
    });
    const result = await createElevenLabs({
      apiKey: 'test-api-key',
      webSocket: MockWebSocket,
    }).transcription('scribe_v2_realtime').doStream!({
      audio,
      inputAudioFormat: { type: 'audio/pcm', rate: 16000 },
    });

    const partsPromise = convertReadableStreamToArray(result.stream);
    const ws = MockWebSocket.instances[0];
    ws.open();
    ws.message({ message_type: 'session_started', session_id: 'session-1' });
    await flush();
    ws.message({ message_type: 'committed_transcript', text: 'Already done' });
    audioController!.close();
    await flush();
    ws.message({
      message_type: 'insufficient_audio_activity',
      error: 'not enough audio',
    });

    await expect(partsPromise).resolves.toEqual([
      { type: 'stream-start', warnings: [] },
      {
        type: 'transcript-final',
        id: 'session-1:0',
        text: 'Already done',
      },
      {
        type: 'finish',
        text: 'Already done',
        segments: [],
        language: undefined,
        durationInSeconds: undefined,
        providerMetadata: { elevenlabs: { sessionId: 'session-1' } },
      },
    ]);
  });

  it('waits for pending follow-up events when the final empty commit is rejected', async () => {
    let audioController: ReadableStreamDefaultController<Uint8Array>;
    const audio = new ReadableStream<Uint8Array>({
      start(controller) {
        audioController = controller;
        controller.enqueue(new Uint8Array([1]));
      },
    });
    const result = await createElevenLabs({
      apiKey: 'test-api-key',
      webSocket: MockWebSocket,
    }).transcription('scribe_v3_live').doStream!({
      audio,
      inputAudioFormat: { type: 'audio/pcm', rate: 16000 },
      providerOptions: {
        elevenlabs: {
          streaming: {
            commitStrategy: 'vad',
            transcriptEdit: 'Write numbers as digits.',
          },
        },
      },
    });

    const partsPromise = convertReadableStreamToArray(result.stream);
    const ws = MockWebSocket.instances[0];
    ws.open();
    ws.message({ message_type: 'session_started', session_id: 'session-1' });
    await flush();
    ws.message({
      message_type: 'committed_transcript',
      text: 'Call me at one.',
    });
    audioController!.close();
    await flush();
    ws.message({
      message_type: 'insufficient_audio_activity',
      error: 'not enough audio',
    });
    ws.message({
      message_type: 'edited_transcript',
      text: 'Call me at one.',
      edited_text: 'Call me at 1.',
    });

    expect((await partsPromise).at(-1)).toEqual({
      type: 'finish',
      text: 'Call me at one.',
      segments: [],
      language: undefined,
      durationInSeconds: undefined,
      providerMetadata: {
        elevenlabs: {
          sessionId: 'session-1',
          editedTranscripts: [
            { text: 'Call me at one.', edited_text: 'Call me at 1.' },
          ],
        },
      },
    });
  });

  it('errors when the upstream closes before the final commit', async () => {
    const result = await createElevenLabs({
      apiKey: 'test-api-key',
      webSocket: MockWebSocket,
    }).transcription('scribe_v2_realtime').doStream!({
      audio: new ReadableStream<Uint8Array>(),
      inputAudioFormat: { type: 'audio/pcm', rate: 16000 },
    });

    const partsPromise = convertReadableStreamToArray(result.stream);
    const ws = MockWebSocket.instances[0];
    ws.open();
    ws.message({ message_type: 'session_started', session_id: 'session-1' });
    ws.remoteClose();

    await expect(partsPromise).rejects.toThrow(
      'ElevenLabs realtime transcription stream closed before completion',
    );
  });

  it('includes the close code and reason when the upstream closes early', async () => {
    const result = await createElevenLabs({
      apiKey: 'test-api-key',
      webSocket: MockWebSocket,
    }).transcription('scribe_v3_live').doStream!({
      audio: new ReadableStream<Uint8Array>(),
      inputAudioFormat: { type: 'audio/pcm', rate: 16000 },
    });

    const partsPromise = convertReadableStreamToArray(result.stream);
    const ws = MockWebSocket.instances[0];
    ws.open();
    ws.message({ message_type: 'session_started', session_id: 'session-1' });
    ws.remoteClose({ code: 1011, reason: 'internal error' });

    await expect(partsPromise).rejects.toThrow(
      'ElevenLabs realtime transcription stream closed before completion (code 1011: internal error).',
    );
  });

  it('supports 8 kHz mu-law input', async () => {
    const model = createElevenLabs({
      apiKey: 'test-api-key',
      webSocket: MockWebSocket,
    }).transcription('scribe_v2_realtime');
    const result = await model.doStream!({
      audio: convertArrayToReadableStream([new Uint8Array([1])]),
      inputAudioFormat: { type: 'audio/pcmu', rate: 8000 },
    });

    const partsPromise = convertReadableStreamToArray(result.stream);
    const ws = MockWebSocket.instances[0];
    expect(new URL(ws.url).searchParams.get('audio_format')).toBe('ulaw_8000');
    ws.open();
    ws.message({ message_type: 'session_started', session_id: 'session-1' });
    await flush();
    ws.message({ message_type: 'committed_transcript', text: 'Hello' });
    await expect(partsPromise).resolves.toBeDefined();
  });

  it('defaults PCM input without a rate to 16 kHz', async () => {
    const model = createElevenLabs({
      apiKey: 'test-api-key',
      webSocket: MockWebSocket,
    }).transcription('scribe_v2_realtime');
    const result = await model.doStream!({
      audio: convertArrayToReadableStream([]),
      inputAudioFormat: { type: 'audio/pcm' },
    });

    const partsPromise = convertReadableStreamToArray(result.stream);
    const ws = MockWebSocket.instances[0];
    expect(new URL(ws.url).searchParams.get('audio_format')).toBe('pcm_16000');
    ws.open();
    ws.message({ message_type: 'session_started', session_id: 'session-1' });
    await flush();
    ws.message({ message_type: 'committed_transcript', text: 'Hello' });
    await expect(partsPromise).resolves.toBeDefined();
  });

  it('rejects non-realtime models and unsupported input formats', async () => {
    await expect(
      createElevenLabs({
        apiKey: 'test-api-key',
        webSocket: MockWebSocket,
      }).transcription('scribe_v2').doStream!({
        audio: convertArrayToReadableStream([]),
        inputAudioFormat: { type: 'audio/pcm', rate: 16000 },
      }),
    ).rejects.toBeInstanceOf(UnsupportedFunctionalityError);

    await expect(
      createElevenLabs({
        apiKey: 'test-api-key',
        webSocket: MockWebSocket,
      }).transcription('scribe_v2_realtime').doStream!({
        audio: convertArrayToReadableStream([]),
        inputAudioFormat: { type: 'audio/pcm', rate: 32000 },
      }),
    ).rejects.toThrow('ElevenLabs realtime transcription supports');
  });

  it('rejects turn prediction before connecting on a model that does not predict turns', async () => {
    await expect(
      createElevenLabs({
        apiKey: 'test-api-key',
        webSocket: MockWebSocket,
      }).transcription('scribe_v2_realtime').doStream!({
        audio: convertArrayToReadableStream([]),
        inputAudioFormat: { type: 'audio/pcm', rate: 16000 },
        providerOptions: {
          elevenlabs: { streaming: { commitStrategy: 'turn_prediction' } },
        },
      }),
    ).rejects.toThrow(
      "providerOptions.elevenlabs.streaming.commitStrategy 'turn_prediction' is not supported by scribe_v2_realtime. Use 'vad' or 'manual'.",
    );
    expect(MockWebSocket.instances).toHaveLength(0);
  });

  it('rejects background filtering together with timestamps', async () => {
    await expect(
      createElevenLabs({
        apiKey: 'test-api-key',
        webSocket: MockWebSocket,
      }).transcription('scribe_v2_realtime').doStream!({
        audio: convertArrayToReadableStream([]),
        inputAudioFormat: { type: 'audio/pcm', rate: 16000 },
        providerOptions: {
          elevenlabs: {
            streaming: {
              filterBackgroundAudio: true,
              includeTimestamps: true,
            },
          },
        },
      }),
    ).rejects.toThrow('cannot be combined');
  });

  it('rejects background filtering together with language detection', async () => {
    await expect(
      createElevenLabs({
        apiKey: 'test-api-key',
        webSocket: MockWebSocket,
      }).transcription('scribe_v2_realtime').doStream!({
        audio: convertArrayToReadableStream([]),
        inputAudioFormat: { type: 'audio/pcm', rate: 16000 },
        providerOptions: {
          elevenlabs: {
            streaming: {
              filterBackgroundAudio: true,
              includeLanguageDetection: true,
            },
          },
        },
      }),
    ).rejects.toThrow('cannot be combined');
  });

  it('accepts explicit null values in realtime provider options', async () => {
    const result = await createElevenLabs({
      apiKey: 'test-api-key',
      webSocket: MockWebSocket,
    }).transcription('scribe_v2_realtime').doStream!({
      audio: convertArrayToReadableStream([]),
      inputAudioFormat: { type: 'audio/pcm', rate: 16000 },
      providerOptions: {
        elevenlabs: {
          streaming: {
            commitStrategy: null,
            diarize: null,
            enableLogging: null,
            entityDetection: null,
            entityRedaction: null,
            entityRedactionMode: null,
            filterBackgroundAudio: null,
            includeLanguageDetection: null,
            includeTimestamps: null,
            keyterms: null,
            minSilenceDurationMs: null,
            minSpeechDurationMs: null,
            multilangMode: null,
            noVerbatim: null,
            previousText: null,
            secondaryLanguages: null,
            transcriptEdit: null,
            vadSilenceThresholdSecs: null,
            vadThreshold: null,
          },
        },
      },
    });

    const url = new URL(MockWebSocket.instances[0].url);
    expect(Object.fromEntries(url.searchParams)).toEqual({
      model_id: 'scribe_v2_realtime',
      audio_format: 'pcm_16000',
    });
    await result.stream.cancel();
  });

  it('warns about batch-only provider options', async () => {
    const result = await createElevenLabs({
      apiKey: 'test-api-key',
      webSocket: MockWebSocket,
    }).transcription('scribe_v2_realtime').doStream!({
      audio: convertArrayToReadableStream([new Uint8Array([1])]),
      inputAudioFormat: { type: 'audio/pcm', rate: 16000 },
      providerOptions: {
        elevenlabs: {
          diarize: true,
          numSpeakers: 2,
          numbersFormat: 'words',
          secondaryLanguageCodes: ['es'],
        },
      },
    });

    const partsPromise = convertReadableStreamToArray(result.stream);
    const ws = MockWebSocket.instances[0];
    ws.open();
    ws.message({ message_type: 'session_started', session_id: 'session-1' });
    await flush();
    ws.message({ message_type: 'committed_transcript', text: 'Hello' });
    const parts = await partsPromise;
    expect(parts[0]).toEqual({
      type: 'stream-start',
      warnings: [
        {
          type: 'unsupported',
          feature: 'providerOptions.elevenlabs.diarize',
          details:
            'ElevenLabs realtime transcription does not support diarize. Realtime diarization is providerOptions.elevenlabs.streaming.diarize, on the realtime models that support it.',
        },
        {
          type: 'unsupported',
          feature: 'providerOptions.elevenlabs.numSpeakers',
          details:
            'ElevenLabs realtime transcription does not support numSpeakers.',
        },
        {
          type: 'unsupported',
          feature: 'providerOptions.elevenlabs.numbersFormat',
          details:
            'ElevenLabs realtime transcription does not support numbersFormat.',
        },
        {
          type: 'unsupported',
          feature: 'providerOptions.elevenlabs.secondaryLanguageCodes',
          details:
            'ElevenLabs realtime transcription reads secondary languages from providerOptions.elevenlabs.streaming.secondaryLanguages.',
        },
      ],
    });
  });

  it('errors the stream with the provider error message', async () => {
    const result = await createElevenLabs({
      apiKey: 'test-api-key',
      webSocket: MockWebSocket,
    }).transcription('scribe_v2_realtime').doStream!({
      audio: convertArrayToReadableStream([new Uint8Array([1])]),
      inputAudioFormat: { type: 'audio/pcm', rate: 16000 },
    });

    const partsPromise = convertReadableStreamToArray(result.stream);
    const ws = MockWebSocket.instances[0];
    ws.open();
    ws.message({ message_type: 'session_started', session_id: 'session-1' });
    const assertion = expect(partsPromise).rejects.toThrow('quota exhausted');
    ws.message({ message_type: 'quota_exceeded', error: 'quota exhausted' });
    await assertion;
    expect(ws.close).toHaveBeenCalled();
  });

  it.each([
    { messageType: 'auth_error', isRetryable: false },
    { messageType: 'invalid_request', isRetryable: false },
    { messageType: 'quota_exceeded', isRetryable: false },
    { messageType: 'rate_limited', isRetryable: true },
    { messageType: 'queue_overflow', isRetryable: true },
    { messageType: 'resource_exhausted', isRetryable: true },
    { messageType: 'transcriber_error', isRetryable: true },
    { messageType: 'error', isRetryable: true },
  ])(
    'errors with an API call error that carries the $messageType event',
    async ({ messageType, isRetryable }) => {
      const result = await createElevenLabs({
        apiKey: 'test-api-key',
        webSocket: MockWebSocket,
      }).transcription('scribe_v3_live').doStream!({
        audio: convertArrayToReadableStream([new Uint8Array([1])]),
        inputAudioFormat: { type: 'audio/pcm', rate: 16000 },
      });

      const partsPromise = convertReadableStreamToArray(result.stream);
      const ws = MockWebSocket.instances[0];
      ws.open();
      const event = { message_type: messageType, error: 'Provider message.' };
      const assertion = partsPromise.then(
        () => undefined,
        (error: unknown) => error,
      );
      ws.message(event);
      const error = await assertion;

      expect(APICallError.isInstance(error)).toBe(true);
      expect(error).toMatchObject({
        message: 'Provider message.',
        url: 'wss://api.elevenlabs.io/v1/speech-to-text/realtime',
        data: event,
        responseBody: JSON.stringify(event),
        isRetryable,
      });
    },
  );

  it('keeps caller-supplied query values off the error', async () => {
    const result = await createElevenLabs({
      apiKey: 'test-api-key',
      webSocket: MockWebSocket,
    }).transcription('scribe_v3_live').doStream!({
      audio: convertArrayToReadableStream([new Uint8Array([1])]),
      inputAudioFormat: { type: 'audio/pcm', rate: 16000 },
      providerOptions: {
        elevenlabs: {
          languageCode: 'en',
          streaming: {
            keyterms: ['Project Bluebird'],
            transcriptEdit: 'Write dates as YYYY-MM-DD.',
          },
        },
      },
    });

    const partsPromise = convertReadableStreamToArray(result.stream).then(
      () => undefined,
      (error: unknown) => error,
    );
    const ws = MockWebSocket.instances[0];
    expect(new URL(ws.url).searchParams.get('keyterms')).toBe(
      'Project Bluebird',
    );
    ws.open();
    ws.message({ message_type: 'rate_limited', error: 'Too many requests.' });
    const error = (await partsPromise) as APICallError;

    expect(error.url).toBe(
      'wss://api.elevenlabs.io/v1/speech-to-text/realtime',
    );
    expect(JSON.stringify(error)).not.toContain('Bluebird');
    expect(JSON.stringify(error)).not.toContain('YYYY');
  });

  it('fails with the provider message for an unknown error type', async () => {
    const result = await createElevenLabs({
      apiKey: 'test-api-key',
      webSocket: MockWebSocket,
    }).transcription('scribe_v3_live').doStream!({
      audio: convertArrayToReadableStream([new Uint8Array([1])]),
      inputAudioFormat: { type: 'audio/pcm', rate: 16000 },
    });

    const partsPromise = convertReadableStreamToArray(result.stream).then(
      () => undefined,
      (error: unknown) => error,
    );
    const ws = MockWebSocket.instances[0];
    ws.open();
    ws.message({ message_type: 'session_started', session_id: 'session-1' });
    await flush();
    const event = {
      message_type: 'model_overloaded',
      error: 'The model is overloaded.',
    };
    ws.message(event);
    const error = await partsPromise;

    expect(APICallError.isInstance(error)).toBe(true);
    expect(error).toMatchObject({
      message: 'The model is overloaded.',
      data: event,
      isRetryable: false,
    });
  });

  it('fails with a generic message for an error event without one', async () => {
    const result = await createElevenLabs({
      apiKey: 'test-api-key',
      webSocket: MockWebSocket,
    }).transcription('scribe_v3_live').doStream!({
      audio: convertArrayToReadableStream([new Uint8Array([1])]),
      inputAudioFormat: { type: 'audio/pcm', rate: 16000 },
    });

    const partsPromise = convertReadableStreamToArray(result.stream).then(
      () => undefined,
      (error: unknown) => error,
    );
    const ws = MockWebSocket.instances[0];
    ws.open();
    ws.message({ message_type: 'transcriber_error' });
    const error = await partsPromise;

    expect(APICallError.isInstance(error)).toBe(true);
    expect(error).toMatchObject({
      message: 'ElevenLabs realtime transcription error',
      isRetryable: true,
    });
  });

  it.each([
    [{ code: 1011 }, '(code 1011)'],
    [{ reason: 'Server shutting down' }, '(Server shutting down)'],
    [{}, ''],
  ])('reports a close with %j as %s', async (closeEvent, suffix) => {
    const result = await createElevenLabs({
      apiKey: 'test-api-key',
      webSocket: MockWebSocket,
    }).transcription('scribe_v3_live').doStream!({
      audio: new ReadableStream<Uint8Array>(),
      inputAudioFormat: { type: 'audio/pcm', rate: 16000 },
    });

    const partsPromise = convertReadableStreamToArray(result.stream);
    const ws = MockWebSocket.instances[0];
    ws.open();
    ws.message({ message_type: 'session_started', session_id: 'session-1' });
    ws.remoteClose(closeEvent);

    await expect(partsPromise).rejects.toThrow(
      `ElevenLabs realtime transcription stream closed before completion${
        suffix === '' ? '' : ` ${suffix}`
      }.`,
    );
  });

  it('keeps a turn probability of 0 and omits a null one', async () => {
    const result = await createElevenLabs({
      apiKey: 'test-api-key',
      webSocket: MockWebSocket,
    }).transcription('scribe_v3_live').doStream!({
      audio: convertArrayToReadableStream([new Uint8Array([1])]),
      inputAudioFormat: { type: 'audio/pcm', rate: 16000 },
    });

    const partsPromise = convertReadableStreamToArray(result.stream);
    const ws = MockWebSocket.instances[0];
    ws.open();
    ws.message({ message_type: 'session_started', session_id: 'session-1' });
    await flush();
    ws.message({
      message_type: 'partial_transcript',
      text: 'My',
      turn_probability: 0,
    });
    ws.message({
      message_type: 'partial_transcript',
      text: 'My phone',
      turn_probability: null,
    });
    ws.message({ message_type: 'committed_transcript', text: 'My phone.' });

    const parts = await partsPromise;
    expect(parts[1]).toEqual({
      type: 'transcript-partial',
      id: 'session-1:0',
      text: 'My',
      providerMetadata: { elevenlabs: { turnProbability: 0 } },
    });
    expect(parts[2]).toEqual({
      type: 'transcript-partial',
      id: 'session-1:0',
      text: 'My phone',
    });
  });

  it('returns provider warnings in provider metadata', async () => {
    const result = await createElevenLabs({
      apiKey: 'test-api-key',
      webSocket: MockWebSocket,
    }).transcription('scribe_v3_live').doStream!({
      audio: convertArrayToReadableStream([new Uint8Array([1])]),
      inputAudioFormat: { type: 'audio/pcm', rate: 16000 },
    });

    const partsPromise = convertReadableStreamToArray(result.stream);
    const ws = MockWebSocket.instances[0];
    ws.open();
    ws.message({ message_type: 'session_started', session_id: 'session-1' });
    await flush();
    ws.message({ message_type: 'warning', warning: 'Provider warning.' });
    ws.message({ message_type: 'committed_transcript', text: 'Hello' });

    expect((await partsPromise).at(-1)).toMatchObject({
      type: 'finish',
      providerMetadata: {
        elevenlabs: {
          sessionId: 'session-1',
          warnings: ['Provider warning.'],
        },
      },
    });
  });

  it('returns the turn probability of partial transcripts', async () => {
    const result = await createElevenLabs({
      apiKey: 'test-api-key',
      webSocket: MockWebSocket,
    }).transcription('scribe_v3_live').doStream!({
      audio: convertArrayToReadableStream([new Uint8Array([1])]),
      inputAudioFormat: { type: 'audio/pcm', rate: 16000 },
    });

    const partsPromise = convertReadableStreamToArray(result.stream);
    const ws = MockWebSocket.instances[0];
    ws.open();
    ws.message({ message_type: 'session_started', session_id: 'session-1' });
    await flush();
    ws.message({
      message_type: 'partial_transcript',
      text: 'My phone number is 415',
      turn_probability: 0.08,
    });
    ws.message({
      message_type: 'committed_transcript',
      text: 'My phone number is 415 555 0142.',
    });

    expect((await partsPromise)[1]).toEqual({
      type: 'transcript-partial',
      id: 'session-1:0',
      text: 'My phone number is 415',
      providerMetadata: { elevenlabs: { turnProbability: 0.08 } },
    });
  });

  it('errors the stream when entity redaction fails after the final commit', async () => {
    const result = await createElevenLabs({
      apiKey: 'test-api-key',
      webSocket: MockWebSocket,
    }).transcription('scribe_v3_live').doStream!({
      audio: convertArrayToReadableStream([new Uint8Array([1])]),
      inputAudioFormat: { type: 'audio/pcm', rate: 16000 },
      providerOptions: {
        elevenlabs: { streaming: { entityRedaction: 'pii' } },
      },
    });

    const partsPromise = convertReadableStreamToArray(result.stream);
    const ws = MockWebSocket.instances[0];
    ws.open();
    ws.message({ message_type: 'session_started', session_id: 'session-1' });
    await flush();
    ws.message({ message_type: 'committed_transcript', text: 'Hello' });
    const assertion = expect(partsPromise).rejects.toThrow(
      'Entity detection failed',
    );
    ws.message({ message_type: 'error', error: 'Entity detection failed' });
    await assertion;
    expect(ws.close).toHaveBeenCalled();
  });

  it('errors the stream when the provider rejects the session configuration', async () => {
    const result = await createElevenLabs({
      apiKey: 'test-api-key',
      webSocket: MockWebSocket,
    }).transcription('scribe_v2_realtime').doStream!({
      audio: convertArrayToReadableStream([new Uint8Array([1])]),
      inputAudioFormat: { type: 'audio/pcm', rate: 16000 },
      providerOptions: {
        elevenlabs: { languageCode: 'xx' },
      },
    });

    const partsPromise = convertReadableStreamToArray(result.stream);
    const ws = MockWebSocket.instances[0];
    ws.open();
    const assertion = expect(partsPromise).rejects.toThrow(
      "language_code 'xx' is not supported",
    );
    ws.message({
      message_type: 'invalid_request',
      error: "language_code 'xx' is not supported",
    });
    await assertion;
    expect(ws.close).toHaveBeenCalled();
  });

  it('explains the native WebSocket header requirement on socket errors', async () => {
    vi.stubGlobal('WebSocket', MockWebSocket);
    try {
      const result = await createElevenLabs({
        apiKey: 'test-api-key',
      }).transcription('scribe_v2_realtime').doStream!({
        audio: convertArrayToReadableStream([]),
        inputAudioFormat: { type: 'audio/pcm', rate: 16000 },
      });

      const partsPromise = convertReadableStreamToArray(result.stream);
      MockWebSocket.instances[0].error();
      await expect(partsPromise).rejects.toThrow(
        'Pass a header-capable WebSocket implementation',
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('cancels the audio stream when the WebSocket constructor throws', async () => {
    let audioCancelled = false;
    const audio = new ReadableStream<Uint8Array>({
      cancel() {
        audioCancelled = true;
      },
    });
    const model = createElevenLabs({
      apiKey: 'test-api-key',
      webSocket: class {
        constructor() {
          throw new Error('constructor failed');
        }
      } as never,
    }).transcription('scribe_v2_realtime');

    const result = await model.doStream!({
      audio,
      inputAudioFormat: { type: 'audio/pcm', rate: 16000 },
    });
    await expect(convertReadableStreamToArray(result.stream)).rejects.toThrow(
      'constructor failed',
    );
    expect(audioCancelled).toBe(true);
  });
});
