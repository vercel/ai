import {
  UnsupportedFunctionalityError,
  type LanguageModelV4Prompt,
} from '@ai-sdk/provider';
import { convertReadableStreamToArray } from '@ai-sdk/provider-utils/test';
import { createTestServer } from '@ai-sdk/test-server/with-vitest';
import { describe, expect, it } from 'vitest';
import { createOpenAI } from '../openai-provider';
import { convertToOpenAIResponsesInput } from './convert-to-openai-responses-input';

const server = createTestServer({
  'https://api.openai.com/v1/responses': {},
});

const provider = createOpenAI({ apiKey: 'test-api-key' });

const defaultToolNameMapping = {
  toProviderToolName: (name: string) => name,
  toCustomToolName: (name: string) => name,
};

function createResponsesPayload(text: string, id = 'resp_audio_1') {
  return {
    id,
    object: 'response',
    created_at: 1741000000,
    status: 'completed',
    model: 'gpt-6.3-astra',
    output: [
      {
        type: 'message',
        role: 'assistant',
        id: `msg_${id}`,
        content: [
          {
            type: 'output_text',
            text,
            annotations: [],
          },
        ],
      },
    ],
    usage: {
      input_tokens: 600,
      input_tokens_details: { cached_tokens: 0 },
      output_tokens: 25,
      output_tokens_details: { reasoning_tokens: 5 },
      total_tokens: 625,
    },
  };
}

describe('OpenAI Responses audio understanding', () => {
  describe('convertToOpenAIResponsesInput', () => {
    it('converts uploaded audio provider references to input_audio with file_id', async () => {
      const result = await convertToOpenAIResponsesInput({
        prompt: [
          {
            role: 'user',
            content: [
              {
                type: 'file',
                mediaType: 'audio/mpeg',
                data: {
                  type: 'reference',
                  reference: { openai: 'file-audio123' },
                },
              },
              {
                type: 'text',
                text: 'What interrupted the speaker?',
              },
            ],
          },
        ],
        toolNameMapping: defaultToolNameMapping,
        systemMessageMode: 'developer',
        providerOptionsName: 'openai',
        store: true,
        supportsAudioUnderstanding: true,
      });

      expect(result.input).toEqual([
        {
          role: 'user',
          content: [
            {
              type: 'input_audio',
              file_id: 'file-audio123',
            },
            {
              type: 'input_text',
              text: 'What interrupted the speaker?',
            },
          ],
        },
      ]);
      expect(result.warnings).toEqual([]);
    });

    it('converts legacy file-id strings to input_audio with file_id', async () => {
      const result = await convertToOpenAIResponsesInput({
        prompt: [
          {
            role: 'user',
            content: [
              {
                type: 'file',
                mediaType: 'audio/wav',
                data: { type: 'data', data: 'file-legacyaudio' },
              },
            ],
          },
        ],
        toolNameMapping: defaultToolNameMapping,
        systemMessageMode: 'developer',
        providerOptionsName: 'openai',
        fileIdPrefixes: ['file-'],
        store: true,
        supportsAudioUnderstanding: true,
      });

      expect(result.input).toEqual([
        {
          role: 'user',
          content: [
            {
              type: 'input_audio',
              file_id: 'file-legacyaudio',
            },
          ],
        },
      ]);
    });

    it.each([
      ['audio/wav', 'audio/wav'],
      ['audio/x-wav', 'audio/wav'],
      ['audio/mpeg', 'audio/mpeg'],
      ['audio/mp3', 'audio/mpeg'],
      ['audio/mp4', 'audio/mp4'],
      ['audio/m4a', 'audio/mp4'],
      ['audio/webm', 'audio/webm'],
      ['audio/ogg', 'audio/ogg'],
    ])(
      'converts inline %s audio bytes to input_audio with data URL (%s)',
      async (inputMediaType, expectedMediaType) => {
        const audioBytes = new Uint8Array([1, 2, 3, 4]);
        const result = await convertToOpenAIResponsesInput({
          prompt: [
            {
              role: 'user',
              content: [
                {
                  type: 'file',
                  mediaType: inputMediaType,
                  data: { type: 'data', data: audioBytes },
                },
              ],
            },
          ],
          toolNameMapping: defaultToolNameMapping,
          systemMessageMode: 'developer',
          providerOptionsName: 'openai',
          store: true,
          supportsAudioUnderstanding: true,
        });

        expect(result.input).toEqual([
          {
            role: 'user',
            content: [
              {
                type: 'input_audio',
                audio_url: `data:${expectedMediaType};base64,AQIDBA==`,
              },
            ],
          },
        ]);
      },
    );

    it('auto-detects container media type when mediaType is bare audio', async () => {
      // RIFF....WAVE header
      const wavBytes = new Uint8Array([
        0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x41, 0x56, 0x45,
      ]);
      const result = await convertToOpenAIResponsesInput({
        prompt: [
          {
            role: 'user',
            content: [
              {
                type: 'file',
                mediaType: 'audio',
                data: { type: 'data', data: wavBytes },
              },
            ],
          },
        ],
        toolNameMapping: defaultToolNameMapping,
        systemMessageMode: 'developer',
        providerOptionsName: 'openai',
        store: true,
        supportsAudioUnderstanding: true,
      });

      expect(result.input).toEqual([
        {
          role: 'user',
          content: [
            {
              type: 'input_audio',
              audio_url: 'data:audio/wav;base64,UklGRiQAAABXQVZF',
            },
          ],
        },
      ]);
    });

    it('converts raw PCM inline and uploaded inputs with format.sample_rate', async () => {
      const result = await convertToOpenAIResponsesInput({
        prompt: [
          {
            role: 'user',
            content: [
              {
                type: 'file',
                mediaType: 'audio/pcm',
                data: { type: 'data', data: new Uint8Array([0, 1, 2, 3]) },
                providerOptions: {
                  openai: {
                    audioFormat: { type: 'audio/pcm', sampleRate: 16000 },
                  },
                },
              },
              {
                type: 'file',
                mediaType: 'audio/pcm',
                data: {
                  type: 'reference',
                  reference: { openai: 'file-pcm123' },
                },
                providerOptions: {
                  openai: {
                    audioFormat: { type: 'audio/pcm', sampleRate: 24000 },
                  },
                },
              },
            ],
          },
        ],
        toolNameMapping: defaultToolNameMapping,
        systemMessageMode: 'developer',
        providerOptionsName: 'openai',
        store: true,
        supportsAudioUnderstanding: true,
      });

      expect(result.input).toEqual([
        {
          role: 'user',
          content: [
            {
              type: 'input_audio',
              audio_url: 'data:audio/pcm;base64,AAECAw==',
              format: { type: 'audio/pcm', sample_rate: 16000 },
            },
            {
              type: 'input_audio',
              file_id: 'file-pcm123',
              format: { type: 'audio/pcm', sample_rate: 24000 },
            },
          ],
        },
      ]);
    });

    it('forwards promptCacheBreakpoint on both inline and uploaded audio inputs', async () => {
      const result = await convertToOpenAIResponsesInput({
        prompt: [
          {
            role: 'user',
            content: [
              {
                type: 'file',
                mediaType: 'audio/mpeg',
                data: {
                  type: 'reference',
                  reference: { openai: 'file-cache1' },
                },
                providerOptions: {
                  openai: {
                    promptCacheBreakpoint: { mode: 'explicit', ttl: '30m' },
                  },
                },
              },
              {
                type: 'file',
                mediaType: 'audio/wav',
                data: { type: 'data', data: new Uint8Array([1, 2]) },
                providerOptions: {
                  openai: {
                    promptCacheBreakpoint: { mode: 'explicit' },
                  },
                },
              },
            ],
          },
        ],
        toolNameMapping: defaultToolNameMapping,
        systemMessageMode: 'developer',
        providerOptionsName: 'openai',
        store: true,
        supportsAudioUnderstanding: true,
      });

      expect(result.input).toEqual([
        {
          role: 'user',
          content: [
            {
              type: 'input_audio',
              file_id: 'file-cache1',
              prompt_cache_breakpoint: { mode: 'explicit', ttl: '30m' },
            },
            {
              type: 'input_audio',
              audio_url: 'data:audio/wav;base64,AQI=',
              prompt_cache_breakpoint: { mode: 'explicit' },
            },
          ],
        },
      ]);
    });

    it('preserves part order in mixed user messages containing text, image, audio, and video', async () => {
      const result = await convertToOpenAIResponsesInput({
        prompt: [
          {
            role: 'user',
            content: [
              { type: 'text', text: 'First compare the audio:' },
              {
                type: 'file',
                mediaType: 'audio/mpeg',
                data: {
                  type: 'reference',
                  reference: { openai: 'file-audio1' },
                },
              },
              {
                type: 'file',
                mediaType: 'image/png',
                data: {
                  type: 'url',
                  url: new URL('https://example.com/slide.png'),
                },
              },
              {
                type: 'file',
                mediaType: 'video/mp4',
                data: {
                  type: 'reference',
                  reference: { openai: 'file-video1' },
                },
              },
              { type: 'text', text: 'With the second recording:' },
              {
                type: 'file',
                mediaType: 'audio/ogg',
                data: { type: 'data', data: new Uint8Array([9, 8, 7]) },
              },
            ],
          },
        ],
        toolNameMapping: defaultToolNameMapping,
        systemMessageMode: 'developer',
        providerOptionsName: 'openai',
        store: true,
        supportsVideoUnderstanding: true,
        supportsAudioUnderstanding: true,
      });

      expect(result.input).toEqual([
        {
          role: 'user',
          content: [
            { type: 'input_text', text: 'First compare the audio:' },
            { type: 'input_audio', file_id: 'file-audio1' },
            {
              type: 'input_image',
              image_url: 'https://example.com/slide.png',
              detail: undefined,
            },
            {
              type: 'input_video_reference',
              execution: 'server',
              file_id: 'file-video1',
            },
            { type: 'input_text', text: 'With the second recording:' },
            {
              type: 'input_audio',
              audio_url: 'data:audio/ogg;base64,CQgH',
            },
          ],
        },
      ]);
    });

    it('rejects remote audio URLs, unsupported audio media types, missing PCM sampleRate, and conflicting formats', async () => {
      await expect(
        convertToOpenAIResponsesInput({
          prompt: [
            {
              role: 'user',
              content: [
                {
                  type: 'file',
                  mediaType: 'audio/mpeg',
                  data: {
                    type: 'url',
                    url: new URL('https://example.com/clip.mp3'),
                  },
                },
              ],
            },
          ],
          toolNameMapping: defaultToolNameMapping,
          systemMessageMode: 'developer',
          providerOptionsName: 'openai',
          store: true,
          supportsAudioUnderstanding: true,
        }),
      ).rejects.toThrow(UnsupportedFunctionalityError);

      await expect(
        convertToOpenAIResponsesInput({
          prompt: [
            {
              role: 'user',
              content: [
                {
                  type: 'file',
                  mediaType: 'audio/flac',
                  data: { type: 'data', data: new Uint8Array([1, 2, 3]) },
                },
              ],
            },
          ],
          toolNameMapping: defaultToolNameMapping,
          systemMessageMode: 'developer',
          providerOptionsName: 'openai',
          store: true,
          supportsAudioUnderstanding: true,
        }),
      ).rejects.toThrow(UnsupportedFunctionalityError);

      await expect(
        convertToOpenAIResponsesInput({
          prompt: [
            {
              role: 'user',
              content: [
                {
                  type: 'file',
                  mediaType: 'audio/pcm',
                  data: { type: 'data', data: new Uint8Array([0, 1]) },
                },
              ],
            },
          ],
          toolNameMapping: defaultToolNameMapping,
          systemMessageMode: 'developer',
          providerOptionsName: 'openai',
          store: true,
          supportsAudioUnderstanding: true,
        }),
      ).rejects.toThrow(UnsupportedFunctionalityError);

      await expect(
        convertToOpenAIResponsesInput({
          prompt: [
            {
              role: 'user',
              content: [
                {
                  type: 'file',
                  mediaType: 'audio/mpeg',
                  data: { type: 'data', data: new Uint8Array([1, 2]) },
                  providerOptions: {
                    openai: { audioFormat: { type: 'audio/wav' } },
                  },
                },
              ],
            },
          ],
          toolNameMapping: defaultToolNameMapping,
          systemMessageMode: 'developer',
          providerOptionsName: 'openai',
          store: true,
          supportsAudioUnderstanding: true,
        }),
      ).rejects.toThrow(UnsupportedFunctionalityError);
    });

    it('rejects out-of-range PCM sampleRate', async () => {
      await expect(
        convertToOpenAIResponsesInput({
          prompt: [
            {
              role: 'user',
              content: [
                {
                  type: 'file',
                  mediaType: 'audio/pcm',
                  data: { type: 'data', data: new Uint8Array([0, 1]) },
                  providerOptions: {
                    openai: {
                      audioFormat: { type: 'audio/pcm', sampleRate: 4000 },
                    },
                  },
                },
              ],
            },
          ],
          toolNameMapping: defaultToolNameMapping,
          systemMessageMode: 'developer',
          providerOptionsName: 'openai',
          store: true,
          supportsAudioUnderstanding: true,
        }),
      ).rejects.toThrow();
    });

    it('carries earlier audio parts through across multi-turn conversation replay', async () => {
      const prompt: LanguageModelV4Prompt = [
        {
          role: 'user',
          content: [
            {
              type: 'file',
              mediaType: 'audio/pcm',
              data: { type: 'data', data: new Uint8Array([0, 1, 2, 3]) },
              providerOptions: {
                openai: {
                  audioFormat: { type: 'audio/pcm', sampleRate: 16000 },
                  promptCacheBreakpoint: { mode: 'explicit' },
                },
              },
            },
            { type: 'text', text: 'What interrupted the speaker?' },
          ],
        },
        {
          role: 'assistant',
          content: [
            {
              type: 'text',
              text: 'A doorbell rang around 0:04.',
              providerOptions: { openai: { itemId: 'msg_1' } },
            },
          ],
        },
        {
          role: 'user',
          content: [
            {
              type: 'text',
              text: 'What did the speaker say right after the doorbell?',
            },
          ],
        },
      ];

      const result = await convertToOpenAIResponsesInput({
        prompt,
        toolNameMapping: defaultToolNameMapping,
        systemMessageMode: 'developer',
        providerOptionsName: 'openai',
        store: false,
        supportsAudioUnderstanding: true,
      });

      expect(result.input).toEqual([
        {
          role: 'user',
          content: [
            {
              type: 'input_audio',
              audio_url: 'data:audio/pcm;base64,AAECAw==',
              format: { type: 'audio/pcm', sample_rate: 16000 },
              prompt_cache_breakpoint: { mode: 'explicit' },
            },
            { type: 'input_text', text: 'What interrupted the speaker?' },
          ],
        },
        {
          role: 'assistant',
          content: 'A doorbell rang around 0:04.',
        },
        {
          role: 'user',
          content: [
            {
              type: 'input_text',
              text: 'What did the speaker say right after the doorbell?',
            },
          ],
        },
      ]);
    });
  });

  describe('OpenAIResponsesLanguageModel', () => {
    it('sends uploaded and inline audio inputs on gpt-6.3-astra (doGenerate & doStream)', async () => {
      server.urls['https://api.openai.com/v1/responses'].response = {
        type: 'json-value',
        body: createResponsesPayload('A doorbell rang at 0:04.'),
      };

      const generateResult = await provider('gpt-6.3-astra').doGenerate({
        prompt: [
          {
            role: 'user',
            content: [
              {
                type: 'file',
                mediaType: 'audio/mpeg',
                data: {
                  type: 'reference',
                  reference: { openai: 'file-audio123' },
                },
              },
              { type: 'text', text: 'What interrupted the speaker?' },
            ],
          },
        ],
      });

      expect(await server.calls[0].requestBodyJson).toMatchObject({
        model: 'gpt-6.3-astra',
        input: [
          {
            role: 'user',
            content: [
              { type: 'input_audio', file_id: 'file-audio123' },
              { type: 'input_text', text: 'What interrupted the speaker?' },
            ],
          },
        ],
      });
      expect(generateResult.content).toContainEqual(
        expect.objectContaining({
          type: 'text',
          text: 'A doorbell rang at 0:04.',
        }),
      );

      server.urls['https://api.openai.com/v1/responses'].response = {
        type: 'stream-chunks',
        chunks: [
          `data: ${JSON.stringify({
            type: 'response.created',
            response: {
              id: 'resp_audio_stream',
              created_at: 1741000000,
              model: 'gpt-6.3-astra',
            },
          })}\n\n`,
          `data: ${JSON.stringify({
            type: 'response.output_item.added',
            output_index: 0,
            item: { type: 'message', id: 'msg_stream_1' },
          })}\n\n`,
          `data: ${JSON.stringify({
            type: 'response.output_text.delta',
            item_id: 'msg_stream_1',
            output_index: 0,
            delta: 'A doorbell rang.',
          })}\n\n`,
          `data: ${JSON.stringify({
            type: 'response.output_item.done',
            output_index: 0,
            item: { type: 'message', id: 'msg_stream_1' },
          })}\n\n`,
          `data: ${JSON.stringify({
            type: 'response.completed',
            response: {
              usage: {
                input_tokens: 600,
                output_tokens: 10,
                total_tokens: 610,
              },
            },
          })}\n\n`,
        ],
      };

      const { stream } = await provider('gpt-6.3-astra').doStream({
        prompt: [
          {
            role: 'user',
            content: [
              {
                type: 'file',
                mediaType: 'audio/mpeg',
                data: { type: 'data', data: new Uint8Array([1, 2, 3]) },
              },
              { type: 'text', text: 'Summarize the audio.' },
            ],
          },
        ],
      });

      const parts = await convertReadableStreamToArray(stream);
      expect(await server.calls[1].requestBodyJson).toMatchObject({
        model: 'gpt-6.3-astra',
        stream: true,
        input: [
          {
            role: 'user',
            content: [
              {
                type: 'input_audio',
                audio_url: 'data:audio/mpeg;base64,AQID',
              },
              { type: 'input_text', text: 'Summarize the audio.' },
            ],
          },
        ],
      });
      expect(parts).toContainEqual(
        expect.objectContaining({
          type: 'text-delta',
          delta: 'A doorbell rang.',
        }),
      );
    });

    it.each([
      'gpt-6.3-astra-2026-12-01',
      'gpt-6.2-astra',
      'gpt-6-astra',
      'gpt-5.6',
      'gpt-4o',
      'gpt-99',
      'custom-model',
    ])(
      'rejects Responses API audio understanding on %s at runtime',
      async modelId => {
        await expect(
          provider(modelId).doGenerate({
            prompt: [
              {
                role: 'user',
                content: [
                  {
                    type: 'file',
                    mediaType: 'audio/mpeg',
                    data: {
                      type: 'reference',
                      reference: { openai: 'file-audio123' },
                    },
                  },
                  { type: 'text', text: 'What is in this recording?' },
                ],
              },
            ],
          }),
        ).rejects.toThrow(UnsupportedFunctionalityError);

        await expect(
          provider(modelId).doGenerate({
            prompt: [
              {
                role: 'user',
                content: [
                  {
                    type: 'file',
                    mediaType: 'audio/wav',
                    data: { type: 'data', data: new Uint8Array([1, 2, 3]) },
                  },
                  { type: 'text', text: 'What is in this recording?' },
                ],
              },
            ],
          }),
        ).rejects.toThrow(UnsupportedFunctionalityError);
      },
    );

    it('preserves opt-in passThroughUnsupportedFiles for audio inputs on non-gpt-6.3-astra models', async () => {
      server.urls['https://api.openai.com/v1/responses'].response = {
        type: 'json-value',
        body: createResponsesPayload('Received file.'),
      };

      await provider('gpt-4o').doGenerate({
        providerOptions: {
          openai: {
            passThroughUnsupportedFiles: true,
          },
        },
        prompt: [
          {
            role: 'user',
            content: [
              {
                type: 'file',
                mediaType: 'audio/wav',
                filename: 'clip.wav',
                data: { type: 'data', data: new Uint8Array([1, 2, 3]) },
              },
              { type: 'text', text: 'Inspect this file.' },
            ],
          },
        ],
      });

      expect(await server.calls[0].requestBodyJson).toMatchObject({
        model: 'gpt-4o',
        input: [
          {
            role: 'user',
            content: [
              {
                type: 'input_file',
                filename: 'clip.wav',
                file_data: 'data:audio/wav;base64,AQID',
              },
              { type: 'input_text', text: 'Inspect this file.' },
            ],
          },
        ],
      });
    });
  });
});
