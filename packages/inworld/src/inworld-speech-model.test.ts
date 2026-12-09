import { APICallError, InvalidArgumentError } from '@ai-sdk/provider';
import {
  convertBase64ToUint8Array,
  WORKFLOW_DESERIALIZE,
  WORKFLOW_SERIALIZE,
} from '@ai-sdk/provider-utils';
import { createTestServer } from '@ai-sdk/test-server/with-vitest';
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { createInworld } from './inworld-provider';
import { InworldSpeechModel } from './inworld-speech-model';

vi.mock('./version', () => ({
  VERSION: '0.0.0-test',
}));

const url = 'https://api.inworld.ai/tts/v1/voice';
const base64ApiKey = 'dGVzdC1rZXk6dGVzdC1zZWNyZXQ=';
const provider = createInworld({ apiKey: base64ApiKey });
const model = provider.speech('inworld-tts-2');

const defaultFixture = JSON.parse(
  readFileSync('src/__fixtures__/tts-default.json', 'utf8'),
);
const wordTimestampsFixture = JSON.parse(
  readFileSync('src/__fixtures__/tts-word-timestamps.json', 'utf8'),
);
const characterTimestampsFixture = JSON.parse(
  readFileSync('src/__fixtures__/tts-character-timestamps.json', 'utf8'),
);
const lipsyncReasoningFixture = JSON.parse(
  readFileSync('src/__fixtures__/tts-lipsync-reasoning.json', 'utf8'),
);
const noSpeakableTextFixture = JSON.parse(
  readFileSync('src/__fixtures__/tts-no-speakable-text.json', 'utf8'),
);
const unknownVoiceErrorFixture = readFileSync(
  'src/__fixtures__/tts-error-unknown-voice.json',
  'utf8',
);

const server = createTestServer({
  [url]: {},
  'https://custom.inworld.example/tts/v1/voice': {},
});

function prepareJsonResponse({
  body = defaultFixture,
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

describe('InworldSpeechModel', () => {
  describe('doGenerate', () => {
    it('should send required parameters to /tts/v1/voice', async () => {
      prepareJsonResponse();

      await model.doGenerate({
        text: 'Hello, world!',
        voice: 'Ashley',
      });

      expect(server.calls[0].requestMethod).toBe('POST');
      expect(server.calls[0].requestUrl).toBe(url);
      expect(await server.calls[0].requestBodyJson).toStrictEqual({
        text: 'Hello, world!',
        voiceId: 'Ashley',
        modelId: 'inworld-tts-2',
        audioConfig: {
          audioEncoding: 'MP3',
        },
      });
    });

    it('should pass the Basic authorization credential unmodified and include user agent', async () => {
      prepareJsonResponse();

      const customProvider = createInworld({
        apiKey: base64ApiKey,
        headers: { 'X-Custom-Provider': 'provider-value' },
      });

      await customProvider.speech('inworld-tts-2').doGenerate({
        text: 'Hello, world!',
        voice: 'Ashley',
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

    it('should support a custom baseURL with trailing slash', async () => {
      const targetUrl = 'https://custom.inworld.example/tts/v1/voice';
      prepareJsonResponse({ targetUrl });

      const customProvider = createInworld({
        apiKey: base64ApiKey,
        baseURL: 'https://custom.inworld.example/',
      });

      await customProvider.speech('inworld-tts-2').doGenerate({
        text: 'Hello, world!',
        voice: 'Ashley',
      });

      expect(server.calls[0].requestUrl).toBe(targetUrl);
    });

    it('should throw InvalidArgumentError before sending a request when voice is missing or blank', async () => {
      prepareJsonResponse();

      const missingVoiceCall = model.doGenerate({ text: 'Hello, world!' });
      await expect(missingVoiceCall).rejects.toBeInstanceOf(
        InvalidArgumentError,
      );
      await expect(missingVoiceCall).rejects.toMatchObject({
        argument: 'voice',
      });

      const whitespaceVoiceCall = model.doGenerate({
        text: 'Hello, world!',
        voice: '   ',
      });
      await expect(whitespaceVoiceCall).rejects.toBeInstanceOf(
        InvalidArgumentError,
      );
      await expect(whitespaceVoiceCall).rejects.toMatchObject({
        argument: 'voice',
      });

      expect(server.calls).toHaveLength(0);
    });

    it('should map supported output formats to audioEncoding', async () => {
      const cases = [
        ['mp3', 'MP3'],
        ['wav', 'WAV'],
        ['pcm', 'PCM'],
        ['opus', 'OGG_OPUS'],
        ['ogg', 'OGG_OPUS'],
        ['flac', 'FLAC'],
        ['mulaw', 'MULAW'],
        ['alaw', 'ALAW'],
        ['WAV', 'WAV'],
      ] as const;

      for (const [outputFormat, expectedEncoding] of cases) {
        prepareJsonResponse();

        const result = await model.doGenerate({
          text: 'Hello, world!',
          voice: 'Ashley',
          outputFormat,
        });

        expect(await server.calls.at(-1)?.requestBodyJson).toMatchObject({
          audioConfig: { audioEncoding: expectedEncoding },
        });
        expect(result.warnings).toStrictEqual([]);
      }
    });

    it('should warn and fall back to MP3 for an unknown output format', async () => {
      prepareJsonResponse();

      const result = await model.doGenerate({
        text: 'Hello, world!',
        voice: 'Ashley',
        outputFormat: 'aac',
      });

      expect(await server.calls[0].requestBodyJson).toMatchObject({
        audioConfig: { audioEncoding: 'MP3' },
      });
      expect(result.warnings).toStrictEqual([
        {
          type: 'unsupported',
          feature: 'outputFormat',
          details:
            'Inworld does not support the output format "aac". Falling back to mp3. Supported formats are mp3, wav, pcm, opus, ogg, flac, mulaw, alaw.',
        },
      ]);
    });

    it('should map speed to audioConfig.speakingRate and pass language', async () => {
      prepareJsonResponse();

      const result = await model.doGenerate({
        text: 'Bonjour!',
        voice: 'Ashley',
        language: 'fr-FR',
        speed: 1.25,
      });

      expect(await server.calls[0].requestBodyJson).toStrictEqual({
        text: 'Bonjour!',
        voiceId: 'Ashley',
        modelId: 'inworld-tts-2',
        language: 'fr-FR',
        audioConfig: {
          audioEncoding: 'MP3',
          speakingRate: 1.25,
        },
      });
      expect(result.warnings).toStrictEqual([]);
    });

    it('should omit language when set to auto without warning', async () => {
      prepareJsonResponse();

      const result = await model.doGenerate({
        text: 'Hello, world!',
        voice: 'Ashley',
        language: 'auto',
      });

      expect(await server.calls[0].requestBodyJson).not.toHaveProperty(
        'language',
      );
      expect(result.warnings).toStrictEqual([]);
    });

    it('should warn for instructions without altering text', async () => {
      prepareJsonResponse();

      const result = await model.doGenerate({
        text: 'Hello, world!',
        voice: 'Ashley',
        instructions: 'Speak excitedly',
      });

      expect(await server.calls[0].requestBodyJson).toMatchObject({
        text: 'Hello, world!',
      });
      expect(result.warnings).toStrictEqual([
        {
          type: 'unsupported',
          feature: 'instructions',
          details:
            'Inworld does not support the instructions parameter. For inworld-tts-2, write steering instructions inline in the text as [tags]. The instructions option was ignored.',
        },
      ]);
    });

    it('should map all inworld-tts-2 provider options', async () => {
      prepareJsonResponse();

      const result = await model.doGenerate({
        text: 'Hello, world!',
        voice: 'Ashley',
        language: 'en-US',
        outputFormat: 'opus',
        speed: 1.1,
        providerOptions: {
          inworld: {
            sampleRate: 24000,
            bitRate: 128000,
            deliveryMode: 'CREATIVE',
            timestampType: 'WORD',
            applyTextNormalization: 'ON',
            enhanceGeneration: true,
            synthesisContext: {
              previousRequests: [{ text: 'Earlier sentence.' }],
              reasoning: 'REASONING_ON',
              reasoningContext: 'Exciting narration scene.',
            },
            enableCustomPronunciation: true,
            lipsyncConfig: { visemeSet: 'OPENXR' },
          },
        },
      });

      expect(await server.calls[0].requestBodyJson).toStrictEqual({
        text: 'Hello, world!',
        voiceId: 'Ashley',
        modelId: 'inworld-tts-2',
        language: 'en-US',
        audioConfig: {
          audioEncoding: 'OGG_OPUS',
          speakingRate: 1.1,
          sampleRateHertz: 24000,
          bitRate: 128000,
        },
        deliveryMode: 'CREATIVE',
        timestampType: 'WORD',
        applyTextNormalization: 'ON',
        enhanceGeneration: true,
        synthesisContext: {
          previousRequests: [{ text: 'Earlier sentence.' }],
          reasoning: 'REASONING_ON',
          reasoningContext: 'Exciting narration scene.',
        },
        enableCustomPronunciation: true,
        lipsyncConfig: { visemeSet: 'OPENXR' },
      });
      expect(result.warnings).toStrictEqual([]);
    });

    it('should map pronunciationDictionarySettings and empty lipsyncConfig', async () => {
      prepareJsonResponse();

      await model.doGenerate({
        text: 'Hello, Inworld!',
        voice: 'Ashley',
        language: 'en-US',
        providerOptions: {
          inworld: {
            pronunciationDictionarySettings: {
              dictionaries: [
                {
                  dictionary:
                    'workspaces/ws-123/pronunciationDictionaries/dict-456',
                },
              ],
            },
            lipsyncConfig: {},
          },
        },
      });

      expect(await server.calls[0].requestBodyJson).toMatchObject({
        pronunciationDictionarySettings: {
          dictionaries: [
            {
              dictionary:
                'workspaces/ws-123/pronunciationDictionaries/dict-456',
            },
          ],
        },
        lipsyncConfig: {},
      });
    });

    it('should warn and omit temperature on inworld-tts-2', async () => {
      prepareJsonResponse();

      const result = await model.doGenerate({
        text: 'Hello, world!',
        voice: 'Ashley',
        providerOptions: {
          inworld: { temperature: 1.2 },
        },
      });

      expect(await server.calls[0].requestBodyJson).not.toHaveProperty(
        'temperature',
      );
      expect(result.warnings).toStrictEqual([
        {
          type: 'unsupported',
          feature: 'providerOptions.inworld.temperature',
          details:
            'Inworld ignores temperature on inworld-tts-2. Use deliveryMode instead.',
        },
      ]);
    });

    it('should send temperature and warn/omit deliveryMode on inworld-tts-2-flash', async () => {
      prepareJsonResponse();

      const flashModel = provider.speech('inworld-tts-2-flash');
      const result = await flashModel.doGenerate({
        text: 'Hello, world!',
        voice: 'Ashley',
        providerOptions: {
          inworld: {
            temperature: 0.8,
            deliveryMode: 'STABLE',
          },
        },
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body).toMatchObject({
        modelId: 'inworld-tts-2-flash',
        temperature: 0.8,
      });
      expect(body).not.toHaveProperty('deliveryMode');
      expect(result.warnings).toStrictEqual([
        {
          type: 'unsupported',
          feature: 'providerOptions.inworld.deliveryMode',
          details:
            'Inworld ignores deliveryMode on inworld-tts-2-flash. It is only supported by inworld-tts-2.',
        },
      ]);
    });

    it('should warn and omit reasoning and custom pronunciation options on inworld-tts-2-flash while keeping previousRequests', async () => {
      prepareJsonResponse();

      const flashModel = provider.speech('inworld-tts-2-flash');
      const result = await flashModel.doGenerate({
        text: 'Hello, world!',
        voice: 'Ashley',
        language: 'en',
        providerOptions: {
          inworld: {
            synthesisContext: {
              previousRequests: [{ text: 'Earlier line.' }],
              reasoning: 'REASONING_ON',
              reasoningContext: 'A calm narrator.',
            },
            enableCustomPronunciation: true,
            pronunciationDictionarySettings: {
              dictionaries: [
                { dictionary: 'workspaces/w/pronunciationDictionaries/d' },
              ],
            },
          },
        },
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body.synthesisContext).toStrictEqual({
        previousRequests: [{ text: 'Earlier line.' }],
      });
      expect(body).not.toHaveProperty('enableCustomPronunciation');
      expect(body).not.toHaveProperty('pronunciationDictionarySettings');
      expect(result.warnings).toStrictEqual([
        {
          type: 'unsupported',
          feature: 'providerOptions.inworld.synthesisContext.reasoning',
          details:
            'synthesisContext.reasoning is only supported by inworld-tts-2 and was not sent for inworld-tts-2-flash.',
        },
        {
          type: 'unsupported',
          feature: 'providerOptions.inworld.synthesisContext.reasoningContext',
          details:
            'synthesisContext.reasoningContext is only supported by inworld-tts-2 and was not sent for inworld-tts-2-flash.',
        },
        {
          type: 'unsupported',
          feature: 'providerOptions.inworld.enableCustomPronunciation',
          details:
            'enableCustomPronunciation is only supported by inworld-tts-2 and was not sent for inworld-tts-2-flash.',
        },
        {
          type: 'unsupported',
          feature: 'providerOptions.inworld.pronunciationDictionarySettings',
          details:
            'pronunciationDictionarySettings is only supported by inworld-tts-2 and was not sent for inworld-tts-2-flash.',
        },
      ]);
    });

    it('should omit synthesisContext on inworld-tts-2-flash when only reasoning options are set', async () => {
      prepareJsonResponse();

      const flashModel = provider.speech('inworld-tts-2-flash');
      const result = await flashModel.doGenerate({
        text: 'Hello, world!',
        voice: 'Ashley',
        providerOptions: {
          inworld: {
            synthesisContext: { reasoning: 'REASONING_ON' },
          },
        },
      });

      expect(await server.calls[0].requestBodyJson).not.toHaveProperty(
        'synthesisContext',
      );
      expect(result.warnings).toHaveLength(1);
    });

    it('should pass through deliveryMode and temperature for unrecognized model IDs without warning', async () => {
      prepareJsonResponse();

      const customModel = provider.speech('inworld-tts-future');
      const result = await customModel.doGenerate({
        text: 'Hello, world!',
        voice: 'Ashley',
        providerOptions: {
          inworld: {
            deliveryMode: 'BALANCED',
            temperature: 0.9,
          },
        },
      });

      expect(await server.calls[0].requestBodyJson).toMatchObject({
        modelId: 'inworld-tts-future',
        deliveryMode: 'BALANCED',
        temperature: 0.9,
      });
      expect(result.warnings).toStrictEqual([]);
    });

    it('should decode base64 audioContent and map usage, metadata, and response fields', async () => {
      prepareJsonResponse({
        headers: { 'x-request-id': 'req-123' },
      });
      const testDate = new Date(2026, 0, 1);

      const customModel = new InworldSpeechModel('inworld-tts-2', {
        provider: 'inworld.speech',
        baseURL: 'https://api.inworld.ai',
        headers: () => ({ Authorization: `Basic ${base64ApiKey}` }),
        _internal: { currentDate: () => testDate },
      });

      const result = await customModel.doGenerate({
        text: 'Hello from the AI SDK!',
        voice: 'Ashley',
      });

      expect(result.audio).toStrictEqual(
        convertBase64ToUint8Array(defaultFixture.audioContent),
      );
      expect(result.usage).toStrictEqual({ characters: 22 });
      expect(result.providerMetadata).toStrictEqual({
        inworld: {
          processedCharactersCount: 22,
          modelId: 'inworld-tts-2',
        },
      });
      expect(result.request?.body).toBe(
        JSON.stringify({
          text: 'Hello from the AI SDK!',
          voiceId: 'Ashley',
          modelId: 'inworld-tts-2',
          audioConfig: { audioEncoding: 'MP3' },
        }),
      );
      expect(result.response).toMatchObject({
        timestamp: testDate,
        modelId: 'inworld-tts-2',
        headers: { 'x-request-id': 'req-123' },
        body: defaultFixture,
      });
    });

    it('should include word alignment timestampInfo in providerMetadata', async () => {
      prepareJsonResponse({ body: wordTimestampsFixture });

      const result = await model.doGenerate({
        text: 'Hello from the AI SDK!',
        voice: 'Ashley',
        providerOptions: { inworld: { timestampType: 'WORD' } },
      });

      expect(result.usage).toStrictEqual({ characters: 22 });
      expect(result.providerMetadata).toStrictEqual({
        inworld: {
          processedCharactersCount: 22,
          modelId: 'inworld-tts-2',
          timestampInfo: wordTimestampsFixture.timestampInfo,
        },
      });
    });

    it('should include character alignment timestampInfo in providerMetadata', async () => {
      prepareJsonResponse({ body: characterTimestampsFixture });

      const result = await model.doGenerate({
        text: 'Hello!',
        voice: 'Ashley',
        providerOptions: { inworld: { timestampType: 'CHARACTER' } },
      });

      expect(result.usage).toStrictEqual({ characters: 6 });
      expect(result.providerMetadata).toStrictEqual({
        inworld: {
          processedCharactersCount: 6,
          modelId: 'inworld-tts-2',
          timestampInfo: characterTimestampsFixture.timestampInfo,
        },
      });
    });

    it('should include lipsyncAlignment and reasoningInstruction in providerMetadata while ignoring undocumented keys', async () => {
      prepareJsonResponse({ body: lipsyncReasoningFixture });

      const result = await model.doGenerate({
        text: 'We finally made it home after a long day.',
        voice: 'Ashley',
        providerOptions: {
          inworld: {
            synthesisContext: { reasoning: 'REASONING_ON' },
            lipsyncConfig: { visemeSet: 'OPENXR' },
          },
        },
      });

      expect(result.usage).toStrictEqual({ characters: 41 });
      expect(result.providerMetadata).toStrictEqual({
        inworld: {
          processedCharactersCount: 41,
          modelId: 'inworld-tts-2',
          timestampInfo: lipsyncReasoningFixture.timestampInfo,
          reasoningInstruction:
            'Exhausted but euphoric, like a traveler collapsing onto their own bed.',
        },
      });
      expect(result.providerMetadata?.inworld).not.toHaveProperty(
        'autoSteerInstruction',
      );
    });

    it('should return an empty Uint8Array with no usage or providerMetadata when text has nothing to speak', async () => {
      prepareJsonResponse({ body: noSpeakableTextFixture });

      const result = await model.doGenerate({
        text: '...',
        voice: 'Ashley',
      });

      expect(result.audio).toStrictEqual(new Uint8Array(0));
      expect(result.usage).toBeUndefined();
      expect(result.providerMetadata).toBeUndefined();
      expect(result.response.modelId).toBe('inworld-tts-2');
    });

    it('should surface gRPC-style API errors', async () => {
      server.urls[url].response = {
        type: 'error',
        status: 404,
        body: unknownVoiceErrorFixture,
      };

      const call = model.doGenerate({
        text: 'Hello, world!',
        voice: 'NoSuchVoiceXyz',
      });

      await expect(call).rejects.toBeInstanceOf(APICallError);
      await expect(call).rejects.toMatchObject({
        statusCode: 404,
        message: 'Unknown voice: NoSuchVoiceXyz not found!',
      });
    });

    it('should restore endpoint and authorization across workflow serialization', async () => {
      const targetUrl = 'https://custom.inworld.example/tts/v1/voice';
      prepareJsonResponse({ targetUrl });

      const original = createInworld({
        apiKey: base64ApiKey,
        baseURL: 'https://custom.inworld.example',
      }).speech('inworld-tts-2') as InworldSpeechModel;

      const serialized = JSON.parse(
        JSON.stringify(InworldSpeechModel[WORKFLOW_SERIALIZE](original)),
      );
      expect(serialized.config.fetch).toBeUndefined();

      const restored = InworldSpeechModel[WORKFLOW_DESERIALIZE](serialized);
      await restored.doGenerate({ text: 'Hello, world!', voice: 'Ashley' });

      expect(server.calls[0].requestUrl).toBe(targetUrl);
      expect(server.calls[0].requestHeaders.authorization).toBe(
        `Basic ${base64ApiKey}`,
      );
    });
  });
});
