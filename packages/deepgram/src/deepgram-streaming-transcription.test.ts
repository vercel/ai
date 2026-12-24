import {
  convertArrayToReadableStream,
  convertReadableStreamToArray,
} from '@ai-sdk/provider-utils/test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDeepgram } from './deepgram-provider';
import type { DeepgramStreamingTranscriptionProviderMetadata } from './deepgram-transcription-provider-metadata';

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
  serverClose(code = 1000, reason?: string) {
    this.readyState = 3;
    this.onclose?.({ code, reason });
  }
}

const flush = () => new Promise(resolve => setTimeout(resolve, 0));
const model = () =>
  createDeepgram({
    apiKey: 'test-key',
    webSocket: MockWebSocket,
  }).transcription('nova-3');
const audio = () =>
  convertArrayToReadableStream([
    new Uint8Array([1, 2]),
    'AwQ=',
    new Uint8Array(),
  ]);
const inputAudioFormat = { type: 'audio/pcm', rate: 16000 };
const results = (text: string, isFinal = true, channel = 0) => ({
  type: 'Results',
  is_final: isFinal,
  speech_final: isFinal,
  start: 0,
  duration: 1.5,
  channel_index: [channel, 2],
  channel: {
    alternatives: [
      {
        transcript: text,
        languages: ['en'],
        words: [
          { word: 'hello', punctuated_word: 'Hello!', start: 0.2, end: 0.8 },
        ],
      },
    ],
  },
});

describe('Deepgram streaming transcription', () => {
  beforeEach(() => {
    MockWebSocket.instances = [];
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('uses the live endpoint, auth subprotocols, headers, and streaming options', async () => {
    const provider = createDeepgram({
      apiKey: async () => 'resolved-key',
      headers: { 'X-Provider': 'provider' },
      webSocket: MockWebSocket,
    });
    const result = await provider.transcription('nova-3').doStream!({
      audio: audio(),
      inputAudioFormat,
      headers: { 'X-Request': 'request' },
      providerOptions: {
        deepgram: {
          language: 'fr',
          redact: ['numbers', 'names'],
          streaming: {
            interimResults: true,
            endpointing: false,
            channels: 2,
            multichannel: true,
            vadEvents: true,
            utteranceEndMs: 1000,
          },
        },
      },
    });
    const socket = MockWebSocket.instances[0];
    const url = new URL(socket.url);
    expect(url.origin + url.pathname).toBe('wss://api.deepgram.com/v1/listen');
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      model: 'nova-3',
      encoding: 'linear16',
      sample_rate: '16000',
      language: 'fr',
      interim_results: 'true',
      endpointing: 'false',
      channels: '2',
      multichannel: 'true',
      vad_events: 'true',
      utterance_end_ms: '1000',
    });
    expect(url.searchParams.getAll('redact')).toEqual(['numbers', 'names']);
    expect(socket.protocols).toEqual(['token', 'resolved-key']);
    expect(socket.options?.headers).toMatchObject({
      authorization: 'Token resolved-key',
      'x-provider': 'provider',
      'x-request': 'request',
    });
    expect(result.request?.body).not.toContain('resolved-key');
    await result.stream.cancel();
    expect(socket.close).toHaveBeenCalled();
  });

  it('sends binary and base64 audio, skips empty frames, and flushes with CloseStream', async () => {
    const result = await model().doStream!({
      audio: audio(),
      inputAudioFormat,
    });
    const parts = convertReadableStreamToArray(result.stream);
    const socket = MockWebSocket.instances[0];
    socket.open();
    await flush();
    expect(socket.send.mock.calls.map(([value]) => value)).toEqual([
      new Uint8Array([1, 2]),
      new Uint8Array([3, 4]),
      JSON.stringify({ type: 'CloseStream' }),
    ]);
    socket.message({ type: 'Metadata', duration: 2 });
    expect((await parts).at(-1)).toMatchObject({
      type: 'finish',
      text: '',
      durationInSeconds: 2,
      usage: { seconds: 2 },
    });
    expect(socket.close).toHaveBeenCalledWith(1000);
  });

  it.each(['Bearer', 'bearer'])(
    'authenticates temporary tokens using the %s subprotocol',
    async scheme => {
      const result = await model().doStream!({
        audio: audio(),
        inputAudioFormat,
        headers: { authorization: `${scheme} temporary-jwt` },
      });
      expect(MockWebSocket.instances[0].protocols).toEqual([
        'bearer',
        'temporary-jwt',
      ]);
      expect(result.request?.body).not.toContain('temporary-jwt');
      await result.stream.cancel();
    },
  );

  it('accepts an Authorization override with conventional header casing', async () => {
    const result = await model().doStream!({
      audio: audio(),
      inputAudioFormat,
      headers: { Authorization: 'Bearer temporary-jwt' },
    });
    expect(MockWebSocket.instances[0].protocols).toEqual([
      'bearer',
      'temporary-jwt',
    ]);
    await result.stream.cancel();
  });

  it('rejects unsupported authentication schemes without exposing credentials', async () => {
    await expect(
      model().doStream!({
        audio: audio(),
        inputAudioFormat,
        headers: { authorization: 'Basic secret' },
      }),
    ).rejects.toThrow('must use the Token or Bearer scheme');
    expect(MockWebSocket.instances).toHaveLength(0);
  });

  it('omits undefined headers before resolving the authentication scheme', async () => {
    const result = await model().doStream!({
      audio: audio(),
      inputAudioFormat,
      headers: { authorization: undefined, 'X-Optional': undefined },
    });
    expect(MockWebSocket.instances[0].protocols).toBeUndefined();
    expect(MockWebSocket.instances[0].options?.headers).not.toHaveProperty(
      'authorization',
    );
    expect(MockWebSocket.instances[0].options?.headers).not.toHaveProperty(
      'X-Optional',
    );
    await result.stream.cancel();
  });

  it('maps revisable and final transcripts, word timings, channels, language, raw events and usage', async () => {
    const result = await model().doStream!({
      audio: audio(),
      inputAudioFormat,
      includeRawChunks: true,
    });
    const parts = convertReadableStreamToArray(result.stream);
    const socket = MockWebSocket.instances[0];
    socket.open();
    await flush();
    socket.message(results('Hel', false));
    socket.message(results('Hello!', true, 1));
    socket.message({
      type: 'Metadata',
      duration: 2.5,
      request_id: 'request-id',
    });
    const values = await parts;
    expect(values).toContainEqual({
      type: 'raw',
      rawValue: results('Hello!', true, 1),
    });
    expect(values).toContainEqual({
      type: 'transcript-partial',
      text: 'Hel',
      startSecond: 0,
      durationInSeconds: 1.5,
      channelIndex: 0,
      providerMetadata: { deepgram: { speechFinal: false } },
    });
    expect(values).toContainEqual({
      type: 'transcript-final',
      text: 'Hello!',
      startSecond: 0,
      endSecond: 1.5,
      channelIndex: 1,
      providerMetadata: { deepgram: { speechFinal: true } },
    });
    expect(values.at(-1)).toEqual({
      type: 'finish',
      text: 'Hello!',
      segments: [{ text: 'Hello!', startSecond: 0.2, endSecond: 0.8 }],
      language: 'en',
      durationInSeconds: 2.5,
      usage: { seconds: 2.5 },
    });
  });

  it('adds speaker labels and entities to final transcript parts', async () => {
    const result = await model().doStream!({
      audio: audio(),
      inputAudioFormat,
    });
    const parts = convertReadableStreamToArray(result.stream);
    const socket = MockWebSocket.instances[0];
    socket.open();
    await flush();
    const diarized = (isFinal: boolean) => {
      const event = results('Hello! Acme.', isFinal, 1);
      event.channel.alternatives[0].words = [
        {
          word: 'hello',
          punctuated_word: 'Hello!',
          start: 0.2,
          end: 0.8,
          speaker: 0,
        } as (typeof event.channel.alternatives)[0]['words'][0],
        {
          word: 'acme',
          punctuated_word: 'Acme.',
          start: 0.9,
          end: 1.3,
          speaker: 1,
        } as (typeof event.channel.alternatives)[0]['words'][0],
      ];
      return {
        ...event,
        entities: [
          {
            label: 'ORGANIZATION',
            value: 'Acme',
            confidence: 0.9,
            start_word: 1,
            end_word: 2,
          },
        ],
      };
    };
    socket.message(diarized(false));
    socket.message(diarized(true));
    socket.message({ type: 'Metadata', duration: 1.5 });
    const values = await parts;

    expect(values).toContainEqual(
      expect.objectContaining({
        type: 'transcript-partial',
        providerMetadata: { deepgram: { speechFinal: false } },
      }),
    );
    expect(values).toContainEqual({
      type: 'transcript-final',
      text: 'Hello! Acme.',
      startSecond: 0,
      endSecond: 1.5,
      channelIndex: 1,
      providerMetadata: {
        deepgram: {
          speechFinal: true,
          entities: [
            {
              channelIndex: 1,
              label: 'ORGANIZATION',
              value: 'Acme',
              confidence: 0.9,
              startWord: 1,
              endWord: 2,
            },
          ],
          speakerLabels: [
            {
              channelIndex: 1,
              text: 'Hello!',
              startSecond: 0.2,
              endSecond: 0.8,
              speaker: 0,
            },
            {
              channelIndex: 1,
              text: 'Acme.',
              startSecond: 0.9,
              endSecond: 1.3,
              speaker: 1,
            },
          ],
        },
      },
    });
  });

  it('accepts entities on the transcript alternative', async () => {
    const result = await model().doStream!({
      audio: audio(),
      inputAudioFormat,
    });
    const parts = convertReadableStreamToArray(result.stream);
    const socket = MockWebSocket.instances[0];
    socket.open();
    await flush();
    const event = results('Hello!', true);
    socket.message({
      ...event,
      channel: {
        alternatives: [
          {
            ...event.channel.alternatives[0],
            entities: [
              { label: 'NAME', value: 'Hello', start_word: 0, end_word: 1 },
            ],
          },
        ],
      },
    });
    socket.message({ type: 'Metadata', duration: 1.5 });
    const values = await parts;

    expect(values).toContainEqual(
      expect.objectContaining({
        type: 'transcript-final',
        providerMetadata: {
          deepgram: {
            speechFinal: true,
            entities: [
              {
                channelIndex: 0,
                label: 'NAME',
                value: 'Hello',
                startWord: 0,
                endWord: 1,
              },
            ],
          },
        },
      }),
    );
  });

  it('drops malformed speaker labels and entities without failing the stream', async () => {
    const result = await model().doStream!({
      audio: audio(),
      inputAudioFormat,
    });
    const parts = convertReadableStreamToArray(result.stream);
    const socket = MockWebSocket.instances[0];
    socket.open();
    await flush();
    const event = results('Hello!', true);
    socket.message({
      ...event,
      entities: 'unexpected',
      channel: {
        alternatives: [
          {
            ...event.channel.alternatives[0],
            words: [
              {
                word: 'hello',
                punctuated_word: 'Hello!',
                start: 0.2,
                end: 0.8,
                speaker: 'zero',
              },
            ],
          },
        ],
      },
    });
    socket.message({ type: 'Metadata', duration: 1.5 });
    const values = await parts;

    expect(values).toContainEqual({
      type: 'transcript-final',
      text: 'Hello!',
      startSecond: 0,
      endSecond: 1.5,
      channelIndex: 0,
      providerMetadata: { deepgram: { speechFinal: true } },
    });
    expect(values.at(-1)).toMatchObject({ type: 'finish', text: 'Hello!' });
  });

  it.each([
    [
      'keeps the well-formed entities and speaker labels among malformed ones',
      [
        { label: 'NAME', value: 'Hello', end_word: 1 },
        { label: 'NAME', value: 'Hello', start_word: 0, end_word: 1 },
        { label: 'NAME', value: null, start_word: 0, end_word: 1 },
        { label: 'NAME', value: 'Hello', start_word: '0', end_word: '1' },
      ],
      [
        {
          word: 'hello',
          punctuated_word: 'Hello',
          start: 0.2,
          end: 0.5,
          speaker: 0,
        },
        { word: 'there', start: 0.5, end: 0.8, speaker: 'one' },
      ],
      {
        entities: [
          {
            channelIndex: 0,
            label: 'NAME',
            value: 'Hello',
            startWord: 0,
            endWord: 1,
          },
        ],
        speakerLabels: [
          {
            channelIndex: 0,
            text: 'Hello',
            startSecond: 0.2,
            endSecond: 0.5,
            speaker: 0,
          },
        ],
      },
    ],
    [
      'leaves out entities and speaker labels whose items are all malformed',
      [{ label: 'NAME', value: null, start_word: 0, end_word: 1 }, 42],
      [{ word: 'hello', start: 0.2, end: 0.8, speaker: 'zero' }],
      {},
    ],
  ])('%s', async (_name, entities, words, expected) => {
    const result = await model().doStream!({
      audio: audio(),
      inputAudioFormat,
    });
    const parts = convertReadableStreamToArray(result.stream);
    const socket = MockWebSocket.instances[0];
    socket.open();
    await flush();
    const event = results('Hello!', true);
    socket.message({
      ...event,
      entities,
      channel: {
        alternatives: [{ ...event.channel.alternatives[0], words }],
      },
    });
    socket.message({ type: 'Metadata', duration: 1.5 });
    const values = await parts;

    expect(values).toContainEqual(
      expect.objectContaining({
        type: 'transcript-final',
        providerMetadata: { deepgram: { speechFinal: true, ...expected } },
      }),
    );
    expect(values.at(-1)).toMatchObject({ type: 'finish', text: 'Hello!' });
  });

  it('keeps only finalized text and joins separate finalized segments', async () => {
    const result = await model().doStream!({
      audio: audio(),
      inputAudioFormat,
    });
    const parts = convertReadableStreamToArray(result.stream);
    const socket = MockWebSocket.instances[0];
    socket.open();
    await flush();
    socket.message(results('Hello'));
    socket.message(results('world'));
    socket.message(results('unfinished', false));
    socket.serverClose();
    expect((await parts).at(-1)).toMatchObject({
      type: 'finish',
      text: 'Hello world',
    });
  });

  it('omits native usage when only transcript timing is available', async () => {
    const result = await model().doStream!({
      audio: audio(),
      inputAudioFormat,
    });
    const parts = convertReadableStreamToArray(result.stream);
    const socket = MockWebSocket.instances[0];
    socket.open();
    await flush();
    socket.message(results('Hello!'));
    socket.serverClose();
    const finish = (await parts).at(-1);
    expect(finish).toMatchObject({ type: 'finish', durationInSeconds: 1.5 });
    expect(finish).not.toHaveProperty('usage');
  });

  it('orders aggregate multichannel transcripts and word timings chronologically', async () => {
    const result = await model().doStream!({
      audio: audio(),
      inputAudioFormat,
      providerOptions: {
        deepgram: { streaming: { channels: 2, multichannel: true } },
      },
    });
    const parts = convertReadableStreamToArray(result.stream);
    const socket = MockWebSocket.instances[0];
    socket.open();
    await flush();
    const later = results('Second', true, 1);
    later.start = 5;
    later.channel.alternatives[0].words = [
      { word: 'second', punctuated_word: 'Second', start: 5.2, end: 5.8 },
    ];
    const earlier = results('First', true, 0);
    earlier.channel.alternatives[0].words = [
      { word: 'first', punctuated_word: 'First', start: 0.2, end: 0.8 },
    ];
    socket.message(later);
    socket.message(earlier);
    socket.message({ type: 'Metadata', duration: 7 });
    const values = await parts;
    expect(values.filter(part => part.type === 'transcript-final')).toEqual([
      expect.objectContaining({ text: 'Second', channelIndex: 1 }),
      expect.objectContaining({ text: 'First', channelIndex: 0 }),
    ]);
    expect(values.at(-1)).toMatchObject({
      text: 'First Second',
      segments: [
        { text: 'First', startSecond: 0.2, endSecond: 0.8 },
        { text: 'Second', startSecond: 5.2, endSecond: 5.8 },
      ],
    });
  });

  it.each([false, true])(
    'accepts speech and utterance events with raw chunks enabled: %s',
    async includeRawChunks => {
      const result = await model().doStream!({
        audio: audio(),
        inputAudioFormat,
        includeRawChunks,
      });
      const parts = convertReadableStreamToArray(result.stream);
      const socket = MockWebSocket.instances[0];
      socket.open();
      await flush();
      const events = [
        { type: 'SpeechStarted', channel: [0], timestamp: 0.1 },
        { type: 'UtteranceEnd', channel: [0, 1], last_word_end: 1.5 },
        { type: 'FutureEvent', channel: 'provider-specific' },
      ];
      for (const event of events) socket.message(event);
      socket.message(results('Hello!'));
      socket.message({ type: 'Metadata', duration: 2 });
      const values = await parts;
      expect(values.at(-1)).toMatchObject({ type: 'finish', text: 'Hello!' });
      expect(values.filter(part => part.type === 'raw')).toEqual(
        includeRawChunks
          ? [
              ...events,
              results('Hello!'),
              { type: 'Metadata', duration: 2 },
            ].map(rawValue => ({ type: 'raw', rawValue }))
          : [],
      );
    },
  );

  it.each([
    ['audio/pcmu', 'mulaw'],
    ['audio/pcma', 'alaw'],
  ])('supports %s', async (type, encoding) => {
    const result = await model().doStream!({
      audio: audio(),
      inputAudioFormat: { type, rate: 8000 },
    });
    expect(
      new URL(MockWebSocket.instances[0].url).searchParams.get('encoding'),
    ).toBe(encoding);
    await result.stream.cancel();
  });

  it.each([
    { type: 'audio/mp3', rate: 16000 },
    { type: 'audio/pcm' },
    { type: 'audio/pcm', rate: 0 },
    { type: 'audio/pcm', rate: 1.5 },
  ])('rejects unsupported raw formats or sample rates: %j', async format => {
    await expect(
      model().doStream!({ audio: audio(), inputAudioFormat: format }),
    ).rejects.toThrow('Deepgram streaming requires');
    expect(MockWebSocket.instances).toHaveLength(0);
  });

  it('routes Flux models to the turn-based /v2/listen endpoint', async () => {
    const result = await createDeepgram({
      apiKey: 'test-key',
      webSocket: MockWebSocket,
    }).transcription('flux-general-en').doStream!({
      audio: audio(),
      inputAudioFormat,
    });
    expect(new URL(MockWebSocket.instances[0].url).pathname).toBe('/v2/listen');
    await result.stream.cancel();
  });

  it('warns about Flux-only streaming options instead of sending them', async () => {
    const result = await model().doStream!({
      audio: audio(),
      inputAudioFormat,
      providerOptions: {
        deepgram: {
          streaming: { eotThreshold: 0.8, languageHints: ['en'] },
        },
      },
    });
    const parts = convertReadableStreamToArray(result.stream);
    const socket = MockWebSocket.instances[0];
    expect([...new URL(socket.url).searchParams.keys()]).toEqual([
      'model',
      'encoding',
      'sample_rate',
    ]);
    socket.open();
    await flush();
    socket.message({ type: 'Metadata', duration: 1 });
    expect((await parts)[0]).toEqual({
      type: 'stream-start',
      warnings: [
        expect.objectContaining({
          type: 'unsupported',
          feature: 'providerOptions.deepgram.streaming.eotThreshold',
        }),
        expect.objectContaining({
          type: 'unsupported',
          feature: 'providerOptions.deepgram.streaming.languageHints',
        }),
      ],
    });
  });

  it('warns about batch-only options', async () => {
    const result = await model().doStream!({
      audio: audio(),
      inputAudioFormat,
      providerOptions: {
        deepgram: {
          summarize: 'v2',
          detectLanguage: true,
          streaming: { interimResults: true },
        },
      },
    });
    const parts = convertReadableStreamToArray(result.stream);
    const socket = MockWebSocket.instances[0];
    socket.open();
    await flush();
    socket.serverClose();
    expect((await parts)[0]).toEqual({
      type: 'stream-start',
      warnings: [
        expect.objectContaining({
          feature: 'providerOptions.deepgram.detectLanguage',
        }),
        expect.objectContaining({
          feature: 'providerOptions.deepgram.summarize',
        }),
      ],
    });
    expect(new URL(socket.url).searchParams.has('summarize')).toBe(false);
  });

  it('does not warn about explicitly disabled batch-only options', async () => {
    const result = await model().doStream!({
      audio: audio(),
      inputAudioFormat,
      providerOptions: {
        deepgram: {
          detectLanguage: false,
          summarize: false,
          utterances: false,
        },
      },
    });
    const parts = convertReadableStreamToArray(result.stream);
    const socket = MockWebSocket.instances[0];
    socket.open();
    await flush();
    socket.serverClose();
    expect((await parts)[0]).toEqual({ type: 'stream-start', warnings: [] });
    expect(new URL(socket.url).searchParams.has('detect_language')).toBe(false);
  });

  it.each([true, false])(
    'sends mipOptOut %s as mip_opt_out on /v1/listen',
    async mipOptOut => {
      const result = await model().doStream!({
        audio: audio(),
        inputAudioFormat,
        providerOptions: { deepgram: { mipOptOut } },
      });
      const parts = convertReadableStreamToArray(result.stream);
      const socket = MockWebSocket.instances[0];
      socket.open();
      await flush();
      socket.serverClose();
      expect((await parts)[0]).toEqual({ type: 'stream-start', warnings: [] });
      const url = new URL(socket.url);
      expect(url.pathname).toBe('/v1/listen');
      expect(url.searchParams.get('mip_opt_out')).toBe(String(mipOptOut));
    },
  );

  it('omits mip_opt_out on /v1/listen when mipOptOut is unset', async () => {
    const result = await model().doStream!({
      audio: audio(),
      inputAudioFormat,
    });
    const socket = MockWebSocket.instances[0];
    expect(new URL(socket.url).searchParams.has('mip_opt_out')).toBe(false);
    await result.stream.cancel();
  });

  it('omits mip_opt_out on /v1/listen when mipOptOut is null', async () => {
    const result = await model().doStream!({
      audio: audio(),
      inputAudioFormat,
      providerOptions: { deepgram: { mipOptOut: null } },
    });
    const socket = MockWebSocket.instances[0];
    expect(new URL(socket.url).searchParams.has('mip_opt_out')).toBe(false);
    await result.stream.cancel();
  });

  // Opens a /v1/listen session with the options and returns its URL and the
  // warnings on `stream-start`.
  const connect = async (deepgram: Record<string, unknown>) => {
    const result = await model().doStream!({
      audio: audio(),
      inputAudioFormat,
      providerOptions: { deepgram: deepgram as never },
    });
    const parts = convertReadableStreamToArray(result.stream);
    const socket = MockWebSocket.instances[0];
    socket.open();
    await flush();
    socket.serverClose();
    const start = (await parts)[0] as { warnings: unknown[] };
    return { url: new URL(socket.url), warnings: start.warnings };
  };

  it.each([true, false])(
    'sends redactUsage %s as redact_usage on /v1/listen',
    async redactUsage => {
      const { url, warnings } = await connect({ redactUsage });
      expect(url.pathname).toBe('/v1/listen');
      expect(url.searchParams.getAll('redact_usage')).toEqual([
        String(redactUsage),
      ]);
      expect(warnings).toEqual([]);
    },
  );

  it.each([
    ['unset', {}],
    ['null', { redactUsage: null }],
  ])(
    'omits redact_usage on /v1/listen when redactUsage is %s',
    async (_, deepgram) => {
      const { url } = await connect(deepgram);
      expect(url.searchParams.has('redact_usage')).toBe(false);
    },
  );

  it('sends each keyterm entry as its own parameter on /v1/listen', async () => {
    const { url, warnings } = await connect({
      keyterm: ['Acme', 'Jane Doe', 'one, two', 'R&D', 'C++', 'Zürich'],
    });
    expect(url.searchParams.getAll('keyterm')).toEqual([
      'Acme',
      'Jane Doe',
      'one, two',
      'R&D',
      'C++',
      'Zürich',
    ]);
    expect(url.search).toContain(
      'keyterm=Acme&keyterm=Jane+Doe&keyterm=one%2C+two&keyterm=R%26D&keyterm=C%2B%2B&keyterm=Z%C3%BCrich',
    );
    expect(warnings).toEqual([]);
  });

  it.each([
    [['Acme', ''], ['Acme']],
    [['  ', 'Acme', '\t'], ['Acme']],
    [[' Acme '], [' Acme ']],
    [[''], []],
    [[' '], []],
  ])(
    'skips empty and whitespace-only keyterm entries in %j on /v1/listen',
    async (keyterm, expected) => {
      const { url, warnings } = await connect({ keyterm });
      expect(url.searchParams.getAll('keyterm')).toEqual(expected);
      expect(warnings).toEqual([]);
    },
  );

  it('rejects a keyterm list with a non-string entry on /v1/listen', async () => {
    await expect(
      model().doStream!({
        audio: audio(),
        inputAudioFormat,
        providerOptions: { deepgram: { keyterm: ['Acme', 42] } },
      }),
    ).rejects.toMatchObject({
      name: 'AI_InvalidArgumentError',
      argument: 'providerOptions',
    });
    expect(MockWebSocket.instances).toHaveLength(0);
  });

  it('sends a single empty keyterm string as given on /v1/listen', async () => {
    const { url } = await connect({ keyterm: '' });
    expect(url.searchParams.getAll('keyterm')).toEqual(['']);
  });

  it.each(['true', 1, 'yes'])(
    'rejects a non-boolean redactUsage %j on /v1/listen',
    async redactUsage => {
      await expect(
        model().doStream!({
          audio: audio(),
          inputAudioFormat,
          providerOptions: { deepgram: { redactUsage } },
        }),
      ).rejects.toMatchObject({
        name: 'AI_InvalidArgumentError',
        argument: 'providerOptions',
      });
      expect(MockWebSocket.instances).toHaveLength(0);
    },
  );

  it('sends a single keyterm string as one parameter on /v1/listen', async () => {
    const { url } = await connect({ keyterm: 'Jane Doe' });
    expect(url.searchParams.getAll('keyterm')).toEqual(['Jane Doe']);
  });

  it.each([
    ['unset', {}],
    ['null', { keyterm: null }],
    ['an empty list', { keyterm: [] }],
  ])('omits keyterm on /v1/listen when keyterm is %s', async (_, deepgram) => {
    const { url, warnings } = await connect(deepgram);
    expect(url.searchParams.has('keyterm')).toBe(false);
    expect(warnings).toEqual([]);
  });

  it.each([true, false])(
    'sends detectEntities %s as detect_entities on /v1/listen',
    async detectEntities => {
      const { url, warnings } = await connect({ detectEntities });
      expect(url.searchParams.getAll('detect_entities')).toEqual([
        String(detectEntities),
      ]);
      expect(warnings).toEqual([]);
    },
  );

  it.each([
    ['unset', {}],
    ['null', { detectEntities: null }],
  ])(
    'omits detect_entities on /v1/listen when detectEntities is %s',
    async (_, deepgram) => {
      const { url } = await connect(deepgram);
      expect(url.searchParams.has('detect_entities')).toBe(false);
    },
  );

  // Opens a Nova session with `detectEntities`, sends one final `Results`
  // message and returns the session's URL, warnings and parts.
  const streamWithEntities = async (detectEntities: boolean) => {
    const result = await model().doStream!({
      audio: audio(),
      inputAudioFormat,
      providerOptions: { deepgram: { detectEntities } },
    });
    const parts = convertReadableStreamToArray(result.stream);
    const socket = MockWebSocket.instances[0];
    socket.open();
    await flush();
    // The shape a live Nova-3 session sends with detect_entities=true: the
    // list sits at the top level of the final `Results` message.
    socket.message({
      ...results('Call Jane at Acme.'),
      ...(detectEntities && {
        entities: [
          {
            label: 'NAME',
            value: 'Jane',
            raw_value: 'jane',
            confidence: 0.98,
            start_word: 1,
            end_word: 2,
          },
          {
            label: 'ORGANIZATION',
            value: 'Acme',
            raw_value: 'acme',
            confidence: 0.95,
            start_word: 3,
            end_word: 4,
          },
        ],
      }),
    });
    socket.message({ type: 'Metadata', duration: 1.5 });
    const values = await parts;
    return {
      final: values.find(part => part.type === 'transcript-final'),
      url: new URL(socket.url),
      warnings: (values[0] as { warnings: unknown[] }).warnings,
    };
  };

  it('returns the entities of a final Results message when detectEntities is true', async () => {
    const { final, url, warnings } = await streamWithEntities(true);

    expect(url.searchParams.getAll('detect_entities')).toEqual(['true']);
    expect(warnings).toEqual([]);
    expect(final).toMatchObject({ type: 'transcript-final' });
    // Exact: the streaming metadata type is everything the part carries.
    const metadata = final?.providerMetadata as unknown as
      | DeepgramStreamingTranscriptionProviderMetadata
      | undefined;
    expect(metadata).toStrictEqual({
      deepgram: {
        speechFinal: true,
        entities: [
          {
            channelIndex: 0,
            label: 'NAME',
            value: 'Jane',
            rawValue: 'jane',
            confidence: 0.98,
            startWord: 1,
            endWord: 2,
          },
          {
            channelIndex: 0,
            label: 'ORGANIZATION',
            value: 'Acme',
            rawValue: 'acme',
            confidence: 0.95,
            startWord: 3,
            endWord: 4,
          },
        ],
      },
    });
  });

  it('sends detect_entities=false and returns no entities when detectEntities is false', async () => {
    const { final, url, warnings } = await streamWithEntities(false);

    expect(url.searchParams.getAll('detect_entities')).toEqual(['false']);
    expect(warnings).toEqual([]);
    expect(final?.providerMetadata?.deepgram).not.toHaveProperty('entities');
  });

  it('warns about detectEntities on Flux and does not send it', async () => {
    const result = await createDeepgram({
      apiKey: 'test-key',
      webSocket: MockWebSocket,
    }).transcription('flux-general-en').doStream!({
      audio: audio(),
      inputAudioFormat,
      providerOptions: { deepgram: { detectEntities: true } },
    });
    const parts = convertReadableStreamToArray(result.stream);
    const socket = MockWebSocket.instances[0];
    expect(new URL(socket.url).searchParams.has('detect_entities')).toBe(false);
    socket.open();
    await flush();
    socket.serverClose();
    expect((await parts)[0]).toEqual({
      type: 'stream-start',
      warnings: [
        expect.objectContaining({
          type: 'unsupported',
          feature: 'providerOptions.deepgram.detectEntities',
        }),
      ],
    });
  });

  it('builds the /v1/listen query with keyterm, mipOptOut and redactUsage', async () => {
    const { url } = await connect({
      keyterm: ['Acme', 'Jane Doe'],
      mipOptOut: true,
      redactUsage: true,
    });
    expect(url.search).toBe(
      '?model=nova-3&encoding=linear16&sample_rate=16000&keyterm=Acme&keyterm=Jane+Doe&mip_opt_out=true&redact_usage=true',
    );
  });

  it('cancels the audio source when the output is cancelled before opening', async () => {
    const cancel = vi.fn();
    const result = await model().doStream!({
      audio: new ReadableStream({ cancel }),
      inputAudioFormat,
    });
    await result.stream.cancel();
    expect(cancel).toHaveBeenCalledOnce();
    expect(MockWebSocket.instances[0].close).toHaveBeenCalled();
  });

  it('aborts an active connection and cancels a pending audio read', async () => {
    const abortController = new AbortController();
    const cancel = vi.fn();
    const result = await model().doStream!({
      audio: new ReadableStream({ cancel }),
      inputAudioFormat,
      abortSignal: abortController.signal,
    });
    const parts = convertReadableStreamToArray(result.stream);
    const failure = expect(parts).rejects.toThrow('stop');
    MockWebSocket.instances[0].open();
    abortController.abort(new Error('stop'));
    await failure;
    expect(cancel).toHaveBeenCalledOnce();
    expect(MockWebSocket.instances[0].close).toHaveBeenCalled();
  });

  it('handles an already aborted request without opening a socket', async () => {
    const cancel = vi.fn();
    const result = await model().doStream!({
      audio: new ReadableStream({ cancel }),
      inputAudioFormat,
      abortSignal: AbortSignal.abort(new Error('already stopped')),
    });
    await expect(convertReadableStreamToArray(result.stream)).rejects.toThrow(
      'already stopped',
    );
    expect(cancel).toHaveBeenCalledOnce();
    expect(MockWebSocket.instances).toHaveLength(0);
  });

  it.each(['provider', 'malformed', 'socket', 'early-close', 'abnormal-close'])(
    'propagates %s failures and closes the source',
    async failure => {
      const cancel = vi.fn();
      const result = await model().doStream!({
        audio: new ReadableStream({ cancel }),
        inputAudioFormat,
      });
      const parts = convertReadableStreamToArray(result.stream);
      const rejected = expect(parts).rejects.toThrow();
      const socket = MockWebSocket.instances[0];
      socket.open();
      if (failure === 'provider')
        socket.message({ type: 'Error', description: 'invalid audio' });
      if (failure === 'malformed') socket.onmessage?.({ data: 'invalid json' });
      if (failure === 'socket') socket.onerror?.({});
      if (failure === 'early-close') socket.serverClose();
      if (failure === 'abnormal-close') socket.serverClose(1011);
      await rejected;
      expect(cancel).toHaveBeenCalledOnce();
      expect(socket.close).toHaveBeenCalled();
    },
  );

  it('propagates errors from the input producer', async () => {
    const result = await model().doStream!({
      audio: new ReadableStream({
        start(controller) {
          controller.error(new Error('microphone disconnected'));
        },
      }),
      inputAudioFormat,
    });
    const parts = convertReadableStreamToArray(result.stream);
    const rejected = expect(parts).rejects.toThrow('microphone disconnected');
    MockWebSocket.instances[0].open();
    await rejected;
    expect(MockWebSocket.instances[0].close).toHaveBeenCalled();
  });

  it('preserves server close codes and reasons in the error', async () => {
    const result = await model().doStream!({
      audio: new ReadableStream(),
      inputAudioFormat,
    });
    const parts = convertReadableStreamToArray(result.stream);
    const failure = expect(parts).rejects.toThrow(
      'closed unexpectedly (1008): DATA-0000',
    );
    const socket = MockWebSocket.instances[0];
    socket.open();
    socket.serverClose(1008, 'DATA-0000');
    await failure;
    expect(socket.close).toHaveBeenCalled();
  });

  it('pauses input reads until the WebSocket send buffer drains', async () => {
    const result = await model().doStream!({
      audio: audio(),
      inputAudioFormat,
    });
    const socket = MockWebSocket.instances[0];
    socket.bufferedAmount = 2 * 1024 * 1024;
    socket.open();
    await flush();
    expect(socket.send).toHaveBeenCalledTimes(1);
    socket.bufferedAmount = 0;
    await vi.waitFor(() =>
      expect(socket.send).toHaveBeenCalledWith(
        JSON.stringify({ type: 'CloseStream' }),
      ),
    );
    await result.stream.cancel();
  });

  it('sends keepalive messages while waiting for live audio and stops on cancellation', async () => {
    vi.useFakeTimers();
    const result = await model().doStream!({
      audio: new ReadableStream(),
      inputAudioFormat,
    });
    const socket = MockWebSocket.instances[0];
    socket.open();
    await vi.advanceTimersByTimeAsync(4000);
    expect(socket.send).toHaveBeenCalledWith(
      JSON.stringify({ type: 'KeepAlive' }),
    );
    await result.stream.cancel();
    const sends = socket.send.mock.calls.length;
    await vi.advanceTimersByTimeAsync(12000);
    expect(socket.send).toHaveBeenCalledTimes(sends);
  });
});
