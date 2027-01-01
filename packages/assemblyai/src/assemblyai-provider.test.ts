import { InvalidArgumentError } from '@ai-sdk/provider';
import { type WebSocketConstructor } from '@ai-sdk/provider-utils';
import { convertArrayToReadableStream } from '@ai-sdk/provider-utils/test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAssemblyAI, type AssemblyAIRegion } from './assemblyai-provider';

vi.mock('./version', () => ({
  VERSION: '0.0.0-test',
}));

function createTranscriptionFetchMock() {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.endsWith('/v2/upload')) {
      return new Response(
        JSON.stringify({
          upload_url: 'https://storage.assemblyai.com/mock-upload-url',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (url.endsWith('/v2/transcript')) {
      return new Response(
        JSON.stringify({
          id: 'tr_123',
          status: 'queued',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    return new Response(
      JSON.stringify({
        id: 'tr_123',
        status: 'completed',
        text: 'hello world',
        language_code: 'en',
        audio_duration: 1.2,
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  });
}

function createSpeechFetchMock() {
  return vi.fn(
    async (_input: RequestInfo | URL) =>
      new Response(new Uint8Array([1, 2, 3]), {
        status: 200,
        headers: { 'Content-Type': 'audio/mpeg' },
      }),
  );
}

class RecordingWebSocket {
  static urls: string[] = [];
  readyState = 1;
  private listeners = new Map<string, Array<(event: any) => void>>();

  constructor(readonly url: string | URL) {
    RecordingWebSocket.urls.push(String(url));
    queueMicrotask(() => {
      this.emit('open', {});
      this.emit('message', {
        data: JSON.stringify({ type: 'Begin', id: 'sess_1' }),
      });
    });
  }

  addEventListener(type: string, listener: (event: any) => void) {
    const existing = this.listeners.get(type) ?? [];
    existing.push(listener);
    this.listeners.set(type, existing);
  }

  removeEventListener(type: string, listener: (event: any) => void) {
    const existing = this.listeners.get(type) ?? [];
    this.listeners.set(
      type,
      existing.filter(item => item !== listener),
    );
  }

  send = vi.fn((payload: unknown) => {
    if (typeof payload === 'string' && payload.includes('"Terminate"')) {
      queueMicrotask(() => {
        this.emit('message', {
          data: JSON.stringify({
            type: 'Termination',
            audio_duration_seconds: 0.1,
            session_duration_seconds: 0.2,
          }),
        });
      });
    }
  });

  close = vi.fn(() => {
    this.readyState = 3;
  });

  private emit(type: string, event: any) {
    for (const listener of this.listeners.get(type) ?? []) {
      listener(event);
    }
  }
}

describe('createAssemblyAI', () => {
  const originalBaseUrl = process.env.ASSEMBLYAI_BASE_URL;

  beforeEach(() => {
    RecordingWebSocket.urls = [];
  });

  afterEach(() => {
    if (originalBaseUrl === undefined) {
      delete process.env.ASSEMBLYAI_BASE_URL;
    } else {
      process.env.ASSEMBLYAI_BASE_URL = originalBaseUrl;
    }
  });

  it('uses US hosts by default for transcription, streaming, and speech', async () => {
    delete process.env.ASSEMBLYAI_BASE_URL;
    const transcriptionFetch = createTranscriptionFetchMock();
    const speechFetch = createSpeechFetchMock();

    const transcriptionProvider = createAssemblyAI({
      apiKey: 'test-api-key',
      fetch: transcriptionFetch,
      webSocket: RecordingWebSocket as unknown as WebSocketConstructor,
    });
    await transcriptionProvider.transcription('assemblyai-stt-3-7').doGenerate({
      audio: new Uint8Array([1, 2, 3]),
      mediaType: 'audio/mp3',
    });

    expect(
      transcriptionFetch.mock.calls.map(([url]) => String(url)),
    ).toStrictEqual([
      'https://api.assemblyai.com/v2/upload',
      'https://api.assemblyai.com/v2/transcript',
      'https://api.assemblyai.com/v2/transcript/tr_123',
    ]);

    const streamResult = await transcriptionProvider.transcription(
      'assemblyai-stt-3-7-realtime',
    ).doStream!({
      audio: convertArrayToReadableStream([new Uint8Array(640)]),
      inputAudioFormat: { type: 'audio/pcm', rate: 16000 },
    });
    await streamResult.stream.cancel();

    expect(RecordingWebSocket.urls[0]).toMatch(
      /^wss:\/\/streaming\.assemblyai\.com\/v3\/ws\?/,
    );

    const speechProvider = createAssemblyAI({
      apiKey: 'test-api-key',
      fetch: speechFetch,
    });
    await speechProvider.speech('assemblyai-tts-1').doGenerate({
      text: 'Hello',
    });

    expect(String(speechFetch.mock.calls[0][0])).toBe(
      'https://tts.us.assemblyai.com/v1/speech',
    );
  });

  it('routes all endpoints to EU hosts when region is "eu"', async () => {
    delete process.env.ASSEMBLYAI_BASE_URL;
    const transcriptionFetch = createTranscriptionFetchMock();
    const speechFetch = createSpeechFetchMock();

    const transcriptionProvider = createAssemblyAI({
      apiKey: 'test-api-key',
      region: 'eu',
      fetch: transcriptionFetch,
      webSocket: RecordingWebSocket as unknown as WebSocketConstructor,
    });
    await transcriptionProvider.transcription('assemblyai-stt-3-7').doGenerate({
      audio: new Uint8Array([1, 2, 3]),
      mediaType: 'audio/mp3',
    });

    expect(
      transcriptionFetch.mock.calls.map(([url]) => String(url)),
    ).toStrictEqual([
      'https://api.eu.assemblyai.com/v2/upload',
      'https://api.eu.assemblyai.com/v2/transcript',
      'https://api.eu.assemblyai.com/v2/transcript/tr_123',
    ]);

    const streamResult = await transcriptionProvider.transcription(
      'assemblyai-stt-3-7-realtime',
    ).doStream!({
      audio: convertArrayToReadableStream([new Uint8Array(640)]),
      inputAudioFormat: { type: 'audio/pcm', rate: 16000 },
    });
    await streamResult.stream.cancel();

    expect(RecordingWebSocket.urls[0]).toMatch(
      /^wss:\/\/streaming\.eu\.assemblyai\.com\/v3\/ws\?/,
    );

    const speechProvider = createAssemblyAI({
      apiKey: 'test-api-key',
      region: 'eu',
      fetch: speechFetch,
    });
    await speechProvider.speech('assemblyai-tts-1').doGenerate({
      text: 'Hello',
    });

    expect(String(speechFetch.mock.calls[0][0])).toBe(
      'https://tts.eu.assemblyai.com/v1/speech',
    );
  });

  it('supports custom baseURL, streamingBaseURL, and speechBaseURL overriding region defaults and stripping trailing slashes', async () => {
    const transcriptionFetch = createTranscriptionFetchMock();
    const speechFetch = createSpeechFetchMock();

    const transcriptionProvider = createAssemblyAI({
      apiKey: 'test-api-key',
      region: 'eu',
      baseURL: 'https://proxy.example.com/assemblyai/',
      streamingBaseURL: 'wss://ws-proxy.example.com/assemblyai/',
      fetch: transcriptionFetch,
      webSocket: RecordingWebSocket as unknown as WebSocketConstructor,
    });
    await transcriptionProvider.transcription('assemblyai-stt-3-7').doGenerate({
      audio: new Uint8Array([1, 2, 3]),
      mediaType: 'audio/mp3',
    });

    expect(
      transcriptionFetch.mock.calls.map(([url]) => String(url)),
    ).toStrictEqual([
      'https://proxy.example.com/assemblyai/v2/upload',
      'https://proxy.example.com/assemblyai/v2/transcript',
      'https://proxy.example.com/assemblyai/v2/transcript/tr_123',
    ]);

    const streamResult = await transcriptionProvider.transcription(
      'assemblyai-stt-3-7-realtime',
    ).doStream!({
      audio: convertArrayToReadableStream([new Uint8Array(640)]),
      inputAudioFormat: { type: 'audio/pcm', rate: 16000 },
    });
    await streamResult.stream.cancel();

    expect(RecordingWebSocket.urls[0]).toMatch(
      /^wss:\/\/ws-proxy\.example\.com\/assemblyai\/v3\/ws\?/,
    );

    const speechProvider = createAssemblyAI({
      apiKey: 'test-api-key',
      region: 'eu',
      speechBaseURL: 'https://tts-proxy.example.com/assemblyai/',
      fetch: speechFetch,
    });
    await speechProvider.speech('assemblyai-tts-1').doGenerate({
      text: 'Hello',
    });

    expect(String(speechFetch.mock.calls[0][0])).toBe(
      'https://tts-proxy.example.com/assemblyai/v1/speech',
    );
  });

  it('reads ASSEMBLYAI_BASE_URL when options.baseURL is omitted and lets options.baseURL override it', async () => {
    process.env.ASSEMBLYAI_BASE_URL = 'https://env-proxy.example.com/aai/';

    const envFetch = createTranscriptionFetchMock();
    const envProvider = createAssemblyAI({
      apiKey: 'test-api-key',
      fetch: envFetch,
    });
    await envProvider.transcription('assemblyai-stt-3-7').doGenerate({
      audio: new Uint8Array([1, 2, 3]),
      mediaType: 'audio/mp3',
    });
    expect(String(envFetch.mock.calls[0][0])).toBe(
      'https://env-proxy.example.com/aai/v2/upload',
    );

    const explicitFetch = createTranscriptionFetchMock();
    const explicitProvider = createAssemblyAI({
      apiKey: 'test-api-key',
      baseURL: 'https://explicit.example.com/',
      fetch: explicitFetch,
    });
    await explicitProvider.transcription('assemblyai-stt-3-7').doGenerate({
      audio: new Uint8Array([1, 2, 3]),
      mediaType: 'audio/mp3',
    });
    expect(String(explicitFetch.mock.calls[0][0])).toBe(
      'https://explicit.example.com/v2/upload',
    );
  });

  it('rejects unsupported regions and blank base URLs', () => {
    expect(() =>
      createAssemblyAI({ region: 'ap' as AssemblyAIRegion }),
    ).toThrow(InvalidArgumentError);

    expect(() => createAssemblyAI({ baseURL: '   ' })).toThrow(
      InvalidArgumentError,
    );

    expect(() => createAssemblyAI({ streamingBaseURL: '' })).toThrow(
      InvalidArgumentError,
    );

    expect(() => createAssemblyAI({ speechBaseURL: ' ' })).toThrow(
      InvalidArgumentError,
    );
  });
});
