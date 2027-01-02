import {
  InvalidResponseDataError,
  UnsupportedFunctionalityError,
  type LanguageModelV3Prompt,
  type LanguageModelV3ToolResultOutput,
} from '@ai-sdk/provider';
import { convertReadableStreamToArray } from '@ai-sdk/provider-utils/test';
import { createTestServer } from '@ai-sdk/test-server/with-vitest';
import { describe, expect, it } from 'vitest';
import { createOpenAI } from '../openai-provider';
import { convertToOpenAIResponsesInput } from './convert-to-openai-responses-input';
import { prepareResponsesTools } from './openai-responses-prepare-tools';

const server = createTestServer({
  'https://api.openai.com/v1/responses': {},
});

const provider = createOpenAI({ apiKey: 'test-api-key' });

const defaultToolNameMapping = {
  toProviderToolName: (name: string) => name,
  toCustomToolName: (name: string) => name,
};

function createResponsesPayload(output: unknown[], id = 'resp_video_1') {
  return {
    id,
    object: 'response',
    created_at: 1741000000,
    status: 'completed',
    model: 'gpt-6.3-astra',
    output,
    usage: {
      input_tokens: 120,
      input_tokens_details: { cached_tokens: 0 },
      output_tokens: 45,
      output_tokens_details: { reasoning_tokens: 10 },
      total_tokens: 165,
    },
  };
}

describe('OpenAI Responses video understanding', () => {
  describe('prepareResponsesTools', () => {
    it('prepares openai.video_read with server execution by default when supported', async () => {
      const result = await prepareResponsesTools({
        tools: [
          {
            type: 'provider',
            id: 'openai.video_read',
            name: 'video_read',
            args: {},
          },
        ],
        toolChoice: undefined,
        supportsVideoUnderstanding: true,
      });

      expect(result.tools).toEqual([
        { type: 'video_read', execution: 'server' },
      ]);
      expect(result.toolWarnings).toEqual([]);
    });

    it('prepares openai.video_read with explicit client execution', async () => {
      const result = await prepareResponsesTools({
        tools: [
          {
            type: 'provider',
            id: 'openai.video_read',
            name: 'video_read',
            args: { execution: 'client' },
          },
        ],
        toolChoice: undefined,
        supportsVideoUnderstanding: true,
      });

      expect(result.tools).toEqual([
        { type: 'video_read', execution: 'client' },
      ]);
      expect(result.toolWarnings).toEqual([]);
    });

    it('rejects openai.video_read when the model does not support video understanding', async () => {
      await expect(
        prepareResponsesTools({
          tools: [
            {
              type: 'provider',
              id: 'openai.video_read',
              name: 'video_read',
              args: { execution: 'server' },
            },
          ],
          toolChoice: undefined,
          supportsVideoUnderstanding: false,
        }),
      ).rejects.toThrow(UnsupportedFunctionalityError);
    });

    it('rejects duplicate openai.video_read tools in one request', async () => {
      await expect(
        prepareResponsesTools({
          tools: [
            {
              type: 'provider',
              id: 'openai.video_read',
              name: 'video_read',
              args: { execution: 'server' },
            },
            {
              type: 'provider',
              id: 'openai.video_read',
              name: 'video_read_2',
              args: { execution: 'server' },
            },
          ],
          toolChoice: undefined,
          supportsVideoUnderstanding: true,
        }),
      ).rejects.toThrow(UnsupportedFunctionalityError);
    });
  });

  describe('convertToOpenAIResponsesInput', () => {
    it.each([
      {
        type: 'json',
        value: {
          type: 'metadata',
          output: {
            durationSeconds: 2,
            width: 100,
            height: 100,
            hasAudio: false,
          },
        },
      },
      {
        type: 'json',
        value: {
          type: 'metadata',
          execution: 'server',
          output: 'Unknown video.',
        },
      },
      { type: 'error-text', value: 'Error: private decoder detail' },
    ] satisfies LanguageModelV3ToolResultOutput[])(
      'rejects invalid client metadata before sending it',
      async output => {
        await expect(
          convertToOpenAIResponsesInput({
            prompt: [
              {
                role: 'assistant',
                content: [
                  {
                    type: 'tool-call',
                    toolCallId: 'call_meta',
                    toolName: 'video_read',
                    input: { type: 'metadata', execution: 'client' },
                  },
                ],
              },
              {
                role: 'tool',
                content: [
                  {
                    type: 'tool-result',
                    toolCallId: 'call_meta',
                    toolName: 'video_read',
                    output,
                  },
                ],
              },
            ],
            toolNameMapping: defaultToolNameMapping,
            systemMessageMode: 'developer',
            providerOptionsName: 'openai',
            store: false,
            videoReadToolName: 'video_read',
          }),
        ).rejects.toThrow();
      },
    );

    it('tracks client video call kinds when conversation is configured', async () => {
      await expect(
        convertToOpenAIResponsesInput({
          prompt: [
            {
              role: 'assistant',
              content: [
                {
                  type: 'tool-call',
                  toolCallId: 'call_meta',
                  toolName: 'video_read',
                  input: {
                    type: 'metadata',
                    execution: 'client',
                    videoId: 'checkout',
                  },
                  providerOptions: { openai: { itemId: 'vmc_1' } },
                },
              ],
            },
            {
              role: 'tool',
              content: [
                {
                  type: 'tool-result',
                  toolCallId: 'call_meta',
                  toolName: 'video_read',
                  output: {
                    type: 'error-text',
                    value: 'Error: private decoder detail',
                  },
                },
              ],
            },
          ],
          toolNameMapping: defaultToolNameMapping,
          systemMessageMode: 'developer',
          providerOptionsName: 'openai',
          store: true,
          hasConversation: true,
          videoReadToolName: 'video_read',
          videoReadExecution: 'client',
        }),
      ).rejects.toThrow();

      const readFailure = await convertToOpenAIResponsesInput({
        prompt: [
          {
            role: 'assistant',
            content: [
              {
                type: 'tool-call',
                toolCallId: 'call_read',
                toolName: 'video_read',
                input: {
                  type: 'read',
                  execution: 'client',
                  videoId: 'checkout',
                  startSeconds: 0,
                  endSeconds: 2,
                  modalities: ['frames'],
                },
                providerOptions: { openai: { itemId: 'vrc_1' } },
              },
            ],
          },
          {
            role: 'tool',
            content: [
              {
                type: 'tool-result',
                toolCallId: 'call_read',
                toolName: 'video_read',
                output: {
                  type: 'error-text',
                  value: 'Error: private decoder detail',
                },
              },
            ],
          },
        ],
        toolNameMapping: defaultToolNameMapping,
        systemMessageMode: 'developer',
        providerOptionsName: 'openai',
        store: true,
        hasConversation: true,
        videoReadToolName: 'video_read',
        videoReadExecution: 'client',
      });

      expect(readFailure.input).toEqual([
        {
          type: 'video_read_call_output',
          call_id: 'call_read',
          execution: 'client',
          status: 'completed',
          output: 'The requested video segment is unavailable.',
        },
      ]);
    });

    it('rejects unmatched non-JSON client video tool results when no tool call is in the prompt', async () => {
      await expect(
        convertToOpenAIResponsesInput({
          prompt: [
            {
              role: 'tool',
              content: [
                {
                  type: 'tool-result',
                  toolCallId: 'call_unknown',
                  toolName: 'video_read',
                  output: {
                    type: 'error-text',
                    value: 'Error: private decoder detail',
                  },
                },
              ],
            },
          ],
          toolNameMapping: defaultToolNameMapping,
          systemMessageMode: 'developer',
          providerOptionsName: 'openai',
          store: true,
          hasConversation: true,
          videoReadToolName: 'video_read',
          videoReadExecution: 'client',
        }),
      ).rejects.toThrow(UnsupportedFunctionalityError);
    });

    it('converts hosted video file IDs to server input_video_reference', async () => {
      const result = await convertToOpenAIResponsesInput({
        prompt: [
          {
            role: 'user',
            content: [
              {
                type: 'file',
                mediaType: 'video/mp4',
                data: 'file-abc123',
              },
              { type: 'text', text: 'Where did each shot land?' },
            ],
          },
        ],
        toolNameMapping: defaultToolNameMapping,
        systemMessageMode: 'developer',
        providerOptionsName: 'openai',
        fileIdPrefixes: ['file-'],
        store: true,
        supportsVideoUnderstanding: true,
        videoReadExecution: 'server',
      });

      expect(result.input).toEqual([
        {
          role: 'user',
          content: [
            {
              type: 'input_video_reference',
              execution: 'server',
              file_id: 'file-abc123',
            },
            {
              type: 'input_text',
              text: 'Where did each shot land?',
            },
          ],
        },
      ]);
      expect(result.warnings).toEqual([]);
    });

    it('converts client video references with explicit or inherited client execution', async () => {
      const explicit = await convertToOpenAIResponsesInput({
        prompt: [
          {
            role: 'user',
            content: [
              {
                type: 'file',
                mediaType: 'video',
                data: 'checkout',
                providerOptions: { openai: { execution: 'client' } },
              },
              { type: 'text', text: 'What happens at 0:02?' },
            ],
          },
        ],
        toolNameMapping: defaultToolNameMapping,
        systemMessageMode: 'developer',
        providerOptionsName: 'openai',
        store: false,
        supportsVideoUnderstanding: true,
        videoReadExecution: 'client',
      });

      expect(explicit.input).toEqual([
        {
          role: 'user',
          content: [
            {
              type: 'input_video_reference',
              execution: 'client',
              video_id: 'checkout',
            },
            { type: 'input_text', text: 'What happens at 0:02?' },
          ],
        },
      ]);

      const inherited = await convertToOpenAIResponsesInput({
        prompt: [
          {
            role: 'user',
            content: [
              {
                type: 'file',
                mediaType: 'video/mp4',
                data: 'checkout',
              },
            ],
          },
        ],
        toolNameMapping: defaultToolNameMapping,
        systemMessageMode: 'developer',
        providerOptionsName: 'openai',
        store: false,
        supportsVideoUnderstanding: true,
        videoReadExecution: 'client',
      });

      expect(inherited.input).toEqual([
        {
          role: 'user',
          content: [
            {
              type: 'input_video_reference',
              execution: 'client',
              video_id: 'checkout',
            },
          ],
        },
      ]);
    });

    it('preserves part order in mixed user messages containing text, image, and video', async () => {
      const result = await convertToOpenAIResponsesInput({
        prompt: [
          {
            role: 'user',
            content: [
              { type: 'text', text: 'Compare the clip with this frame:' },
              {
                type: 'file',
                mediaType: 'video/mp4',
                data: 'file-vid1',
              },
              {
                type: 'file',
                mediaType: 'image/png',
                data: new URL('https://example.com/frame.png'),
              },
              { type: 'text', text: 'And check this second clip:' },
              {
                type: 'file',
                mediaType: 'video/mp4',
                data: 'file-vid2',
              },
            ],
          },
        ],
        toolNameMapping: defaultToolNameMapping,
        systemMessageMode: 'developer',
        providerOptionsName: 'openai',
        fileIdPrefixes: ['file-'],
        store: true,
        supportsVideoUnderstanding: true,
      });

      expect(result.input).toEqual([
        {
          role: 'user',
          content: [
            { type: 'input_text', text: 'Compare the clip with this frame:' },
            {
              type: 'input_video_reference',
              execution: 'server',
              file_id: 'file-vid1',
            },
            {
              type: 'input_image',
              image_url: 'https://example.com/frame.png',
              detail: undefined,
            },
            { type: 'input_text', text: 'And check this second clip:' },
            {
              type: 'input_video_reference',
              execution: 'server',
              file_id: 'file-vid2',
            },
          ],
        },
      ]);
    });

    it('rejects unsupported video input forms and execution mismatches', async () => {
      await expect(
        convertToOpenAIResponsesInput({
          prompt: [
            {
              role: 'user',
              content: [
                {
                  type: 'file',
                  mediaType: 'video/mp4',
                  data: new Uint8Array([0, 1, 2, 3]),
                },
              ],
            },
          ],
          toolNameMapping: defaultToolNameMapping,
          systemMessageMode: 'developer',
          providerOptionsName: 'openai',
          fileIdPrefixes: ['file-'],
          store: true,
          supportsVideoUnderstanding: true,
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
                  mediaType: 'video/mp4',
                  data: new URL('https://example.com/clip.mp4'),
                },
              ],
            },
          ],
          toolNameMapping: defaultToolNameMapping,
          systemMessageMode: 'developer',
          providerOptionsName: 'openai',
          fileIdPrefixes: ['file-'],
          store: true,
          supportsVideoUnderstanding: true,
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
                  mediaType: 'video/mp4',
                  data: 'file-abc123',
                  providerOptions: { openai: { execution: 'server' } },
                },
              ],
            },
          ],
          toolNameMapping: defaultToolNameMapping,
          systemMessageMode: 'developer',
          providerOptionsName: 'openai',
          fileIdPrefixes: ['file-'],
          store: true,
          supportsVideoUnderstanding: true,
          videoReadExecution: 'client',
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
                  mediaType: 'video/mp4',
                  data: 'AAAA',
                },
              ],
            },
          ],
          toolNameMapping: defaultToolNameMapping,
          systemMessageMode: 'developer',
          providerOptionsName: 'openai',
          fileIdPrefixes: ['file-'],
          store: true,
          supportsVideoUnderstanding: true,
        }),
      ).rejects.toThrow(UnsupportedFunctionalityError);
    });

    it('warns and omits promptCacheBreakpoint on video references', async () => {
      const result = await convertToOpenAIResponsesInput({
        prompt: [
          {
            role: 'user',
            content: [
              {
                type: 'file',
                mediaType: 'video/mp4',
                data: 'file-abc123',
                providerOptions: {
                  openai: { promptCacheBreakpoint: { mode: 'explicit' } },
                },
              },
            ],
          },
        ],
        toolNameMapping: defaultToolNameMapping,
        systemMessageMode: 'developer',
        providerOptionsName: 'openai',
        fileIdPrefixes: ['file-'],
        store: true,
        supportsVideoUnderstanding: true,
      });

      expect(result.input).toEqual([
        {
          role: 'user',
          content: [
            {
              type: 'input_video_reference',
              execution: 'server',
              file_id: 'file-abc123',
            },
          ],
        },
      ]);
      expect(result.warnings).toEqual([
        {
          type: 'unsupported',
          feature: 'promptCacheBreakpoint on video inputs',
          details:
            'OpenAI input_video_reference items do not support prompt_cache_breakpoint.',
        },
      ]);
    });

    it('replays stateless hosted video calls and outputs preserving compression and media URLs', async () => {
      const prompt: LanguageModelV3Prompt = [
        {
          role: 'user',
          content: [
            {
              type: 'file',
              mediaType: 'video/mp4',
              data: 'file-abc123',
            },
            { type: 'text', text: 'Where did each shot land?' },
          ],
        },
        {
          role: 'assistant',
          content: [
            {
              type: 'tool-call',
              toolCallId: 'call_meta',
              toolName: 'video_read',
              providerExecuted: true,
              input: {
                type: 'metadata',
                execution: 'server',
                fileId: 'file-abc123',
              },
              providerOptions: { openai: { itemId: 'vmc_1' } },
            },
            {
              type: 'tool-result',
              toolCallId: 'call_meta',
              toolName: 'video_read',
              output: {
                type: 'json',
                value: {
                  type: 'metadata',
                  execution: 'server',
                  output: {
                    durationSeconds: 12,
                    width: 1920,
                    height: 1080,
                    sourceFps: 30,
                    hasAudio: true,
                  },
                },
              },
              providerOptions: { openai: { itemId: 'vmco_1' } },
            },
            {
              type: 'tool-call',
              toolCallId: 'call_read',
              toolName: 'video_read',
              providerExecuted: true,
              input: {
                type: 'read',
                execution: 'server',
                status: 'completed',
                fileId: 'file-abc123',
                startSeconds: 1,
                endSeconds: 3,
                modalities: ['frames', 'audio'],
                frames: {
                  fps: 2,
                  crop: { x: 10, y: 20, width: 1000, height: 600 },
                  size: { width: 768, height: 432 },
                },
                compression: 0.05,
              },
              providerOptions: { openai: { itemId: 'vrc_1' } },
            },
            {
              type: 'tool-result',
              toolCallId: 'call_read',
              toolName: 'video_read',
              output: {
                type: 'json',
                value: {
                  type: 'read',
                  execution: 'server',
                  status: 'completed',
                  output: {
                    frames: [
                      {
                        timestampSeconds: 1,
                        imageUrl: 'data:image/jpeg;base64,frame1',
                      },
                    ],
                    audio: {
                      startSeconds: 1,
                      audioUrl: 'data:audio/pcm;base64,pcm1',
                    },
                  },
                },
              },
              providerOptions: { openai: { itemId: 'vrco_1' } },
            },
            {
              type: 'text',
              text: 'The first shot landed near the baseline.',
            },
          ],
        },
        {
          role: 'user',
          content: [{ type: 'text', text: 'What happened right after that?' }],
        },
      ];

      const result = await convertToOpenAIResponsesInput({
        prompt,
        toolNameMapping: defaultToolNameMapping,
        systemMessageMode: 'developer',
        providerOptionsName: 'openai',
        fileIdPrefixes: ['file-'],
        store: false,
        supportsVideoUnderstanding: true,
        videoReadToolName: 'video_read',
        videoReadExecution: 'server',
      });

      expect(result.input).toEqual([
        {
          role: 'user',
          content: [
            {
              type: 'input_video_reference',
              execution: 'server',
              file_id: 'file-abc123',
            },
            { type: 'input_text', text: 'Where did each shot land?' },
          ],
        },
        {
          type: 'video_metadata_call',
          id: 'vmc_1',
          call_id: 'call_meta',
          execution: 'server',
          file_id: 'file-abc123',
        },
        {
          type: 'video_metadata_call_output',
          id: 'vmco_1',
          call_id: 'call_meta',
          execution: 'server',
          output: {
            duration_seconds: 12,
            width: 1920,
            height: 1080,
            source_fps: 30,
            has_audio: true,
          },
        },
        {
          type: 'video_read_call',
          id: 'vrc_1',
          call_id: 'call_read',
          execution: 'server',
          status: 'completed',
          file_id: 'file-abc123',
          start_seconds: 1,
          end_seconds: 3,
          modalities: ['frames', 'audio'],
          frames: {
            fps: 2,
            crop: { x: 10, y: 20, width: 1000, height: 600 },
            size: { width: 768, height: 432 },
          },
          compression: 0.05,
        },
        {
          type: 'video_read_call_output',
          id: 'vrco_1',
          call_id: 'call_read',
          execution: 'server',
          status: 'completed',
          output: {
            frames: [
              {
                timestamp_seconds: 1,
                image_url: 'data:image/jpeg;base64,frame1',
              },
            ],
            audio: {
              start_seconds: 1,
              audio_url: 'data:audio/pcm;base64,pcm1',
            },
          },
        },
        {
          role: 'assistant',
          content: [
            {
              type: 'output_text',
              text: 'The first shot landed near the baseline.',
            },
          ],
          id: undefined,
        },
        {
          role: 'user',
          content: [
            { type: 'input_text', text: 'What happened right after that?' },
          ],
        },
      ]);
    });

    it.each([
      {
        outputType: 'text',
        value: 'Request a shorter clip.',
        expected: 'Request a shorter clip.',
      },
      {
        outputType: 'error-text',
        value: 'Error: private decoder detail',
        expected: 'The requested video segment is unavailable.',
      },
    ] as const)('converts client video $outputType results', async testCase => {
      const prompt: LanguageModelV3Prompt = [
        {
          role: 'user',
          content: [
            {
              type: 'file',
              mediaType: 'video/mp4',
              data: 'checkout',
            },
            { type: 'text', text: 'Inspect checkout' },
          ],
        },
        {
          role: 'assistant',
          content: [
            {
              type: 'tool-call',
              toolCallId: 'call_meta',
              toolName: 'video_read',
              input: {
                type: 'metadata',
                execution: 'client',
                videoId: 'checkout',
              },
              providerOptions: { openai: { itemId: 'vmc_1' } },
            },
            {
              type: 'tool-call',
              toolCallId: 'call_read',
              toolName: 'video_read',
              input: {
                type: 'read',
                execution: 'client',
                status: 'completed',
                videoId: 'checkout',
                startSeconds: 1,
                endSeconds: 3,
                modalities: ['frames', 'audio'],
                frames: { fps: 2, size: { width: 768, height: 432 } },
                compression: 0.05,
              },
              providerOptions: { openai: { itemId: 'vrc_1' } },
            },
            {
              type: 'tool-call',
              toolCallId: 'call_err',
              toolName: 'video_read',
              input: {
                type: 'read',
                execution: 'client',
                status: 'completed',
                videoId: 'checkout',
                startSeconds: 3,
                endSeconds: 100,
                modalities: ['frames'],
              },
              providerOptions: { openai: { itemId: 'vrc_2' } },
            },
          ],
        },
        {
          role: 'tool',
          content: [
            {
              type: 'tool-result',
              toolCallId: 'call_meta',
              toolName: 'video_read',
              output: {
                type: 'json',
                value: {
                  type: 'metadata',
                  output: {
                    durationSeconds: 12,
                    width: 1920,
                    height: 1080,
                    sourceFps: 30,
                    hasAudio: true,
                  },
                },
              },
            },
            {
              type: 'tool-result',
              toolCallId: 'call_read',
              toolName: 'video_read',
              output: {
                type: 'json',
                value: {
                  type: 'read',
                  output: {
                    frames: [
                      {
                        timestampSeconds: 1,
                        imageUrl: 'data:image/jpeg;base64,abc',
                      },
                    ],
                    audio: {
                      startSeconds: 1,
                      audioUrl: 'data:audio/wav;base64,def',
                    },
                  },
                },
              },
            },
            {
              type: 'tool-result',
              toolCallId: 'call_err',
              toolName: 'video_read',
              output: {
                type: testCase.outputType,
                value: testCase.value,
              },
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
        supportsVideoUnderstanding: true,
        videoReadToolName: 'video_read',
        videoReadExecution: 'client',
      });

      expect(result.input.slice(-3)).toEqual([
        {
          type: 'video_metadata_call_output',
          call_id: 'call_meta',
          execution: 'client',
          output: {
            duration_seconds: 12,
            width: 1920,
            height: 1080,
            source_fps: 30,
            has_audio: true,
          },
        },
        {
          type: 'video_read_call_output',
          call_id: 'call_read',
          execution: 'client',
          status: 'completed',
          output: {
            frames: [
              {
                timestamp_seconds: 1,
                image_url: 'data:image/jpeg;base64,abc',
              },
            ],
            audio: {
              start_seconds: 1,
              audio_url: 'data:audio/wav;base64,def',
            },
          },
        },
        {
          type: 'video_read_call_output',
          call_id: 'call_err',
          execution: 'client',
          status: 'completed',
          output: testCase.expected,
        },
      ]);
    });
  });

  describe('OpenAIResponsesLanguageModel', () => {
    it('rejects previousResponseId with client video reads before sending a request', async () => {
      await expect(
        provider('gpt-6.3-astra').doGenerate({
          prompt: [],
          providerOptions: { openai: { previousResponseId: 'resp_previous' } },
          tools: [
            {
              type: 'provider',
              id: 'openai.video_read',
              name: 'video_read',
              args: { execution: 'client' },
            },
          ],
        }),
      ).rejects.toThrow(/Omit previousResponseId/);
      expect(server.calls).toHaveLength(0);
    });

    it.each([
      { type: 'video_read_call', execution: 'client', status: 'incomplete' },
      { type: 'video_read_call', execution: 'server', status: 'completed' }, // missing range and modalities
      {
        type: 'video_read_call_output',
        execution: 'server',
        status: 'incomplete',
      },
    ])('rejects an unfinished $type in generate and stream', async fields => {
      const item = { ...fields, id: 'vrc_1', call_id: 'call_read' };
      const url = server.urls['https://api.openai.com/v1/responses'];
      url.response = {
        type: 'json-value',
        body: createResponsesPayload([item]),
      };
      await expect(
        provider('gpt-6.3-astra').doGenerate({ prompt: [] }),
      ).rejects.toBeInstanceOf(InvalidResponseDataError);

      url.response = {
        type: 'stream-chunks',
        chunks: [
          `data: ${JSON.stringify({ type: 'response.output_item.done', output_index: 0, item })}\n\n`,
        ],
      };
      const { stream } = await provider('gpt-6.3-astra').doStream({
        prompt: [],
      });
      await expect(convertReadableStreamToArray(stream)).rejects.toBeInstanceOf(
        InvalidResponseDataError,
      );
    });

    it('supports hosted video understanding on gpt-6.3-astra (doGenerate)', async () => {
      server.urls['https://api.openai.com/v1/responses'].response = {
        type: 'json-value',
        body: createResponsesPayload([
          {
            type: 'video_metadata_call',
            id: 'vmc_1',
            call_id: 'call_meta',
            execution: 'server',
            file_id: 'file-abc123',
          },
          {
            type: 'video_metadata_call_output',
            id: 'vmco_1',
            call_id: 'call_meta',
            execution: 'server',
            output: {
              duration_seconds: 8.5,
              width: 1280,
              height: 720,
              source_fps: 30,
              has_audio: true,
            },
          },
          {
            type: 'video_read_call',
            id: 'vrc_1',
            call_id: 'call_read',
            execution: 'server',
            status: 'completed',
            file_id: 'file-abc123',
            start_seconds: 0,
            end_seconds: 4,
            modalities: ['frames', 'audio'],
            frames: { fps: 1, size: { width: 640, height: 360 } },
            compression: 0.05,
          },
          {
            type: 'video_read_call_output',
            id: 'vrco_1',
            call_id: 'call_read',
            execution: 'server',
            status: 'completed',
            output: {
              frames: [
                {
                  timestamp_seconds: 0,
                  image_url: 'data:image/jpeg;base64,frame0',
                },
              ],
              audio: {
                start_seconds: 0,
                audio_url: 'data:audio/pcm;base64,pcm0',
              },
            },
          },
          {
            type: 'message',
            role: 'assistant',
            id: 'msg_1',
            content: [
              {
                type: 'output_text',
                text: 'The ball bounced on the right sideline at 0:02.',
                annotations: [],
              },
            ],
          },
        ]),
      };

      const result = await provider('gpt-6.3-astra').doGenerate({
        prompt: [
          {
            role: 'user',
            content: [
              {
                type: 'file',
                mediaType: 'video/mp4',
                data: 'file-abc123',
              },
              { type: 'text', text: 'Where did each shot land?' },
            ],
          },
        ],
        tools: [
          {
            type: 'provider',
            id: 'openai.video_read',
            name: 'inspect_video',
            args: { execution: 'server' },
          },
        ],
      });

      expect(await server.calls[0].requestBodyJson).toMatchObject({
        model: 'gpt-6.3-astra',
        tools: [{ type: 'video_read', execution: 'server' }],
        input: [
          {
            role: 'user',
            content: [
              {
                type: 'input_video_reference',
                execution: 'server',
                file_id: 'file-abc123',
              },
              { type: 'input_text', text: 'Where did each shot land?' },
            ],
          },
        ],
      });

      expect(result.finishReason.unified).toBe('stop');
      expect(result.content).toEqual([
        {
          type: 'tool-call',
          toolCallId: 'call_meta',
          toolName: 'inspect_video',
          input: JSON.stringify({
            type: 'metadata',
            execution: 'server',
            fileId: 'file-abc123',
          }),
          providerExecuted: true,
          providerMetadata: { openai: { itemId: 'vmc_1' } },
        },
        {
          type: 'tool-result',
          toolCallId: 'call_meta',
          toolName: 'inspect_video',
          result: {
            type: 'metadata',
            execution: 'server',
            output: {
              durationSeconds: 8.5,
              width: 1280,
              height: 720,
              hasAudio: true,
              sourceFps: 30,
            },
          },
          providerMetadata: { openai: { itemId: 'vmco_1' } },
        },
        {
          type: 'tool-call',
          toolCallId: 'call_read',
          toolName: 'inspect_video',
          input: JSON.stringify({
            type: 'read',
            execution: 'server',
            status: 'completed',
            fileId: 'file-abc123',
            startSeconds: 0,
            endSeconds: 4,
            modalities: ['frames', 'audio'],
            frames: { fps: 1, size: { width: 640, height: 360 } },
            compression: 0.05,
          }),
          providerExecuted: true,
          providerMetadata: { openai: { itemId: 'vrc_1' } },
        },
        {
          type: 'tool-result',
          toolCallId: 'call_read',
          toolName: 'inspect_video',
          result: {
            type: 'read',
            execution: 'server',
            status: 'completed',
            output: {
              frames: [
                {
                  timestampSeconds: 0,
                  imageUrl: 'data:image/jpeg;base64,frame0',
                },
              ],
              audio: {
                startSeconds: 0,
                audioUrl: 'data:audio/pcm;base64,pcm0',
              },
            },
          },
          providerMetadata: { openai: { itemId: 'vrco_1' } },
        },
        {
          type: 'text',
          text: 'The ball bounced on the right sideline at 0:02.',
          providerMetadata: { openai: { itemId: 'msg_1' } },
        },
      ]);
    });

    it('streams hosted and client video tool items on gpt-6.3-astra (doStream)', async () => {
      server.urls['https://api.openai.com/v1/responses'].response = {
        type: 'stream-chunks',
        chunks: [
          `data: ${JSON.stringify({
            type: 'response.created',
            response: {
              id: 'resp_stream_1',
              created_at: 1741000000,
              model: 'gpt-6.3-astra',
            },
          })}\n\n`,
          `data: ${JSON.stringify({
            type: 'response.output_item.added',
            output_index: 0,
            item: {
              type: 'video_read_call',
              id: 'vrc_client_1',
              call_id: 'call_client_1',
              execution: 'client',
              status: 'in_progress',
              video_id: 'checkout',
            },
          })}\n\n`,
          `data: ${JSON.stringify({
            type: 'response.output_item.done',
            output_index: 0,
            item: {
              type: 'video_read_call',
              id: 'vrc_client_1',
              call_id: 'call_client_1',
              execution: 'client',
              status: 'completed',
              video_id: 'checkout',
              start_seconds: 1,
              end_seconds: 3,
              modalities: ['frames'],
              frames: { fps: 2 },
              compression: 0.05,
            },
          })}\n\n`,
          `data: ${JSON.stringify({
            type: 'response.completed',
            response: {
              usage: {
                input_tokens: 50,
                output_tokens: 15,
                total_tokens: 65,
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
                mediaType: 'video/mp4',
                data: 'checkout',
              },
              { type: 'text', text: 'Inspect checkout' },
            ],
          },
        ],
        tools: [
          {
            type: 'provider',
            id: 'openai.video_read',
            name: 'video_read',
            args: { execution: 'client' },
          },
        ],
      });

      const parts = await convertReadableStreamToArray(stream);
      const toolCallPart = parts.find(part => part.type === 'tool-call');
      const finishPart = parts.find(part => part.type === 'finish');

      expect(await server.calls[0].requestBodyJson).toMatchObject({
        store: false,
        include: expect.arrayContaining(['reasoning.encrypted_content']),
      });
      expect(toolCallPart).toEqual({
        type: 'tool-call',
        toolCallId: 'call_client_1',
        toolName: 'video_read',
        input: JSON.stringify({
          type: 'read',
          execution: 'client',
          status: 'completed',
          videoId: 'checkout',
          startSeconds: 1,
          endSeconds: 3,
          modalities: ['frames'],
          frames: { fps: 2 },
          compression: 0.05,
        }),
        providerMetadata: { openai: { itemId: 'vrc_client_1' } },
      });
      expect(finishPart).toMatchObject({
        type: 'finish',
        finishReason: { unified: 'tool-calls' },
      });
    });

    it('carries earlier video references and stored item references across turns', async () => {
      server.urls['https://api.openai.com/v1/responses'].response = {
        type: 'json-value',
        body: createResponsesPayload([
          {
            type: 'message',
            role: 'assistant',
            id: 'msg_2',
            content: [
              {
                type: 'output_text',
                text: 'It lasted 4 shots.',
                annotations: [],
              },
            ],
          },
        ]),
      };

      await provider('gpt-6.3-astra').doGenerate({
        prompt: [
          {
            role: 'user',
            content: [
              {
                type: 'file',
                mediaType: 'video/mp4',
                data: 'file-abc123',
              },
              { type: 'text', text: 'Summarize the rally.' },
            ],
          },
          {
            role: 'assistant',
            content: [
              {
                type: 'reasoning',
                text: 'Checking video.',
                providerOptions: { openai: { itemId: 'rs_1' } },
              },
              {
                type: 'tool-call',
                toolCallId: 'call_read',
                toolName: 'video_read',
                providerExecuted: true,
                input: {
                  type: 'read',
                  execution: 'server',
                  fileId: 'file-abc123',
                  startSeconds: 0,
                  endSeconds: 4,
                  modalities: ['frames'],
                },
                providerOptions: { openai: { itemId: 'vrc_1' } },
              },
              {
                type: 'tool-result',
                toolCallId: 'call_read',
                toolName: 'video_read',
                output: {
                  type: 'json',
                  value: {
                    type: 'read',
                    execution: 'server',
                    status: 'completed',
                    output: { frames: [] },
                  },
                },
                providerOptions: { openai: { itemId: 'vrco_1' } },
              },
              {
                type: 'text',
                text: 'Two players traded baseline shots.',
                providerOptions: { openai: { itemId: 'msg_1' } },
              },
            ],
          },
          {
            role: 'user',
            content: [
              { type: 'text', text: 'How many shots were in the rally?' },
            ],
          },
        ],
        tools: [
          {
            type: 'provider',
            id: 'openai.video_read',
            name: 'video_read',
            args: { execution: 'server' },
          },
        ],
      });

      expect(await server.calls[0].requestBodyJson).toMatchObject({
        model: 'gpt-6.3-astra',
        input: [
          {
            role: 'user',
            content: [
              {
                type: 'input_video_reference',
                execution: 'server',
                file_id: 'file-abc123',
              },
              { type: 'input_text', text: 'Summarize the rally.' },
            ],
          },
          { type: 'item_reference', id: 'rs_1' },
          { type: 'item_reference', id: 'vrc_1' },
          { type: 'item_reference', id: 'vrco_1' },
          { type: 'item_reference', id: 'msg_1' },
          {
            role: 'user',
            content: [
              {
                type: 'input_text',
                text: 'How many shots were in the rally?',
              },
            ],
          },
        ],
      });
    });

    it.each([
      'gpt-6.3-astra-2026-12-01',
      'gpt-6.2-astra',
      'gpt-6-astra',
      'gpt-5.6',
      'gpt-99',
      'custom-model',
    ])('rejects video understanding on %s at runtime', async modelId => {
      await expect(
        provider(modelId).doGenerate({
          prompt: [
            {
              role: 'user',
              content: [
                {
                  type: 'file',
                  mediaType: 'video/mp4',
                  data: 'file-abc123',
                },
                { type: 'text', text: 'Describe this video.' },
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
              content: [{ type: 'text', text: 'Describe this video.' }],
            },
          ],
          tools: [
            {
              type: 'provider',
              id: 'openai.video_read',
              name: 'video_read',
              args: { execution: 'server' },
            },
          ],
        }),
      ).rejects.toThrow(UnsupportedFunctionalityError);
    });
  });
});
