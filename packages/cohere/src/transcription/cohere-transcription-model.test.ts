import fs from 'node:fs';
import { APICallError, InvalidArgumentError } from '@ai-sdk/provider';
import {
  WORKFLOW_DESERIALIZE,
  WORKFLOW_SERIALIZE,
} from '@ai-sdk/provider-utils';
import { createTestServer } from '@ai-sdk/test-server/with-vitest';
import { describe, expect, it, vi } from 'vitest';
import { cohereModelCapabilities } from '../cohere-model-capabilities';
import { createCohere } from '../cohere-provider';
import { CohereTranscriptionModel } from './cohere-transcription-model';
import type { CohereTranscriptionModelOptions } from './cohere-transcription-model-options';

vi.mock('../version', () => ({
  VERSION: '0.0.0-test',
}));

const audioData = new Uint8Array([1, 2, 3, 4]);
const provider = createCohere({ apiKey: 'test-api-key' });
const model = provider.transcription('cohere-transcribe-2.0');

const server = createTestServer({
  'https://api.cohere.com/v2/audio/transcriptions': {},
});

function prepareJsonFixtureResponse(
  filename: string,
  headers?: Record<string, string>,
) {
  server.urls['https://api.cohere.com/v2/audio/transcriptions'].response = {
    type: 'json-value',
    headers,
    body: JSON.parse(
      fs.readFileSync(
        `src/transcription/__fixtures__/${filename}.json`,
        'utf8',
      ),
    ),
  };
}

async function getRequestFields() {
  const { file, ...fields } = (await server.calls[0].requestBodyMultipart)!;
  return { file: file as File, fields };
}

describe('doGenerate', () => {
  describe('request', () => {
    it('should detect the language and request the verbose response format by default', async () => {
      prepareJsonFixtureResponse('cohere-transcription-verbose');

      await model.doGenerate({ audio: audioData, mediaType: 'audio/mpeg' });

      const { file, fields } = await getRequestFields();

      expect(fields).toMatchInlineSnapshot(`
        {
          "language": "auto",
          "model": "cohere-transcribe-2.0",
          "response_format": "verbose_json",
        }
      `);
      expect(file.name).toBe('audio.mp3');
      expect(file.type).toBe('audio/mpeg');
      expect(new Uint8Array(await file.arrayBuffer())).toEqual(audioData);
    });

    it('should send the file as the final multipart field', async () => {
      prepareJsonFixtureResponse('cohere-transcription-word-timestamps');

      await model.doGenerate({
        audio: audioData,
        mediaType: 'audio/mpeg',
        timestampGranularities: ['word'],
        providerOptions: {
          cohere: {
            language: 'en',
            temperature: 0.2,
            transcriptMode: 'clean',
          } satisfies CohereTranscriptionModelOptions,
        },
      });

      expect(
        Object.keys((await server.calls[0].requestBodyMultipart)!),
      ).toEqual([
        'model',
        'language',
        'temperature',
        'transcript_mode',
        'response_format',
        'timestamp_granularities[]',
        'file',
      ]);
    });

    it('should decode base64 audio', async () => {
      prepareJsonFixtureResponse('cohere-transcription-verbose');

      await model.doGenerate({ audio: 'AQIDBA==', mediaType: 'audio/wav' });

      const { file } = await getRequestFields();

      expect(file.name).toBe('audio.wav');
      expect(new Uint8Array(await file.arrayBuffer())).toEqual(audioData);
    });

    it('should pass provider options', async () => {
      prepareJsonFixtureResponse('cohere-transcription-language');

      await model.doGenerate({
        audio: audioData,
        mediaType: 'audio/mpeg',
        providerOptions: {
          cohere: {
            language: 'en',
            temperature: 0.2,
            transcriptMode: 'clean',
          } satisfies CohereTranscriptionModelOptions,
        },
      });

      expect((await getRequestFields()).fields).toMatchInlineSnapshot(`
        {
          "language": "en",
          "model": "cohere-transcribe-2.0",
          "response_format": "verbose_json",
          "temperature": "0.2",
          "transcript_mode": "clean",
        }
      `);
    });

    it('should pass headers and the user agent', async () => {
      prepareJsonFixtureResponse('cohere-transcription-verbose');

      const customProvider = createCohere({
        apiKey: 'test-api-key',
        headers: { 'Custom-Provider-Header': 'provider-header-value' },
      });

      await customProvider.transcription('cohere-transcribe-2.0').doGenerate({
        audio: audioData,
        mediaType: 'audio/mpeg',
        headers: { 'Custom-Request-Header': 'request-header-value' },
      });

      expect(server.calls[0].requestHeaders).toMatchObject({
        authorization: 'Bearer test-api-key',
        'content-type': expect.stringMatching(/^multipart\/form-data; /),
        'custom-provider-header': 'provider-header-value',
        'custom-request-header': 'request-header-value',
      });
      expect(server.calls[0].requestUserAgent).toContain(
        'ai-sdk-cohere/0.0.0-test',
      );
    });
  });

  describe('response', () => {
    it('should return the text and the duration', async () => {
      prepareJsonFixtureResponse('cohere-transcription-verbose');

      const result = await model.doGenerate({
        audio: audioData,
        mediaType: 'audio/mpeg',
      });

      expect(result.text).toMatchInlineSnapshot(
        `"Galileo was an American robotic space program that studied the planet Jupiter and its moons, as well as several other solar system bodies. Named after the Italian astronomer Galileo Galilei, the Galileo spacecraft consisted of an orbiter and an atmospheric entry probe. It was delivered into Earth orbit on October 18, 1989, by Space Shuttle Atlantis on the STS-34 mission, and arrived at Jupiter on December 7, 1995, after gravity assist flybys of Venus and Earth. And became the first spacecraft to orbit Jupiter."`,
      );
      expect(result.durationInSeconds).toBe(36.7125);
      expect(result.segments).toEqual([]);
      expect(result.warnings).toEqual([]);
      expect(result).not.toHaveProperty('words');
    });

    it('should not report "auto" as the language', async () => {
      prepareJsonFixtureResponse('cohere-transcription-verbose');

      const result = await model.doGenerate({
        audio: audioData,
        mediaType: 'audio/mpeg',
      });

      expect(result.language).toBeUndefined();
    });

    it('should return the requested language', async () => {
      prepareJsonFixtureResponse('cohere-transcription-language');

      const result = await model.doGenerate({
        audio: audioData,
        mediaType: 'audio/mpeg',
        providerOptions: {
          cohere: { language: 'en' } satisfies CohereTranscriptionModelOptions,
        },
      });

      expect(result.language).toBe('en');
    });

    it('should return response metadata', async () => {
      prepareJsonFixtureResponse('cohere-transcription', {
        'x-debug-trace-id': 'test-trace-id',
      });

      const testDate = new Date(0);
      const customModel = new CohereTranscriptionModel(
        'cohere-transcribe-2.0',
        {
          provider: 'test-provider',
          baseURL: 'https://api.cohere.com/v2',
          headers: () => ({}),
          _internal: { currentDate: () => testDate },
        },
      );

      const result = await customModel.doGenerate({
        audio: audioData,
        mediaType: 'audio/mpeg',
      });

      expect(result.response).toMatchInlineSnapshot(`
        {
          "body": {
            "text": "Galileo was an American robotic space program that studied the planet Jupiter and its moons, as well as several other solar system bodies. Named after the Italian astronomer Galileo Galilei, the Galileo spacecraft consisted of an orbiter and an atmospheric entry probe. It was delivered into Earth orbit on October 18, 1989, by Space Shuttle Atlantis on the STS-34 mission, and arrived at Jupiter on December 7, 1995, after gravity assist flybys of Venus and Earth. And became the first spacecraft to orbit Jupiter.",
          },
          "headers": {
            "content-length": "526",
            "content-type": "application/json",
            "x-debug-trace-id": "test-trace-id",
          },
          "modelId": "cohere-transcribe-2.0",
          "timestamp": 1970-01-01T00:00:00.000Z,
        }
      `);
    });

    it('should throw an API call error with the message from Cohere', async () => {
      server.urls['https://api.cohere.com/v2/audio/transcriptions'].response = {
        type: 'error',
        status: 400,
        body: JSON.stringify({
          id: '9aae3b0e-5f82-465e-a1ba-3730088ab907',
          message:
            "invalid request: invalid value for 'file': unsupported file extension, supported file types are: flac, mp3, mpeg, mpga, ogg, wav (got: webm)",
        }),
      };

      await expect(
        model.doGenerate({ audio: audioData, mediaType: 'audio/webm' }),
      ).rejects.toSatisfy(
        error =>
          APICallError.isInstance(error) &&
          error.statusCode === 400 &&
          error.message ===
            "invalid request: invalid value for 'file': unsupported file extension, supported file types are: flac, mp3, mpeg, mpga, ogg, wav (got: webm)",
      );
    });
  });

  describe('timestamp granularities', () => {
    it('should request and return word timestamps', async () => {
      prepareJsonFixtureResponse('cohere-transcription-word-timestamps');

      const result = await model.doGenerate({
        audio: audioData,
        mediaType: 'audio/mpeg',
        timestampGranularities: ['word'],
      });

      expect((await getRequestFields()).fields).toMatchInlineSnapshot(`
        {
          "language": "auto",
          "model": "cohere-transcribe-2.0",
          "response_format": "verbose_json",
          "timestamp_granularities[]": "word",
        }
      `);
      expect(result.words).toHaveLength(84);
      expect(result.words?.slice(0, 3)).toMatchInlineSnapshot(`
        [
          {
            "endSecond": 0.72,
            "startSecond": 0.16,
            "text": "Galileo",
          },
          {
            "endSecond": 0.88,
            "startSecond": 0.72,
            "text": "was",
          },
          {
            "endSecond": 0.96,
            "startSecond": 0.88,
            "text": "an",
          },
        ]
      `);
      expect(result.segments).toEqual([]);
      expect(result.durationInSeconds).toBe(36.7125);
      expect(result.warnings).toEqual([]);
    });

    it('should warn that segment timestamps are not supported', async () => {
      prepareJsonFixtureResponse('cohere-transcription-word-timestamps');

      const result = await model.doGenerate({
        audio: audioData,
        mediaType: 'audio/mpeg',
        timestampGranularities: ['word', 'segment'],
      });

      expect(
        (await getRequestFields()).fields['timestamp_granularities[]'],
      ).toBe('word');
      expect(result.words).toHaveLength(84);
      expect(result.warnings).toMatchInlineSnapshot(`
        [
          {
            "details": "Cohere transcription does not provide segment timestamps.",
            "feature": "timestampGranularities",
            "type": "unsupported",
          },
        ]
      `);
    });

    it('should not request timestamps for an empty list', async () => {
      prepareJsonFixtureResponse('cohere-transcription-verbose');

      const result = await model.doGenerate({
        audio: audioData,
        mediaType: 'audio/mpeg',
        timestampGranularities: [],
      });

      expect((await getRequestFields()).fields).not.toHaveProperty(
        'timestamp_granularities[]',
      );
      expect(result.warnings).toEqual([]);
    });
  });

  describe('models without language detection and the verbose response format', () => {
    const legacyModel = provider.transcription('cohere-transcribe-03-2026');

    it('should require the language', async () => {
      prepareJsonFixtureResponse('cohere-transcription');

      await expect(
        legacyModel.doGenerate({ audio: audioData, mediaType: 'audio/mpeg' }),
      ).rejects.toSatisfy(
        error =>
          InvalidArgumentError.isInstance(error) &&
          error.message ===
            'providerOptions.cohere.language is required for cohere-transcribe-03-2026, which does not detect the language of the audio.',
      );
      expect(server.calls).toHaveLength(0);
    });

    it('should send the language without a response format', async () => {
      prepareJsonFixtureResponse('cohere-transcription');

      const result = await legacyModel.doGenerate({
        audio: audioData,
        mediaType: 'audio/mpeg',
        providerOptions: {
          cohere: { language: 'en' } satisfies CohereTranscriptionModelOptions,
        },
      });

      expect((await getRequestFields()).fields).toMatchInlineSnapshot(`
        {
          "language": "en",
          "model": "cohere-transcribe-03-2026",
        }
      `);
      expect(result.text).toContain('Galileo was an American robotic space');
      expect(result.durationInSeconds).toBeUndefined();
      expect(result.language).toBeUndefined();
      expect(result.warnings).toEqual([]);
    });

    it('should warn that word timestamps are not supported', async () => {
      prepareJsonFixtureResponse('cohere-transcription');

      const result = await legacyModel.doGenerate({
        audio: audioData,
        mediaType: 'audio/mpeg',
        timestampGranularities: ['word'],
        providerOptions: {
          cohere: { language: 'en' } satisfies CohereTranscriptionModelOptions,
        },
      });

      expect((await getRequestFields()).fields).toMatchInlineSnapshot(`
        {
          "language": "en",
          "model": "cohere-transcribe-03-2026",
        }
      `);
      expect(result.warnings).toMatchInlineSnapshot(`
        [
          {
            "details": "cohere-transcribe-03-2026 does not support word timestamps.",
            "feature": "timestampGranularities",
            "type": "unsupported",
          },
        ]
      `);
    });
  });

  describe('model IDs that are not in the catalog', () => {
    const customModel = provider.transcription('custom-transcription-model');

    it('should detect the language without requesting a response format', async () => {
      prepareJsonFixtureResponse('cohere-transcription');

      const result = await customModel.doGenerate({
        audio: audioData,
        mediaType: 'audio/mpeg',
      });

      expect((await getRequestFields()).fields).toMatchInlineSnapshot(`
        {
          "language": "auto",
          "model": "custom-transcription-model",
        }
      `);
      expect(result.durationInSeconds).toBeUndefined();
      expect(result.warnings).toEqual([]);
    });

    it('should request the verbose response format for word timestamps', async () => {
      prepareJsonFixtureResponse('cohere-transcription-word-timestamps');

      const result = await customModel.doGenerate({
        audio: audioData,
        mediaType: 'audio/mpeg',
        timestampGranularities: ['word'],
      });

      expect((await getRequestFields()).fields).toMatchInlineSnapshot(`
        {
          "language": "auto",
          "model": "custom-transcription-model",
          "response_format": "verbose_json",
          "timestamp_granularities[]": "word",
        }
      `);
      expect(result.words).toHaveLength(84);
      expect(result.warnings).toEqual([]);
    });
  });
});

describe('workflow serialization', () => {
  it('should keep the model ID across a serialization round trip', async () => {
    prepareJsonFixtureResponse('cohere-transcription-verbose');

    const config = {
      provider: 'cohere.transcription',
      baseURL: 'https://api.cohere.com/v2',
      headers: () => ({ Authorization: 'Bearer test-api-key' }),
    };
    const original = new CohereTranscriptionModel(
      'cohere-transcribe-2.0-nano',
      config,
    );

    const serialized = CohereTranscriptionModel[WORKFLOW_SERIALIZE](original);
    expect(serialized.modelId).toBe('cohere-transcribe-2.0-nano');

    const restored = CohereTranscriptionModel[WORKFLOW_DESERIALIZE]({
      modelId: serialized.modelId,
      config,
    });
    await restored.doGenerate({ audio: audioData, mediaType: 'audio/mpeg' });

    expect(restored.modelId).toBe('cohere-transcribe-2.0-nano');
    expect((await getRequestFields()).fields.model).toBe(
      'cohere-transcribe-2.0-nano',
    );
  });
});

describe('cohereModelCapabilities', () => {
  it('should describe a model with every transcription feature', () => {
    expect(cohereModelCapabilities('cohere-transcribe-2.0'))
      .toMatchInlineSnapshot(`
        {
          "endpoints": {
            "transcription": {
              "capabilities": {
                "cleanTranscripts": true,
                "duration": true,
                "language": {
                  "condition": "Returned when a language code is requested. A language detected with 'auto' is not reported.",
                },
                "languageDetection": true,
                "segments": false,
                "streaming": false,
                "transcription": true,
                "wordTimestamps": true,
              },
              "operation": "transcription",
              "providerOptions": {
                "language": {
                  "description": "Input audio language in ISO-639-1 format, or 'auto' to detect it.",
                  "support": true,
                },
                "temperature": {
                  "description": "Sampling temperature, between zero and one.",
                  "support": true,
                },
                "transcriptMode": {
                  "description": "Verbatim transcript, or a clean one without disfluencies.",
                  "support": true,
                },
              },
            },
          },
          "modelId": "cohere-transcribe-2.0",
          "provider": "cohere",
        }
      `);
  });

  it('should describe a model without language detection and the verbose response format', () => {
    expect(cohereModelCapabilities('cohere-transcribe-03-2026'))
      .toMatchInlineSnapshot(`
        {
          "endpoints": {
            "transcription": {
              "capabilities": {
                "cleanTranscripts": false,
                "duration": false,
                "language": false,
                "languageDetection": false,
                "segments": false,
                "streaming": false,
                "transcription": true,
                "wordTimestamps": false,
              },
              "operation": "transcription",
              "providerOptions": {
                "language": {
                  "description": "Input audio language in ISO-639-1 format, or 'auto' to detect it.",
                  "support": {
                    "condition": "Required: the model does not detect the language automatically.",
                  },
                },
                "temperature": {
                  "description": "Sampling temperature, between zero and one.",
                  "support": true,
                },
                "transcriptMode": {
                  "description": "Verbatim transcript, or a clean one without disfluencies.",
                  "support": {
                    "condition": "Only 'verbatim' is supported.",
                  },
                },
              },
            },
          },
          "modelId": "cohere-transcribe-03-2026",
          "provider": "cohere",
        }
      `);
  });
});
