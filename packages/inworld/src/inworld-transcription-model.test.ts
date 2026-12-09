import { APICallError } from '@ai-sdk/provider';
import {
  convertUint8ArrayToBase64,
  WORKFLOW_DESERIALIZE,
  WORKFLOW_SERIALIZE,
} from '@ai-sdk/provider-utils';
import { createTestServer } from '@ai-sdk/test-server/with-vitest';
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { createInworld } from './inworld-provider';
import { InworldTranscriptionModel } from './inworld-transcription-model';

vi.mock('./version', () => ({
  VERSION: '0.0.0-test',
}));

const url = 'https://api.inworld.ai/stt/v1/transcribe';
const base64ApiKey = 'dGVzdC1rZXk6dGVzdC1zZWNyZXQ=';
const audioData = new Uint8Array([0, 1, 2, 3, 4]);
const audioBase64 = convertUint8ArrayToBase64(audioData);
const provider = createInworld({ apiKey: base64ApiKey });
const model = provider.transcription();

const wordTimestampsFixture = JSON.parse(
  readFileSync('src/__fixtures__/stt-word-timestamps.json', 'utf8'),
);
const noWordTimestampsFixture = JSON.parse(
  readFileSync('src/__fixtures__/stt-no-word-timestamps.json', 'utf8'),
);
const voiceProfileFixture = JSON.parse(
  readFileSync('src/__fixtures__/stt-voice-profile.json', 'utf8'),
);
const silenceFixture = JSON.parse(
  readFileSync('src/__fixtures__/stt-silence.json', 'utf8'),
);
const unsupportedFormatErrorFixture = readFileSync(
  'src/__fixtures__/stt-error-unsupported-format.json',
  'utf8',
);

const server = createTestServer({
  [url]: {},
  'https://custom.inworld.example/stt/v1/transcribe': {},
});

function prepareJsonResponse({
  body = wordTimestampsFixture,
  headers,
  targetUrl = url,
}: {
  body?: Record<string, unknown>;
  headers?: Record<string, string>;
  targetUrl?: keyof typeof server.urls;
} = {}) {
  server.urls[targetUrl].response = {
    type: 'json-value',
    headers,
    body,
  };
}

describe('InworldTranscriptionModel', () => {
  describe('doGenerate', () => {
    it('should send JSON request with base64 audio, AUTO_DETECT, and includeWordTimestamps true by default', async () => {
      prepareJsonResponse();

      await model.doGenerate({
        audio: audioData,
        mediaType: 'audio/mpeg',
      });

      expect(server.calls[0].requestMethod).toBe('POST');
      expect(server.calls[0].requestUrl).toBe(url);
      expect(await server.calls[0].requestBodyJson).toStrictEqual({
        transcribeConfig: {
          modelId: 'inworld/inworld-stt-1',
          audioEncoding: 'AUTO_DETECT',
          includeWordTimestamps: true,
        },
        audioData: {
          content: audioBase64,
        },
      });
    });

    it('should produce the identical request for Uint8Array and base64 string audio', async () => {
      prepareJsonResponse();

      await model.doGenerate({
        audio: audioData,
        mediaType: 'audio/wav',
      });
      await model.doGenerate({
        audio: audioBase64,
        mediaType: 'audio/wav',
      });

      expect(await server.calls[0].requestBodyJson).toStrictEqual(
        await server.calls[1].requestBodyJson,
      );
    });

    it('should pass the Basic authorization credential unmodified and include user agent', async () => {
      prepareJsonResponse();

      const customProvider = createInworld({
        apiKey: base64ApiKey,
        headers: { 'X-Custom-Provider': 'provider-value' },
      });

      await customProvider.transcription().doGenerate({
        audio: audioData,
        mediaType: 'audio/mpeg',
        headers: { 'X-Custom-Request': 'request-value' },
      });

      expect(server.calls[0].requestHeaders).toMatchObject({
        authorization: `Basic ${base64ApiKey}`,
        'x-custom-provider': 'provider-value',
        'x-custom-request': 'request-value',
      });
      expect(server.calls[0].requestUserAgent).toContain(
        'ai-sdk-inworld/0.0.0-test',
      );
    });

    it('should still send AUTO_DETECT for audio/pcm unless audioEncoding is overridden', async () => {
      prepareJsonResponse();

      await model.doGenerate({
        audio: audioData,
        mediaType: 'audio/pcm',
      });

      expect(await server.calls[0].requestBodyJson).toMatchObject({
        transcribeConfig: { audioEncoding: 'AUTO_DETECT' },
      });
    });

    it('should allow providerOptions.inworld.audioEncoding to override the default', async () => {
      prepareJsonResponse();

      await model.doGenerate({
        audio: audioData,
        mediaType: 'audio/mpeg',
        providerOptions: {
          inworld: {
            audioEncoding: 'MP3',
          },
        },
      });

      expect(await server.calls[0].requestBodyJson).toMatchObject({
        transcribeConfig: { audioEncoding: 'MP3' },
      });
    });

    it('should map all transcription provider options', async () => {
      prepareJsonResponse();

      await model.doGenerate({
        audio: audioData,
        mediaType: 'audio/wav',
        providerOptions: {
          inworld: {
            audioEncoding: 'LINEAR16',
            language: 'en-US',
            sampleRate: 16000,
            numberOfChannels: 1,
            prompts: ['Inworld', 'Kubernetes'],
            includeWordTimestamps: false,
            voiceProfile: {
              enableVoiceProfile: true,
              topN: 5,
              allowedLabels: {
                age: ['adult'],
                gender: ['female', 'male'],
                emotion: ['happy', 'neutral'],
                vocalStyle: ['conversational'],
                accent: ['en-US'],
              },
            },
          },
        },
      });

      expect(await server.calls[0].requestBodyJson).toStrictEqual({
        transcribeConfig: {
          modelId: 'inworld/inworld-stt-1',
          audioEncoding: 'LINEAR16',
          language: 'en-US',
          sampleRateHertz: 16000,
          numberOfChannels: 1,
          prompts: ['Inworld', 'Kubernetes'],
          includeWordTimestamps: false,
          voiceProfileConfig: {
            enableVoiceProfile: true,
            topN: 5,
            allowedLabels: {
              age: ['adult'],
              gender: ['female', 'male'],
              emotion: ['happy', 'neutral'],
              vocalStyle: ['conversational'],
              accent: ['en-US'],
            },
          },
        },
        audioData: {
          content: audioBase64,
        },
      });
    });

    it('should map transcript, word timestamp segments, duration, usage, and response metadata', async () => {
      prepareJsonResponse({
        body: wordTimestampsFixture,
        headers: { 'x-request-id': 'req-456' },
      });
      const testDate = new Date(2026, 0, 1);

      const customModel = new InworldTranscriptionModel(
        'inworld/inworld-stt-1',
        {
          provider: 'inworld.transcription',
          baseURL: 'https://api.inworld.ai',
          headers: () => ({ Authorization: `Basic ${base64ApiKey}` }),
          _internal: { currentDate: () => testDate },
        },
      );

      const result = await customModel.doGenerate({
        audio: audioData,
        mediaType: 'audio/mpeg',
      });

      expect(result.text).toBe(
        'Hello from the AISDK. This is a transcription test.',
      );
      expect(result.segments).toStrictEqual([
        { text: 'Hello', startSecond: 0, endSecond: 0.33 },
        { text: 'from', startSecond: 0.33, endSecond: 0.53 },
        { text: 'the', startSecond: 0.53, endSecond: 0.63 },
        { text: 'AISDK', startSecond: 0.63, endSecond: 1.37 },
        { text: 'This', startSecond: 1.82, endSecond: 2.06 },
        { text: 'is', startSecond: 2.06, endSecond: 2.18 },
        { text: 'a', startSecond: 2.18, endSecond: 2.22 },
        { text: 'transcription', startSecond: 2.22, endSecond: 2.95 },
        { text: 'test', startSecond: 2.95, endSecond: 3.43 },
      ]);
      expect(result.language).toBeUndefined();
      expect(result.durationInSeconds).toBe(3.447);
      expect(result.usage).toStrictEqual({ seconds: 3.447 });
      expect(result.warnings).toStrictEqual([]);
      expect(result.providerMetadata).toStrictEqual({
        inworld: {
          modelId: 'inworld/inworld-stt-1',
        },
      });
      expect(result.response).toMatchObject({
        timestamp: testDate,
        modelId: 'inworld/inworld-stt-1',
        headers: { 'x-request-id': 'req-456' },
        body: wordTimestampsFixture,
      });
    });

    it('should return empty segments when word timestamps are disabled', async () => {
      prepareJsonResponse({ body: noWordTimestampsFixture });

      const result = await model.doGenerate({
        audio: audioData,
        mediaType: 'audio/wav',
        providerOptions: { inworld: { includeWordTimestamps: false } },
      });

      expect(result.text).toBe(
        'Hello from the AISDK. This is a transcription test.',
      );
      expect(result.segments).toStrictEqual([]);
      expect(result.durationInSeconds).toBe(3.447);
      expect(result.usage).toStrictEqual({ seconds: 3.447 });
      expect(result.providerMetadata).toStrictEqual({
        inworld: {
          modelId: 'inworld/inworld-stt-1',
        },
      });
    });

    it('should expose voiceProfile in providerMetadata when enabled', async () => {
      prepareJsonResponse({ body: voiceProfileFixture });

      const result = await model.doGenerate({
        audio: audioData,
        mediaType: 'audio/wav',
        providerOptions: {
          inworld: { voiceProfile: { enableVoiceProfile: true, topN: 2 } },
        },
      });

      expect(result.text).toBe(
        'Hello from the AISDK. This is a transcription test.',
      );
      expect(result.segments).toHaveLength(9);
      expect(result.durationInSeconds).toBe(3.447);
      expect(result.usage).toStrictEqual({ seconds: 3.447 });
      expect(result.providerMetadata).toStrictEqual({
        inworld: {
          modelId: 'inworld/inworld-stt-1',
          voiceProfile: voiceProfileFixture.transcription.voiceProfile,
        },
      });
    });

    it('should handle silence audio with an empty transcript and populated duration', async () => {
      prepareJsonResponse({ body: silenceFixture });

      const result = await model.doGenerate({
        audio: audioData,
        mediaType: 'audio/wav',
      });

      expect(result.text).toBe('');
      expect(result.segments).toStrictEqual([]);
      expect(result.language).toBeUndefined();
      expect(result.durationInSeconds).toBe(1);
      expect(result.usage).toStrictEqual({ seconds: 1 });
      expect(result.providerMetadata).toStrictEqual({
        inworld: {
          modelId: 'inworld/inworld-stt-1',
        },
      });
    });

    it('should tolerate usage: null without throwing', async () => {
      prepareJsonResponse({
        body: {
          transcription: {
            transcript: 'Hello, world!',
            isFinal: true,
            wordTimestamps: [],
          },
          usage: null,
        },
      });

      const result = await model.doGenerate({
        audio: audioData,
        mediaType: 'audio/wav',
      });

      expect(result.text).toBe('Hello, world!');
      expect(result.segments).toStrictEqual([]);
      expect(result.language).toBeUndefined();
      expect(result.durationInSeconds).toBeUndefined();
      expect(result.usage).toBeUndefined();
      expect(result.providerMetadata).toBeUndefined();
      expect(result.response.modelId).toBe('inworld/inworld-stt-1');
    });

    it('should handle a missing transcription object without throwing', async () => {
      prepareJsonResponse({ body: {} });

      const result = await model.doGenerate({
        audio: audioData,
        mediaType: 'audio/wav',
      });

      expect(result.text).toBe('');
      expect(result.segments).toStrictEqual([]);
      expect(result.language).toBeUndefined();
      expect(result.durationInSeconds).toBeUndefined();
      expect(result.usage).toBeUndefined();
      expect(result.providerMetadata).toBeUndefined();
    });

    it('should surface gRPC-style API errors', async () => {
      server.urls[url].response = {
        type: 'error',
        status: 400,
        body: unsupportedFormatErrorFixture,
      };

      const call = model.doGenerate({
        audio: audioData,
        mediaType: 'audio/pcm',
      });

      await expect(call).rejects.toBeInstanceOf(APICallError);
      await expect(call).rejects.toMatchObject({
        statusCode: 400,
        message:
          'unsupported audio format - only WAV, MP3, OGG, FLAC, M4A, and WebM are supported',
      });
    });

    it('should restore endpoint and authorization across workflow serialization', async () => {
      const targetUrl = 'https://custom.inworld.example/stt/v1/transcribe';
      prepareJsonResponse({ targetUrl });

      const original = createInworld({
        apiKey: base64ApiKey,
        baseURL: 'https://custom.inworld.example',
      }).transcription() as InworldTranscriptionModel;

      const serialized = JSON.parse(
        JSON.stringify(InworldTranscriptionModel[WORKFLOW_SERIALIZE](original)),
      );
      expect(serialized.config.fetch).toBeUndefined();

      const restored =
        InworldTranscriptionModel[WORKFLOW_DESERIALIZE](serialized);
      await restored.doGenerate({
        audio: audioData,
        mediaType: 'audio/wav',
      });

      expect(server.calls[0].requestUrl).toBe(targetUrl);
      expect(server.calls[0].requestHeaders.authorization).toBe(
        `Basic ${base64ApiKey}`,
      );
    });
  });
});
