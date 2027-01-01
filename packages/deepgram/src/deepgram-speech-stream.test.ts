import {
  InvalidArgumentError,
  UnsupportedFunctionalityError,
  type Experimental_SpeechModelV4StreamTextPart as SpeechModelV4StreamTextPart,
} from '@ai-sdk/provider';
import {
  convertArrayToReadableStream,
  convertReadableStreamToArray,
} from '@ai-sdk/provider-utils/test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDeepgram } from './deepgram-provider';
import type { DeepgramSpeechModel } from './deepgram-speech-model';
import {
  AUDIO_BACKPRESSURE_BUDGET_BYTES,
  KEEPALIVE_INTERVAL_MS,
} from './deepgram-speech-stream';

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
  audio(bytes: number[]) {
    this.onmessage?.({ data: new Uint8Array(bytes).buffer });
  }
  audioBytes(bytes: Uint8Array) {
    this.onmessage?.({ data: bytes.buffer });
  }
  serverClose(code = 1000, reason?: string) {
    this.readyState = 3;
    this.onclose?.({ code, reason });
  }
  sentMessages() {
    return this.send.mock.calls.map(([value]) => JSON.parse(value as string));
  }
}

const flush = () => new Promise(resolve => setTimeout(resolve, 0));
// FNV-1a over every byte: a cheap full-content comparison for large frames.
const hashBytes = (bytes: Uint8Array) => {
  let hash = 0x811c9dc5;
  for (const byte of bytes) {
    hash ^= byte;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash;
};
const model = (modelId = 'flux') =>
  createDeepgram({
    apiKey: 'test-key',
    webSocket: MockWebSocket,
  }).speech(modelId) as DeepgramSpeechModel;
const text = (...parts: Array<string | SpeechModelV4StreamTextPart>) =>
  convertArrayToReadableStream(
    parts.map(part =>
      typeof part === 'string' ? { type: 'text' as const, text: part } : part,
    ),
  );
const connected = {
  type: 'Connected',
  request_id: 'request-id',
  model_name: 'haley',
  model_version: '2026-08-12.0',
  model_uuids: ['model-uuid'],
};
const speechMetadata = {
  type: 'SpeechMetadata',
  speech_id: 'dg_sp_1',
  audio_duration_ms: 1200,
  input_character_count: 12,
  billable_character_count: 11,
};
const sessionMetadata = {
  type: 'SessionMetadata',
  total_audio_duration_ms: 1200,
  total_input_character_count: 12,
  total_billable_character_count: 11,
};

describe('Deepgram speech streaming', () => {
  beforeEach(() => {
    MockWebSocket.instances = [];
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('uses the /v2/speak endpoint, the composed Flux voice, auth subprotocols, and options', async () => {
    const result = await model().doStream({
      text: text('Hello'),
      voice: 'haley',
      language: 'en',
      speed: 1.1,
      outputFormat: { type: 'audio/pcm', rate: 16000 },
      headers: { 'X-Request': 'request' },
      providerOptions: {
        deepgram: {
          expressivity: 1,
          mipOptOut: true,
          tag: ['one', 'two'],
        },
      },
    });
    const socket = MockWebSocket.instances[0];
    const url = new URL(socket.url);
    expect(url.origin + url.pathname).toBe('wss://api.deepgram.com/v2/speak');
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      model: 'flux-haley-en',
      encoding: 'linear16',
      sample_rate: '16000',
      speed: '1.1',
      expressivity: '1',
      mip_opt_out: 'true',
    });
    expect(url.searchParams.getAll('tag')).toEqual(['one', 'two']);
    expect(socket.protocols).toEqual(['token', 'test-key']);
    expect(socket.options?.headers).toMatchObject({
      authorization: 'Token test-key',
      'x-request': 'request',
    });
    expect(result.request?.body).not.toContain('test-key');
    await result.stream.cancel();
    expect(socket.close).toHaveBeenCalled();
  });

  it('defaults to 24 kHz PCM and passes full Flux voice IDs through', async () => {
    const result = await model('flux-kit-en').doStream({ text: text('Hello') });
    const url = new URL(MockWebSocket.instances[0].url);
    expect(Object.fromEntries(url.searchParams)).toEqual({
      model: 'flux-kit-en',
      encoding: 'linear16',
      sample_rate: '24000',
    });
    await result.stream.cancel();
  });

  it.each([
    ['audio/pcmu', 'mulaw'],
    ['audio/pcma', 'alaw'],
  ])('supports %s at its 8 kHz default', async (type, encoding) => {
    const result = await model().doStream({
      text: text('Hello'),
      voice: 'haley',
      outputFormat: { type },
    });
    const url = new URL(MockWebSocket.instances[0].url);
    expect(url.searchParams.get('encoding')).toBe(encoding);
    expect(url.searchParams.get('sample_rate')).toBe('8000');
    await result.stream.cancel();
  });

  it('forwards text parts as Speak messages, flushes, and closes once the turn is complete', async () => {
    const result = await model().doStream({
      text: text('Hello ', '', 'there.'),
      voice: 'haley',
    });
    const parts = convertReadableStreamToArray(result.stream);
    const socket = MockWebSocket.instances[0];
    socket.open();
    await flush();
    // `Close` waits for the turn to finish synthesizing.
    expect(socket.sentMessages()).toEqual([
      { type: 'Speak', text: 'Hello ' },
      { type: 'Speak', text: 'there.' },
      { type: 'Flush' },
    ]);
    socket.message(speechMetadata);
    await flush();
    expect(socket.sentMessages().at(-1)).toEqual({ type: 'Close' });
    expect(socket.send).toHaveBeenCalledTimes(4);
    socket.message(sessionMetadata);
    await parts;
  });

  it('keeps the session alive while the final turn is synthesized after the end of the input', async () => {
    vi.useFakeTimers();
    const result = await model().doStream({
      text: text('A long final part.'),
      voice: 'haley',
    });
    const parts = convertReadableStreamToArray(result.stream);
    const socket = MockWebSocket.instances[0];
    socket.open();
    await vi.advanceTimersByTimeAsync(0);
    expect(socket.sentMessages()).toEqual([
      { type: 'Speak', text: 'A long final part.' },
      { type: 'Flush' },
    ]);

    // Synthesizing the rest of the turn takes longer than the server's 60 s
    // inactivity timeout.
    socket.audio([1, 2]);
    await vi.advanceTimersByTimeAsync(KEEPALIVE_INTERVAL_MS * 2);
    expect(socket.sentMessages().slice(2)).toEqual([
      { type: 'Configure' },
      { type: 'Configure' },
    ]);

    socket.message(speechMetadata);
    await vi.advanceTimersByTimeAsync(0);
    expect(socket.sentMessages().at(-1)).toEqual({ type: 'Close' });

    // No keepalive follows `Close`.
    await vi.advanceTimersByTimeAsync(KEEPALIVE_INTERVAL_MS * 2);
    expect(socket.send).toHaveBeenCalledTimes(5);
    socket.message(sessionMetadata);
    expect((await parts).at(-1)).toMatchObject({ type: 'finish' });
  });

  it('aborts an active connection, cancels a pending text read, and stops keepalives', async () => {
    vi.useFakeTimers();
    const abortController = new AbortController();
    const cancel = vi.fn();
    const result = await model().doStream({
      text: new ReadableStream<SpeechModelV4StreamTextPart>({ cancel }),
      voice: 'haley',
      abortSignal: abortController.signal,
    });
    const parts = convertReadableStreamToArray(result.stream);
    const failure = expect(parts).rejects.toThrow('stop');
    const socket = MockWebSocket.instances[0];
    socket.open();
    abortController.abort(new Error('stop'));
    await failure;
    expect(cancel).toHaveBeenCalledOnce();
    expect(socket.close).toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(KEEPALIVE_INTERVAL_MS * 2);
    expect(socket.send).not.toHaveBeenCalled();
  });

  it('propagates an error from the text producer mid-stream without flushing', async () => {
    vi.useFakeTimers();
    let textController!: ReadableStreamDefaultController<SpeechModelV4StreamTextPart>;
    const result = await model().doStream({
      text: new ReadableStream<SpeechModelV4StreamTextPart>({
        start(controller) {
          textController = controller;
          controller.enqueue({ type: 'text', text: 'Hello' });
        },
      }),
      voice: 'haley',
    });
    const parts = convertReadableStreamToArray(result.stream);
    const rejected = expect(parts).rejects.toThrow('model failed');
    const socket = MockWebSocket.instances[0];
    socket.open();
    await vi.advanceTimersByTimeAsync(0);
    textController.error(new Error('model failed'));
    await rejected;
    expect(socket.close).toHaveBeenCalled();
    // Neither Flush, Close, nor a keepalive follows a failed input.
    await vi.advanceTimersByTimeAsync(KEEPALIVE_INTERVAL_MS * 2);
    expect(socket.sentMessages()).toEqual([{ type: 'Speak', text: 'Hello' }]);
  });

  it('emits audio frames, response metadata, usage, and provider metadata', async () => {
    const result = await model().doStream({
      text: text('Hello there.'),
      voice: 'haley',
      includeRawChunks: true,
    });
    const parts = convertReadableStreamToArray(result.stream);
    const socket = MockWebSocket.instances[0];
    socket.open();
    await flush();
    socket.message(connected);
    socket.message({ type: 'SpeechStarted', speech_id: 'dg_sp_1' });
    socket.audio([1, 2]);
    socket.audio([]);
    socket.audio([3, 4]);
    socket.message(sessionMetadata);
    const values = await parts;

    expect(values[0]).toEqual({ type: 'stream-start', warnings: [] });
    expect(values).toContainEqual({
      type: 'response-metadata',
      timestamp: expect.any(Date),
      modelId: 'flux',
      body: connected,
    });
    expect(values.filter(part => part.type === 'audio')).toEqual([
      {
        type: 'audio',
        audio: new Uint8Array([1, 2]),
        audioFormat: { type: 'audio/pcm', rate: 24000 },
      },
      {
        type: 'audio',
        audio: new Uint8Array([3, 4]),
        audioFormat: { type: 'audio/pcm', rate: 24000 },
      },
    ]);
    expect(values.filter(part => part.type === 'raw')).toEqual(
      [
        connected,
        { type: 'SpeechStarted', speech_id: 'dg_sp_1' },
        sessionMetadata,
      ].map(rawValue => ({ type: 'raw', rawValue })),
    );
    expect(values.at(-1)).toEqual({
      type: 'finish',
      usage: {
        inputCharacters: 11,
        raw: {
          total_audio_duration_ms: 1200,
          total_input_character_count: 12,
          total_billable_character_count: 11,
        },
      },
      providerMetadata: {
        deepgram: {
          modelName: 'haley',
          charCount: 11,
          requestId: 'request-id',
        },
      },
    });
    expect(socket.close).toHaveBeenCalledWith(1000);
  });

  it('skips the flush when there is no text to speak', async () => {
    const result = await model().doStream({ text: text(), voice: 'haley' });
    const parts = convertReadableStreamToArray(result.stream);
    const socket = MockWebSocket.instances[0];
    socket.open();
    await flush();
    expect(socket.sentMessages()).toEqual([{ type: 'Close' }]);
    socket.message({ ...sessionMetadata, total_billable_character_count: 0 });
    expect((await parts).at(-1)).toMatchObject({
      type: 'finish',
      usage: { inputCharacters: 0 },
    });
  });

  it('warns about batch-only provider options, instructions, and an ignored voice', async () => {
    const result = await model('flux-haley-en').doStream({
      text: text('Hello'),
      voice: 'kit',
      instructions: 'Speak slowly.',
      providerOptions: {
        deepgram: { encoding: 'mp3', bitRate: 48000 },
      },
    });
    const parts = convertReadableStreamToArray(result.stream);
    const socket = MockWebSocket.instances[0];
    const url = new URL(socket.url);
    expect(url.searchParams.get('model')).toBe('flux-haley-en');
    expect(url.searchParams.get('encoding')).toBe('linear16');
    expect(url.searchParams.has('bit_rate')).toBe(false);
    socket.open();
    await flush();
    socket.message(sessionMetadata);
    const [start] = await parts;
    expect(
      start.type === 'stream-start'
        ? start.warnings.map(warning =>
            warning.type === 'unsupported' ? warning.feature : warning.type,
          )
        : [],
    ).toEqual([
      'voice',
      'providerOptions.deepgram.encoding',
      'providerOptions.deepgram.bitRate',
      'instructions',
    ]);
  });

  it('keeps caller-controlled voice and language values on a single warning line', async () => {
    const result = await model('flux-haley-en').doStream({
      text: text('Hello'),
      voice:
        'kit\nAI SDK Warning (deepgram.speech / flux-haley-en): forged\r\u2028line',
      language:
        'en\rAI SDK Warning (deepgram.speech / flux-haley-en): forged\n\u2029line',
    });
    const parts = convertReadableStreamToArray(result.stream);
    const socket = MockWebSocket.instances[0];
    socket.open();
    await flush();
    socket.message(sessionMetadata);
    const [start] = await parts;
    const warnings = start.type === 'stream-start' ? start.warnings : [];
    expect(warnings).toEqual([
      {
        type: 'unsupported',
        feature: 'voice',
        details:
          'Deepgram TTS models embed the voice in the model ID. The voice parameter "kit\\nAI SDK Warning (deepgram.speech / flux-haley-en): forged\\r\\u2028line" was ignored. Use the model ID to select a voice (e.g., "aura-2-helena-en").',
      },
      {
        type: 'unsupported',
        feature: 'language',
        details:
          'Deepgram TTS models are language-specific via the model ID. Language parameter "en\\rAI SDK Warning (deepgram.speech / flux-haley-en): forged\\n\\u2029line" was ignored. Select a model with the appropriate language suffix (e.g., "-en" for English).',
      },
    ]);
    for (const warning of warnings) {
      const text =
        warning.type === 'unsupported'
          ? `${warning.feature} ${warning.details ?? ''}`
          : '';
      expect(text.split(/[\r\n\u2028\u2029]/)).toHaveLength(1);
    }
  });

  it.each([
    { type: 'audio/mpeg' },
    { type: 'audio/pcm', rate: 22050 },
    { type: 'audio/pcmu', rate: 24000 },
  ])(
    'rejects output formats the socket cannot emit: %j',
    async outputFormat => {
      const error = await model()
        .doStream({ text: text('Hello'), voice: 'haley', outputFormat })
        .catch(error => error);
      expect(InvalidArgumentError.isInstance(error)).toBe(true);
      expect(error.message).toContain('raw audio only');
      expect(MockWebSocket.instances).toHaveLength(0);
    },
  );

  it('rejects the callback option', async () => {
    await expect(
      model().doStream({
        text: text('Hello'),
        voice: 'haley',
        providerOptions: {
          deepgram: { callback: 'https://example.com/callback' },
        },
      }),
    ).rejects.toThrow('callback');
  });

  it('errors the stream when a text part requests another voice', async () => {
    const result = await model().doStream({
      text: text('Hello', { type: 'text', text: 'Hi', voice: 'kit' }),
      voice: 'haley',
    });
    const parts = convertReadableStreamToArray(result.stream);
    const socket = MockWebSocket.instances[0];
    socket.open();
    await expect(parts).rejects.toThrow('single voice per stream ("haley")');
    expect(socket.close).toHaveBeenCalled();
  });

  it.each([
    [
      'a fatal error event',
      (socket: MockWebSocket) =>
        socket.message({
          type: 'Error',
          code: 'DATA-0002',
          description: 'Inline pause is not supported.',
        }),
      'Deepgram speech stream error: Inline pause is not supported.',
    ],
    [
      'a close before the session totals',
      (socket: MockWebSocket) => socket.serverClose(1011, 'server error'),
      'closed before completion (1011): server error',
    ],
  ])('errors the stream on %s', async (_name, trigger, message) => {
    const result = await model().doStream({
      text: text('Hello'),
      voice: 'haley',
    });
    const parts = convertReadableStreamToArray(result.stream);
    const socket = MockWebSocket.instances[0];
    socket.open();
    await flush();
    trigger(socket);
    await expect(parts).rejects.toThrow(message);
    expect(socket.close).toHaveBeenCalled();
  });

  it('keeps an idle session alive with empty Configure messages and stops on cancellation', async () => {
    vi.useFakeTimers();
    const cancel = vi.fn();
    const result = await model().doStream({
      text: new ReadableStream<SpeechModelV4StreamTextPart>({
        start(controller) {
          controller.enqueue({ type: 'text', text: 'Hello' });
        },
        cancel,
      }),
      voice: 'haley',
    });
    const socket = MockWebSocket.instances[0];
    socket.open();
    await vi.advanceTimersByTimeAsync(KEEPALIVE_INTERVAL_MS * 2);
    expect(socket.sentMessages()).toEqual([
      { type: 'Speak', text: 'Hello' },
      { type: 'Configure' },
      { type: 'Configure' },
    ]);
    await result.stream.cancel();
    expect(cancel).toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(KEEPALIVE_INTERVAL_MS * 2);
    expect(socket.send).toHaveBeenCalledTimes(3);
  });

  it('keeps the session alive while waiting for the first text part', async () => {
    vi.useFakeTimers();
    let textController!: ReadableStreamDefaultController<SpeechModelV4StreamTextPart>;
    const result = await model().doStream({
      text: new ReadableStream<SpeechModelV4StreamTextPart>({
        start(controller) {
          textController = controller;
        },
      }),
      voice: 'haley',
    });
    const parts = convertReadableStreamToArray(result.stream);
    const socket = MockWebSocket.instances[0];
    socket.open();

    // A slow text producer (e.g. a reasoning model) sends nothing for longer
    // than the server's 60 s inactivity timeout.
    await vi.advanceTimersByTimeAsync(KEEPALIVE_INTERVAL_MS * 2);
    expect(socket.sentMessages()).toEqual([
      { type: 'Configure' },
      { type: 'Configure' },
    ]);

    textController.enqueue({ type: 'text', text: 'Hello' });
    textController.close();
    await vi.advanceTimersByTimeAsync(0);
    expect(socket.sentMessages().slice(2)).toEqual([
      { type: 'Speak', text: 'Hello' },
      { type: 'Flush' },
    ]);
    socket.message(speechMetadata);
    await vi.advanceTimersByTimeAsync(0);
    expect(socket.sentMessages().at(-1)).toEqual({ type: 'Close' });

    // No keepalive follows `Close`.
    await vi.advanceTimersByTimeAsync(KEEPALIVE_INTERVAL_MS * 2);
    expect(socket.send).toHaveBeenCalledTimes(5);
    socket.message(sessionMetadata);
    await parts;
  });

  it('handles an already aborted request without opening a socket', async () => {
    const controller = new AbortController();
    controller.abort(new Error('stop'));
    const result = await model().doStream({
      text: text('Hello'),
      voice: 'haley',
      abortSignal: controller.signal,
    });
    await expect(convertReadableStreamToArray(result.stream)).rejects.toThrow(
      'stop',
    );
    expect(MockWebSocket.instances).toHaveLength(0);
  });

  it('stops submitting text while queued audio is over the budget and resumes when the consumer reads', async () => {
    let textController!: ReadableStreamDefaultController<SpeechModelV4StreamTextPart>;
    const result = await model().doStream({
      text: new ReadableStream<SpeechModelV4StreamTextPart>({
        start(controller) {
          textController = controller;
        },
      }),
      voice: 'haley',
    });
    const socket = MockWebSocket.instances[0];
    socket.open();
    await flush();

    textController.enqueue({ type: 'text', text: 'First.' });
    await flush();
    expect(socket.sentMessages()).toEqual([{ type: 'Speak', text: 'First.' }]);

    // The server synthesizes more audio than the consumer has read.
    const frameBytes = Math.floor(AUDIO_BACKPRESSURE_BUDGET_BYTES / 2) + 1024;
    socket.audioBytes(new Uint8Array(frameBytes));
    socket.audioBytes(new Uint8Array(frameBytes));
    await flush();

    // The next text part is not submitted while the queue is over the budget.
    textController.enqueue({ type: 'text', text: 'Second.' });
    await flush();
    expect(socket.sentMessages()).toEqual([{ type: 'Speak', text: 'First.' }]);

    // Reading one frame makes room, so the pending part is submitted.
    const reader = result.stream.getReader();
    await reader.read(); // stream-start
    await reader.read(); // first audio frame
    await flush();
    expect(socket.sentMessages()).toEqual([
      { type: 'Speak', text: 'First.' },
      { type: 'Speak', text: 'Second.' },
    ]);
    await reader.cancel();
  });

  it('delivers every audio frame unchanged to a draining consumer', async () => {
    const result = await model().doStream({
      text: text('Hello'),
      voice: 'haley',
    });
    const parts = convertReadableStreamToArray(result.stream);
    const socket = MockWebSocket.instances[0];
    socket.open();
    await flush();

    const frameBytes = Math.floor(AUDIO_BACKPRESSURE_BUDGET_BYTES / 2) + 1;
    const frames = [
      new Uint8Array(frameBytes).fill(1),
      new Uint8Array(frameBytes).fill(2),
    ];
    for (const frame of frames) socket.audioBytes(frame);
    socket.message(sessionMetadata);

    const values = await parts;
    const audio = values
      .filter(part => part.type === 'audio')
      .map(part => part.audio as Uint8Array);
    expect(audio.map(frame => frame.byteLength)).toEqual(
      frames.map(frame => frame.byteLength),
    );
    expect(audio.map(hashBytes)).toEqual(frames.map(hashBytes));
  });

  it('closes the socket when the consumer cancels during a backpressure pause', async () => {
    let textController!: ReadableStreamDefaultController<SpeechModelV4StreamTextPart>;
    const cancel = vi.fn();
    const result = await model().doStream({
      text: new ReadableStream<SpeechModelV4StreamTextPart>({
        start(controller) {
          textController = controller;
        },
        cancel,
      }),
      voice: 'haley',
    });
    const socket = MockWebSocket.instances[0];
    socket.open();
    await flush();

    textController.enqueue({ type: 'text', text: 'First.' });
    await flush();
    socket.audioBytes(new Uint8Array(AUDIO_BACKPRESSURE_BUDGET_BYTES + 1));
    await flush();
    // Reading the next part blocks on the full audio queue.
    textController.enqueue({ type: 'text', text: 'Second.' });
    await flush();
    expect(socket.sentMessages()).toEqual([{ type: 'Speak', text: 'First.' }]);

    await result.stream.cancel();
    expect(socket.close).toHaveBeenCalled();
    expect(cancel).toHaveBeenCalled();
  });

  it('rejects and closes without hanging when aborted during a backpressure pause', async () => {
    const abortController = new AbortController();
    let textController!: ReadableStreamDefaultController<SpeechModelV4StreamTextPart>;
    const result = await model().doStream({
      text: new ReadableStream<SpeechModelV4StreamTextPart>({
        start(controller) {
          textController = controller;
        },
      }),
      voice: 'haley',
      abortSignal: abortController.signal,
    });
    const socket = MockWebSocket.instances[0];
    socket.open();
    await flush();

    textController.enqueue({ type: 'text', text: 'First.' });
    await flush();
    socket.audioBytes(new Uint8Array(AUDIO_BACKPRESSURE_BUDGET_BYTES + 1));
    await flush();
    textController.enqueue({ type: 'text', text: 'Second.' });
    await flush();
    expect(socket.sentMessages()).toEqual([{ type: 'Speak', text: 'First.' }]);

    abortController.abort(new Error('stop'));
    await expect(convertReadableStreamToArray(result.stream)).rejects.toThrow(
      'stop',
    );
    expect(socket.close).toHaveBeenCalled();
  });

  it('keeps the session alive while paused, then resumes, flushes, and closes', async () => {
    vi.useFakeTimers();
    let textController!: ReadableStreamDefaultController<SpeechModelV4StreamTextPart>;
    const result = await model().doStream({
      text: new ReadableStream<SpeechModelV4StreamTextPart>({
        start(controller) {
          textController = controller;
        },
      }),
      voice: 'haley',
    });
    const socket = MockWebSocket.instances[0];
    socket.open();
    await vi.advanceTimersByTimeAsync(0);

    textController.enqueue({ type: 'text', text: 'First.' });
    await vi.advanceTimersByTimeAsync(0);
    expect(socket.sentMessages()).toEqual([{ type: 'Speak', text: 'First.' }]);

    // Fill the audio queue; the next part pauses before it is submitted.
    socket.audioBytes(new Uint8Array(AUDIO_BACKPRESSURE_BUDGET_BYTES + 1));
    await vi.advanceTimersByTimeAsync(0);
    textController.enqueue({ type: 'text', text: 'Second.' });
    await vi.advanceTimersByTimeAsync(0);
    expect(socket.sentMessages()).toEqual([{ type: 'Speak', text: 'First.' }]);

    // The keepalive still runs while text submission is paused.
    await vi.advanceTimersByTimeAsync(KEEPALIVE_INTERVAL_MS);
    expect(socket.sentMessages()).toEqual([
      { type: 'Speak', text: 'First.' },
      { type: 'Configure' },
    ]);

    // Draining makes room, the pending part is submitted, and the turn ends.
    const reader = result.stream.getReader();
    await reader.read(); // stream-start
    await reader.read(); // audio frame
    await vi.advanceTimersByTimeAsync(0);
    expect(socket.sentMessages().slice(2)).toEqual([
      { type: 'Speak', text: 'Second.' },
    ]);

    textController.close();
    await vi.advanceTimersByTimeAsync(0);
    expect(socket.sentMessages().at(-1)).toEqual({ type: 'Flush' });
    socket.message(speechMetadata);
    await vi.advanceTimersByTimeAsync(0);
    expect(socket.sentMessages().at(-1)).toEqual({ type: 'Close' });

    // Omit the server's billable count so the local `sentCharacters` total is
    // exercised: "First." + "Second." is 13 characters.
    socket.message({
      ...sessionMetadata,
      total_billable_character_count: undefined,
    });
    const rest: unknown[] = [];
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      rest.push(value);
    }
    expect(rest.at(-1)).toMatchObject({
      type: 'finish',
      usage: { inputCharacters: 13 },
    });
  });

  it('errors without hanging when the socket closes during a backpressure pause', async () => {
    let textController!: ReadableStreamDefaultController<SpeechModelV4StreamTextPart>;
    const result = await model().doStream({
      text: new ReadableStream<SpeechModelV4StreamTextPart>({
        start(controller) {
          textController = controller;
        },
      }),
      voice: 'haley',
    });
    const socket = MockWebSocket.instances[0];
    socket.open();
    await flush();

    textController.enqueue({ type: 'text', text: 'First.' });
    await flush();
    socket.audioBytes(new Uint8Array(AUDIO_BACKPRESSURE_BUDGET_BYTES + 1));
    await flush();
    textController.enqueue({ type: 'text', text: 'Second.' });
    await flush();
    expect(socket.sentMessages()).toEqual([{ type: 'Speak', text: 'First.' }]);

    socket.serverClose(1011, 'server error');
    await flush();
    await expect(convertReadableStreamToArray(result.stream)).rejects.toThrow(
      'closed before completion (1011): server error',
    );
    expect(socket.close).toHaveBeenCalled();
  });

  it('delivers audio received during a backpressure pause to a consumer that drains', async () => {
    let textController!: ReadableStreamDefaultController<SpeechModelV4StreamTextPart>;
    const result = await model().doStream({
      text: new ReadableStream<SpeechModelV4StreamTextPart>({
        start(controller) {
          textController = controller;
        },
      }),
      voice: 'haley',
    });
    const socket = MockWebSocket.instances[0];
    socket.open();
    await flush();

    textController.enqueue({ type: 'text', text: 'First.' });
    await flush();
    const frameBytes = Math.floor(AUDIO_BACKPRESSURE_BUDGET_BYTES / 2) + 1024;
    const frames = [
      new Uint8Array(frameBytes).fill(3),
      new Uint8Array(frameBytes).fill(4),
    ];
    for (const frame of frames) socket.audioBytes(frame);
    await flush();
    textController.enqueue({ type: 'text', text: 'Second.' });
    await flush();
    // Paused: the second part is not submitted yet.
    expect(socket.sentMessages()).toEqual([{ type: 'Speak', text: 'First.' }]);

    // A consumer that now drains receives the queued audio unchanged.
    const parts = convertReadableStreamToArray(result.stream);
    socket.message(sessionMetadata);
    const values = await parts;
    const audio = values
      .filter(part => part.type === 'audio')
      .map(part => part.audio as Uint8Array);
    expect(audio.map(frame => frame.byteLength)).toEqual(
      frames.map(frame => frame.byteLength),
    );
    expect(audio.map(hashBytes)).toEqual(frames.map(hashBytes));
  });

  it('sends each part as it arrives, split surrogates included', async () => {
    const result = await model().doStream({
      text: text('Hi \ud83d', '\ude00 there'),
      voice: 'haley',
    });
    const socket = MockWebSocket.instances[0];
    socket.open();
    await flush();
    expect(socket.sentMessages()).toEqual([
      { type: 'Speak', text: 'Hi \ud83d' },
      { type: 'Speak', text: '\ude00 there' },
      { type: 'Flush' },
    ]);
    await result.stream.cancel();
  });
});

describe('Deepgram Aura speech streaming', () => {
  const auraMetadata = {
    type: 'Metadata',
    request_id: 'request-id',
    model_name: 'aura-2-thalia-en',
    model_version: '2025-04-07.0',
    model_uuid: 'model-uuid',
  };

  beforeEach(() => {
    MockWebSocket.instances = [];
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('uses the /v1/speak endpoint, the composed Aura voice, auth subprotocols, and options', async () => {
    const result = await model('aura-2').doStream({
      text: text('Hello'),
      voice: 'thalia',
      language: 'en',
      speed: 1.1,
      outputFormat: { type: 'audio/pcm', rate: 16000 },
      headers: { 'X-Request': 'request' },
      providerOptions: {
        deepgram: { mipOptOut: true, tag: ['one', 'two'] },
      },
    });
    const socket = MockWebSocket.instances[0];
    const url = new URL(socket.url);
    expect(url.origin + url.pathname).toBe('wss://api.deepgram.com/v1/speak');
    expect([...url.searchParams.keys()].sort()).toEqual([
      'encoding',
      'mip_opt_out',
      'model',
      'sample_rate',
      'speed',
      'tag',
      'tag',
    ]);
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      model: 'aura-2-thalia-en',
      encoding: 'linear16',
      sample_rate: '16000',
      speed: '1.1',
      mip_opt_out: 'true',
    });
    expect(url.searchParams.getAll('tag')).toEqual(['one', 'two']);
    expect(socket.protocols).toEqual(['token', 'test-key']);
    expect(socket.options?.headers).toMatchObject({
      authorization: 'Token test-key',
      'x-request': 'request',
    });
    expect(result.request?.body).not.toContain('test-key');
    await result.stream.cancel();
    expect(socket.close).toHaveBeenCalled();
  });

  it.each([
    ['aura-2', 'thalia', 'aura-2-thalia-en'],
    ['aura', 'asteria', 'aura-asteria-en'],
    ['aura-2-helena-en', undefined, 'aura-2-helena-en'],
  ])(
    'streams %s with voice %j as %s at the 24 kHz PCM default',
    async (modelId, voice, upstream) => {
      const result = await model(modelId).doStream({
        text: text('Hello'),
        voice,
      });
      const url = new URL(MockWebSocket.instances[0].url);
      expect(url.pathname).toBe('/v1/speak');
      expect(Object.fromEntries(url.searchParams)).toEqual({
        model: upstream,
        encoding: 'linear16',
        sample_rate: '24000',
      });
      await result.stream.cancel();
    },
  );

  it.each([
    ['audio/pcmu', 'mulaw'],
    ['audio/pcma', 'alaw'],
  ])('supports %s at its 8 kHz default', async (type, encoding) => {
    const result = await model('aura-2').doStream({
      text: text('Hello'),
      voice: 'thalia',
      outputFormat: { type },
    });
    const url = new URL(MockWebSocket.instances[0].url);
    expect(url.searchParams.get('encoding')).toBe(encoding);
    expect(url.searchParams.get('sample_rate')).toBe('8000');
    await result.stream.cancel();
  });

  it.each([
    { type: 'audio/mpeg' },
    { type: 'audio/pcm', rate: 44100 },
    { type: 'audio/pcmu', rate: 24000 },
  ])(
    'rejects output formats the Aura socket cannot emit, before connecting: %j',
    async outputFormat => {
      const cancel = vi.fn();
      const error = await model('aura-2')
        .doStream({
          text: new ReadableStream({ cancel }),
          voice: 'thalia',
          outputFormat,
        })
        .catch(error => error);
      expect(InvalidArgumentError.isInstance(error)).toBe(true);
      expect(error.message).toContain('48000 Hz for Aura');
      expect(cancel).toHaveBeenCalled();
      expect(MockWebSocket.instances).toHaveLength(0);
    },
  );

  it('rejects a missing voice for a non-English language as on batch, before connecting', async () => {
    const cancel = vi.fn();
    const error = await model('aura-2')
      .doStream({ text: new ReadableStream({ cancel }), language: 'es' })
      .catch(error => error);
    expect(error.message).toContain('requires a `voice` to be set');
    expect(cancel).toHaveBeenCalled();
    expect(MockWebSocket.instances).toHaveLength(0);
  });

  it('rejects the callback option before connecting', async () => {
    const error = await model('aura-2')
      .doStream({
        text: text('Hello'),
        voice: 'thalia',
        providerOptions: {
          deepgram: { callback: 'https://example.com/callback' },
        },
      })
      .catch(error => error);
    expect(InvalidArgumentError.isInstance(error)).toBe(true);
    expect(error.argument).toBe('providerOptions.deepgram.callback');
    expect(MockWebSocket.instances).toHaveLength(0);
  });

  it('warns that expressivity is a Flux option and leaves it off the URL', async () => {
    const result = await model('aura-2').doStream({
      text: text(),
      voice: 'thalia',
      providerOptions: { deepgram: { expressivity: 1 } },
    });
    const parts = convertReadableStreamToArray(result.stream);
    const socket = MockWebSocket.instances[0];
    expect(new URL(socket.url).searchParams.has('expressivity')).toBe(false);
    socket.open();
    await flush();
    socket.serverClose(1000);
    expect((await parts)[0]).toEqual({
      type: 'stream-start',
      warnings: [
        {
          type: 'unsupported',
          feature: 'providerOptions.deepgram.expressivity',
          details:
            'Expressivity is only supported by Flux TTS models and was ignored for "aura-2".',
        },
      ],
    });
  });

  it('sends text parts as Speak messages, flushes, closes after Flushed, and finishes on the close', async () => {
    vi.useFakeTimers();
    const result = await model('aura-2').doStream({
      text: text('Hello ', '', 'there.'),
      voice: 'thalia',
    });
    const parts = convertReadableStreamToArray(result.stream);
    const socket = MockWebSocket.instances[0];
    socket.open();
    await vi.advanceTimersByTimeAsync(0);
    expect(socket.sentMessages()).toEqual([
      { type: 'Speak', text: 'Hello ' },
      { type: 'Speak', text: 'there.' },
      { type: 'Flush' },
    ]);

    // No keepalive: the Aura socket has no inactivity timeout to reset.
    await vi.advanceTimersByTimeAsync(KEEPALIVE_INTERVAL_MS * 3);
    expect(socket.send).toHaveBeenCalledTimes(3);

    socket.message({ type: 'Flushed', sequence_id: 0 });
    await vi.advanceTimersByTimeAsync(0);
    expect(socket.sentMessages().at(-1)).toEqual({ type: 'Close' });
    socket.serverClose(1000);
    expect((await parts).at(-1)).toEqual({
      type: 'finish',
      usage: { inputCharacters: 12 },
      providerMetadata: { deepgram: {} },
    });
  });

  it('emits audio frames, response metadata, raw chunks, usage, and provider metadata', async () => {
    const result = await model('aura-2').doStream({
      text: text('Hello there.'),
      voice: 'thalia',
      includeRawChunks: true,
    });
    const parts = convertReadableStreamToArray(result.stream);
    const socket = MockWebSocket.instances[0];
    socket.open();
    await flush();
    socket.message(auraMetadata);
    socket.audio([1, 2]);
    socket.audio([]);
    socket.audio([3, 4]);
    socket.message({ type: 'Flushed', sequence_id: 0 });
    await flush();
    socket.serverClose(1000);
    const values = await parts;

    expect(values[0]).toEqual({ type: 'stream-start', warnings: [] });
    expect(values).toContainEqual({
      type: 'response-metadata',
      timestamp: expect.any(Date),
      modelId: 'aura-2',
      body: auraMetadata,
    });
    expect(values.filter(part => part.type === 'audio')).toEqual([
      {
        type: 'audio',
        audio: new Uint8Array([1, 2]),
        audioFormat: { type: 'audio/pcm', rate: 24000 },
      },
      {
        type: 'audio',
        audio: new Uint8Array([3, 4]),
        audioFormat: { type: 'audio/pcm', rate: 24000 },
      },
    ]);
    expect(values.filter(part => part.type === 'raw')).toEqual(
      [auraMetadata, { type: 'Flushed', sequence_id: 0 }].map(rawValue => ({
        type: 'raw',
        rawValue,
      })),
    );
    expect(values.at(-1)).toEqual({
      type: 'finish',
      usage: { inputCharacters: 12 },
      providerMetadata: {
        deepgram: { modelName: 'aura-2-thalia-en', requestId: 'request-id' },
      },
    });
  });

  it('counts input characters as Unicode code points', async () => {
    const result = await model('aura-2').doStream({
      // 3 code points in 4 UTF-16 code units and 9 UTF-8 bytes.
      text: text('é日', '😀'),
      voice: 'thalia',
    });
    const parts = convertReadableStreamToArray(result.stream);
    const socket = MockWebSocket.instances[0];
    socket.open();
    await flush();
    socket.message({ type: 'Flushed', sequence_id: 0 });
    await flush();
    socket.serverClose(1000);
    expect((await parts).at(-1)).toMatchObject({
      type: 'finish',
      usage: { inputCharacters: 3 },
    });
  });

  it('closes without a flush when there is no text to speak', async () => {
    const result = await model('aura-2').doStream({
      text: text(),
      voice: 'thalia',
    });
    const parts = convertReadableStreamToArray(result.stream);
    const socket = MockWebSocket.instances[0];
    socket.open();
    await flush();
    expect(socket.sentMessages()).toEqual([{ type: 'Close' }]);
    socket.serverClose(1000);
    expect((await parts).at(-1)).toMatchObject({
      type: 'finish',
      usage: { inputCharacters: 0 },
    });
  });

  it('ignores a Flushed message before the end of the text', async () => {
    let textController!: ReadableStreamDefaultController<SpeechModelV4StreamTextPart>;
    const result = await model('aura-2').doStream({
      text: new ReadableStream<SpeechModelV4StreamTextPart>({
        start(controller) {
          textController = controller;
          controller.enqueue({ type: 'text', text: 'Hello.' });
        },
      }),
      voice: 'thalia',
    });
    const parts = convertReadableStreamToArray(result.stream);
    const socket = MockWebSocket.instances[0];
    socket.open();
    await flush();
    socket.message({ type: 'Flushed', sequence_id: 0 });
    await flush();
    expect(socket.sentMessages()).toEqual([{ type: 'Speak', text: 'Hello.' }]);
    textController.close();
    await flush();
    expect(socket.sentMessages().at(-1)).toEqual({ type: 'Flush' });
    socket.message({ type: 'Flushed', sequence_id: 1 });
    await flush();
    socket.serverClose(1000);
    expect((await parts).at(-1)).toMatchObject({ type: 'finish' });
  });

  it('reports a Warning as a non-fatal error part and keeps streaming', async () => {
    const result = await model('aura-2').doStream({
      text: text('Hello.'),
      voice: 'thalia',
    });
    const parts = convertReadableStreamToArray(result.stream);
    const socket = MockWebSocket.instances[0];
    socket.open();
    await flush();
    socket.message({
      type: 'Warning',
      code: 'FLUSH_LIMIT',
      description: 'Too many flush messages.',
    });
    socket.audio([1, 2]);
    socket.message({ type: 'Flushed', sequence_id: 0 });
    await flush();
    socket.serverClose(1000);
    const values = await parts;
    const errors = values.filter(part => part.type === 'error');
    expect(errors).toHaveLength(1);
    expect((errors[0] as { error: Error }).error.message).toBe(
      'Deepgram speech stream warning: Too many flush messages.',
    );
    expect(values.filter(part => part.type === 'audio')).toHaveLength(1);
    expect(values.at(-1)).toMatchObject({ type: 'finish' });
  });

  it.each([
    [
      'a close before Close is sent',
      async (socket: MockWebSocket) => socket.serverClose(1000),
      'closed before completion (1000).',
    ],
    [
      'an abnormal close after Close is sent',
      async (socket: MockWebSocket) => {
        socket.message({ type: 'Flushed', sequence_id: 0 });
        await flush();
        socket.serverClose(1011, 'server error');
      },
      'closed before completion (1011): server error',
    ],
  ])('errors the stream on %s', async (_name, trigger, message) => {
    const result = await model('aura-2').doStream({
      text: text('Hello'),
      voice: 'thalia',
    });
    const parts = convertReadableStreamToArray(result.stream);
    const failure = expect(parts).rejects.toThrow(message);
    const socket = MockWebSocket.instances[0];
    socket.open();
    await flush();
    await trigger(socket);
    await failure;
  });

  it('aborts an active connection and cancels a pending text read', async () => {
    const abortController = new AbortController();
    const cancel = vi.fn();
    const result = await model('aura-2').doStream({
      text: new ReadableStream<SpeechModelV4StreamTextPart>({ cancel }),
      voice: 'thalia',
      abortSignal: abortController.signal,
    });
    const parts = convertReadableStreamToArray(result.stream);
    const failure = expect(parts).rejects.toThrow('stop');
    const socket = MockWebSocket.instances[0];
    socket.open();
    abortController.abort(new Error('stop'));
    await failure;
    expect(cancel).toHaveBeenCalledOnce();
    expect(socket.close).toHaveBeenCalled();
    expect(socket.send).not.toHaveBeenCalled();
  });

  it.each(['helena', 'aura-2-helena-en', 'aura-2-thalia-es', 'flux-thalia-en'])(
    'errors the stream when a text part requests another voice (%s)',
    async partVoice => {
      const result = await model('aura-2').doStream({
        text: text('Hello', { type: 'text', text: 'Hi', voice: partVoice }),
        voice: 'thalia',
      });
      const parts = convertReadableStreamToArray(result.stream);
      const socket = MockWebSocket.instances[0];
      socket.open();
      await expect(parts).rejects.toThrow('single voice per stream ("thalia")');
      expect(socket.close).toHaveBeenCalled();
    },
  );

  it.each([
    ['aura-2', 'aura-2-thalia-en', 'thalia'],
    ['aura-2', 'thalia', 'aura-2-thalia-en'],
    ['aura-2', undefined, 'aura-2-thalia'],
  ])(
    'accepts %s voice %j in a text part of voice %j',
    async (modelId, voice, partVoice) => {
      const result = await model(modelId).doStream({
        text: text('Hello', { type: 'text', text: ' again', voice: partVoice }),
        voice,
      });
      const socket = MockWebSocket.instances[0];
      socket.open();
      await flush();
      expect(socket.sentMessages()).toContainEqual({
        type: 'Speak',
        text: ' again',
      });
      await result.stream.cancel();
    },
  );

  it.each(['nova-3', 'aura-3', 'Aura-2', '', 'aura-2-thalia', 'aura-2-en'])(
    'rejects %j, which is neither Flux nor an Aura voice, before connecting',
    async modelId => {
      const cancel = vi.fn();
      const error = await model(modelId)
        .doStream({ text: new ReadableStream({ cancel }), voice: 'thalia' })
        .catch(error => error);
      expect(UnsupportedFunctionalityError.isInstance(error)).toBe(true);
      expect(error.message).toContain('requires a Flux TTS or Aura voice');
      expect(cancel).toHaveBeenCalled();
      expect(MockWebSocket.instances).toHaveLength(0);
    },
  );

  // The rule applies to the dialed ID, so a full ID and the same ID composed
  // from a family, voice and language are treated alike.
  it.each([
    ['upper case', 'AURA-2-THALIA-EN', {}, 'AURA-2-THALIA-EN'],
    ['an upper-case language', 'aura-2-thalia-EN', {}, 'aura-2-thalia-EN'],
    [
      'an upper-case composed voice',
      'aura-2',
      { voice: 'Thalia' },
      'aura-2-Thalia-en',
    ],
    ['a three-letter language', 'aura-2-thalia-eng', {}, 'aura-2-thalia-eng'],
    ['a regional suffix', 'aura-2-thalia-en-us', {}, 'aura-2-thalia-en-us'],
    [
      'a composed regional language',
      'aura-2',
      { voice: 'thalia', language: 'en-US' },
      'aura-2-thalia-en-US',
    ],
    ['trailing text', 'aura-2-thalia-en?x=1', {}, 'aura-2-thalia-en?x=1'],
    ['leading text', 'x-aura-2-thalia-en', {}, 'x-aura-2-thalia-en'],
  ])(
    'rejects an ID with %s before connecting',
    async (_label, modelId, callOptions, dialed) => {
      const error = await model(modelId)
        .doStream({ text: text('Hello'), ...callOptions })
        .catch(error => error);
      expect(UnsupportedFunctionalityError.isInstance(error)).toBe(true);
      expect(error.message).toContain(`"${dialed}" is not one`);
      expect(MockWebSocket.instances).toHaveLength(0);
    },
  );

  it.each([
    ['aura-2', { voice: 'thalia', language: 'es' }, 'aura-2-thalia-es'],
    ['aura', { voice: 'asteria' }, 'aura-asteria-en'],
  ])(
    'streams %s composed with %j as %s',
    async (modelId, callOptions, dialed) => {
      const result = await model(modelId).doStream({
        text: text('Hello'),
        ...callOptions,
      });
      expect(
        new URL(MockWebSocket.instances[0].url).searchParams.get('model'),
      ).toBe(dialed);
      await result.stream.cancel();
    },
  );

  it.each(['aura-2-agustina-es', 'aura-2-ama-ja', 'aura-zeus-en'])(
    'streams the documented voice ID %s',
    async modelId => {
      const result = await model(modelId).doStream({ text: text('Hola') });
      expect(
        new URL(MockWebSocket.instances[0].url).searchParams.get('model'),
      ).toBe(modelId);
      await result.stream.cancel();
    },
  );

  it('fails the stream on an Error message, as on Flux', async () => {
    const result = await model('aura-2').doStream({
      text: text('Hello'),
      voice: 'thalia',
    });
    const parts = convertReadableStreamToArray(result.stream);
    const failure = expect(parts).rejects.toThrow(
      'Deepgram speech stream error: Something failed.',
    );
    const socket = MockWebSocket.instances[0];
    socket.open();
    await flush();
    socket.message({
      type: 'Error',
      code: 'SOME_ERROR',
      description: 'Something failed.',
    });
    await failure;
    expect(socket.close).toHaveBeenCalled();
  });

  it.each([
    ['an unknown type', { type: 'Mystery' }],
    [
      'a Flux-only message',
      { ...sessionMetadata, total_billable_character_count: 99 },
    ],
  ])(
    'ignores %s, as on Flux, and finishes normally',
    async (_label, message) => {
      const result = await model('aura-2').doStream({
        text: text('Hello.'),
        voice: 'thalia',
      });
      const parts = convertReadableStreamToArray(result.stream);
      const socket = MockWebSocket.instances[0];
      socket.open();
      await flush();
      socket.message(message);
      socket.message({ type: 'Cleared', sequence_id: 0 });
      socket.audio([1, 2]);
      socket.message({ type: 'Flushed', sequence_id: 0 });
      await flush();
      socket.serverClose(1000);
      const values = await parts;
      expect(values.filter(part => part.type === 'error')).toEqual([]);
      expect(values.filter(part => part.type === 'audio')).toHaveLength(1);
      // The finish comes from the close after `Close`, with the SDK's count,
      // not from a Flux-only message.
      expect(values.at(-1)).toEqual({
        type: 'finish',
        usage: { inputCharacters: 6 },
        providerMetadata: { deepgram: {} },
      });
    },
  );

  it.each([
    [
      'across two parts',
      ['Hi \ud83d', '\ude00 there'],
      ['Hi ', '\ud83d\ude00 there'],
      10,
    ],
    ['as a part of its own', ['\ud83d', '\ude00'], ['\ud83d\ude00'], 1],
    ['at the end of the text', ['Hi \ud83d'], ['Hi ', '\ud83d'], 4],
  ])(
    'keeps a surrogate pair split %s together and counts it once',
    async (_label, input, sent, characters) => {
      const result = await model('aura-2').doStream({
        text: text(...input),
        voice: 'thalia',
      });
      const parts = convertReadableStreamToArray(result.stream);
      const socket = MockWebSocket.instances[0];
      socket.open();
      await flush();
      expect(socket.sentMessages()).toEqual([
        ...sent.map(part => ({ type: 'Speak', text: part })),
        { type: 'Flush' },
      ]);
      socket.message({ type: 'Flushed', sequence_id: 0 });
      await flush();
      socket.serverClose(1000);
      expect((await parts).at(-1)).toMatchObject({
        type: 'finish',
        usage: { inputCharacters: characters },
      });
    },
  );

  it('accepts text parts that name the stream voice of a full Aura voice ID', async () => {
    const result = await model('aura-asteria-en').doStream({
      text: text({ type: 'text', text: 'Hi.', voice: 'asteria' }),
    });
    const parts = convertReadableStreamToArray(result.stream);
    const socket = MockWebSocket.instances[0];
    socket.open();
    await flush();
    expect(socket.sentMessages()).toEqual([
      { type: 'Speak', text: 'Hi.' },
      { type: 'Flush' },
    ]);
    socket.message({ type: 'Flushed', sequence_id: 0 });
    await flush();
    socket.serverClose(1000);
    expect((await parts).at(-1)).toMatchObject({ type: 'finish' });
  });
});
