import { transcribe } from 'ai';
import { readFile } from 'node:fs/promises';
import type { CapabilityCase } from '../capabilities';
import { at, items, parseJSONText } from '../observations';

// Transcription catalog fields. Each case calls `transcribe` with
// `openai.transcription(modelId)`. Streaming transcription only runs over a
// WebSocket, so its fields are manual entries.
export const transcriptionCapabilityChecks = {
  'capabilities.transcription.transcription': {
    'transcribe-mp3': {
      expected:
        'The MP3 fixture is transcribed and the transcript mentions Galileo.',
      sources: [
        'examples/ai-functions/src/transcribe/openai/basic.ts',
        'packages/openai/src/transcription/openai-transcription-model.ts',
        'examples/ai-functions/data/galileo.mp3',
      ],
      run: async ({ openai, modelId, requests }, record) => {
        const result = await transcribe({
          model: openai.transcription(modelId),
          audio: await readFile(
            new URL('../../../../data/galileo.mp3', import.meta.url),
          ),
        });
        await record({
          type: 'model-output',
          output: { text: result.text },
        });

        return {
          requestChecks: {},
          behaviorChecks: {
            'Known transcript phrase': /galileo/i.test(result.text),
          },
          observation: result,
          warnings: result.warnings,
        };
      },
    },
  },
  'capabilities.transcription.streaming': {
    manual: {
      expected:
        'Streaming transcription runs only over the OpenAI realtime WebSocket, which this audit does not exercise.',
      sources: [
        'examples/ai-functions/src/stream-transcribe/openai/basic.ts',
        'packages/openai/src/transcription/openai-transcription-model.ts',
      ],
      manual: true,
      run: async () => {
        return {
          requestChecks: {},
          behaviorChecks: {},
          observation:
            'Streaming transcription runs only over the OpenAI realtime WebSocket, which this audit does not exercise.',
        };
      },
    },
  },
  'capabilities.transcription.streamingDelay': {
    manual: {
      expected:
        'Streaming transcription runs only over the OpenAI realtime WebSocket, which this audit does not exercise.',
      sources: [
        'examples/ai-functions/src/stream-transcribe/openai/gpt-live-transcribe.ts',
        'packages/openai/src/transcription/openai-transcription-model.ts',
      ],
      manual: true,
      run: async () => {
        return {
          requestChecks: {},
          behaviorChecks: {},
          observation:
            'Streaming transcription runs only over the OpenAI realtime WebSocket, which this audit does not exercise.',
        };
      },
    },
  },
  'capabilities.transcription.duration': {
    'transcribe-default': {
      expected: 'A default transcription reports a positive audio duration.',
      sources: [
        'examples/ai-functions/src/transcribe/openai/basic.ts',
        'packages/openai/src/transcription/openai-transcription-model.ts',
        'examples/ai-functions/data/galileo.mp3',
      ],
      run: async ({ openai, modelId, requests }, record) => {
        const result = await transcribe({
          model: openai.transcription(modelId),
          audio: await readFile(
            new URL('../../../../data/galileo.mp3', import.meta.url),
          ),
        });
        await record({
          type: 'model-output',
          output: { durationInSeconds: result.durationInSeconds },
        });

        return {
          requestChecks: {},
          behaviorChecks: {
            'Duration reported': (result.durationInSeconds ?? 0) > 0,
          },
          observation: result,
          warnings: result.warnings,
        };
      },
    },
    'transcribe-verbose-json': {
      expected:
        'A verbose_json transcription reports a positive audio duration.',
      sources: [
        'examples/ai-functions/src/transcribe/openai/verbose.ts',
        'packages/openai/src/transcription/openai-transcription-model.ts',
        'examples/ai-functions/data/galileo.mp3',
      ],
      run: async ({ openai, modelId, requests }, record) => {
        const result = await transcribe({
          model: openai.transcription(modelId),
          audio: await readFile(
            new URL('../../../../data/galileo.mp3', import.meta.url),
          ),
          providerOptions: { openai: { responseFormat: 'verbose_json' } },
        });
        await record({
          type: 'model-output',
          output: { durationInSeconds: result.durationInSeconds },
        });

        return {
          requestChecks: {
            'verbose_json requested':
              at(requests[0], 'response_format') === 'verbose_json',
          },
          behaviorChecks: {
            'Duration reported': (result.durationInSeconds ?? 0) > 0,
          },
          observation: result,
          warnings: result.warnings,
        };
      },
    },
  },
  'capabilities.transcription.segments': {
    'transcribe-default': {
      expected: 'A default transcription returns timed segments.',
      sources: [
        'examples/ai-functions/src/transcribe/openai/basic.ts',
        'packages/openai/src/transcription/openai-transcription-model.ts',
        'examples/ai-functions/data/galileo.mp3',
      ],
      run: async ({ openai, modelId, requests }, record) => {
        const result = await transcribe({
          model: openai.transcription(modelId),
          audio: await readFile(
            new URL('../../../../data/galileo.mp3', import.meta.url),
          ),
        });
        await record({
          type: 'model-output',
          output: { segments: result.segments.length },
        });

        return {
          requestChecks: {},
          behaviorChecks: {
            'Segments returned': result.segments.length > 0,
          },
          observation: result,
          warnings: result.warnings,
        };
      },
    },
    'verbose-json-segments': {
      expected: 'verbose_json with segment granularity returns timed segments.',
      sources: [
        'examples/ai-functions/src/transcribe/openai/verbose.ts',
        'packages/openai/src/transcription/openai-transcription-model.ts',
        'packages/openai/src/transcription/openai-transcription-model-options.ts',
        'examples/ai-functions/data/galileo.mp3',
      ],
      run: async ({ openai, modelId, requests }, record) => {
        const result = await transcribe({
          model: openai.transcription(modelId),
          audio: await readFile(
            new URL('../../../../data/galileo.mp3', import.meta.url),
          ),
          providerOptions: {
            openai: {
              responseFormat: 'verbose_json',
              timestampGranularities: ['segment'],
            },
          },
        });
        await record({
          type: 'model-output',
          output: { segments: result.segments.length },
        });

        return {
          requestChecks: {
            'verbose_json requested':
              at(requests[0], 'response_format') === 'verbose_json',
            'Segment granularity requested': items(
              at(requests[0], 'timestamp_granularities'),
            ).includes('segment'),
          },
          behaviorChecks: {
            'Segments returned': result.segments.length > 0,
          },
          observation: result,
          warnings: result.warnings,
        };
      },
    },
    'diarized-json-segments': {
      expected: 'diarized_json returns timed speaker segments.',
      sources: [
        'packages/openai/src/transcription/openai-transcription-model.ts',
        'packages/openai/src/transcription/openai-transcription-model-options.ts',
        'examples/ai-functions/data/galileo.mp3',
      ],
      run: async ({ openai, modelId, requests }, record) => {
        const result = await transcribe({
          model: openai.transcription(modelId),
          audio: await readFile(
            new URL('../../../../data/galileo.mp3', import.meta.url),
          ),
          providerOptions: { openai: { responseFormat: 'diarized_json' } },
        });
        await record({
          type: 'model-output',
          output: { segments: result.segments.length },
        });

        return {
          requestChecks: {
            'diarized_json requested':
              at(requests[0], 'response_format') === 'diarized_json',
          },
          behaviorChecks: {
            'Segments returned': result.segments.length > 0,
          },
          observation: result,
          warnings: result.warnings,
        };
      },
    },
  },
  'capabilities.transcription.language': {
    'transcribe-default': {
      expected: 'A default transcription reports the detected language en.',
      sources: [
        'examples/ai-functions/src/transcribe/openai/basic.ts',
        'packages/openai/src/transcription/openai-transcription-model.ts',
        'examples/ai-functions/data/galileo.mp3',
      ],
      run: async ({ openai, modelId, requests }, record) => {
        const result = await transcribe({
          model: openai.transcription(modelId),
          audio: await readFile(
            new URL('../../../../data/galileo.mp3', import.meta.url),
          ),
        });
        await record({
          type: 'model-output',
          output: { language: result.language },
        });

        return {
          requestChecks: {},
          behaviorChecks: {
            'English detected': result.language === 'en',
          },
          observation: result,
          warnings: result.warnings,
        };
      },
    },
    'transcribe-verbose-json': {
      expected:
        'A verbose_json transcription reports the detected language en.',
      sources: [
        'examples/ai-functions/src/transcribe/openai/verbose.ts',
        'packages/openai/src/transcription/openai-transcription-model.ts',
        'examples/ai-functions/data/galileo.mp3',
      ],
      run: async ({ openai, modelId, requests }, record) => {
        const result = await transcribe({
          model: openai.transcription(modelId),
          audio: await readFile(
            new URL('../../../../data/galileo.mp3', import.meta.url),
          ),
          providerOptions: { openai: { responseFormat: 'verbose_json' } },
        });
        await record({
          type: 'model-output',
          output: { language: result.language },
        });

        return {
          requestChecks: {
            'verbose_json requested':
              at(requests[0], 'response_format') === 'verbose_json',
          },
          behaviorChecks: {
            'English detected': result.language === 'en',
          },
          observation: result,
          warnings: result.warnings,
        };
      },
    },
  },
  'requestConfig.transcription.languageField': {
    'language-hint': {
      expected:
        'The single language field is accepted and the transcript mentions Galileo.',
      sources: [
        'packages/openai/src/transcription/openai-transcription-model.ts',
        'packages/openai/src/transcription/openai-transcription-model-options.ts',
        'examples/ai-functions/data/galileo.mp3',
      ],
      run: async ({ openai, modelId, requests }, record) => {
        const result = await transcribe({
          model: openai.transcription(modelId),
          audio: await readFile(
            new URL('../../../../data/galileo.mp3', import.meta.url),
          ),
          providerOptions: { openai: { language: 'en' } },
        });
        await record({
          type: 'model-output',
          output: { text: result.text },
        });

        return {
          requestChecks: {
            'language sent': at(requests[0], 'language') === 'en',
          },
          behaviorChecks: {
            'Known transcript phrase': /galileo/i.test(result.text),
          },
          observation: result,
          warnings: result.warnings,
        };
      },
    },
    'languages-hint': {
      expected:
        'The languages list field is accepted and the transcript mentions Galileo.',
      sources: [
        'packages/openai/src/transcription/openai-transcription-model.ts',
        'packages/openai/src/transcription/openai-transcription-model-options.ts',
        'examples/ai-functions/data/galileo.mp3',
      ],
      run: async ({ openai, modelId, requests }, record) => {
        const result = await transcribe({
          model: openai.transcription(modelId),
          audio: await readFile(
            new URL('../../../../data/galileo.mp3', import.meta.url),
          ),
          providerOptions: { openai: { languages: ['en'] } },
        });
        await record({
          type: 'model-output',
          output: { text: result.text },
        });

        return {
          requestChecks: {
            'languages sent': items(at(requests[0], 'languages')).includes(
              'en',
            ),
          },
          behaviorChecks: {
            'Known transcript phrase': /galileo/i.test(result.text),
          },
          observation: result,
          warnings: result.warnings,
        };
      },
    },
  },
  'requestConfig.transcription.responseFormat': {
    json: {
      expected:
        'response_format json is accepted and the transcript mentions Galileo.',
      sources: [
        'packages/openai/src/transcription/openai-transcription-model.ts',
        'packages/openai/src/transcription/openai-transcription-model-options.ts',
        'examples/ai-functions/data/galileo.mp3',
      ],
      run: async ({ openai, modelId, requests }, record) => {
        const result = await transcribe({
          model: openai.transcription(modelId),
          audio: await readFile(
            new URL('../../../../data/galileo.mp3', import.meta.url),
          ),
          providerOptions: { openai: { responseFormat: 'json' } },
        });
        await record({
          type: 'model-output',
          output: { text: result.text },
        });

        return {
          requestChecks: {
            'json requested': at(requests[0], 'response_format') === 'json',
          },
          behaviorChecks: {
            'Known transcript phrase': /galileo/i.test(result.text),
          },
          observation: result,
          warnings: result.warnings,
        };
      },
    },
    verbose_json: {
      expected:
        'response_format verbose_json is accepted and the transcript mentions Galileo.',
      sources: [
        'packages/openai/src/transcription/openai-transcription-model.ts',
        'packages/openai/src/transcription/openai-transcription-model-options.ts',
        'examples/ai-functions/data/galileo.mp3',
      ],
      run: async ({ openai, modelId, requests }, record) => {
        const result = await transcribe({
          model: openai.transcription(modelId),
          audio: await readFile(
            new URL('../../../../data/galileo.mp3', import.meta.url),
          ),
          providerOptions: { openai: { responseFormat: 'verbose_json' } },
        });
        await record({
          type: 'model-output',
          output: { text: result.text },
        });

        return {
          requestChecks: {
            'verbose_json requested':
              at(requests[0], 'response_format') === 'verbose_json',
          },
          behaviorChecks: {
            'Known transcript phrase': /galileo/i.test(result.text),
          },
          observation: result,
          warnings: result.warnings,
        };
      },
    },
    diarized_json: {
      expected:
        'response_format diarized_json is accepted and the transcript mentions Galileo.',
      sources: [
        'packages/openai/src/transcription/openai-transcription-model.ts',
        'packages/openai/src/transcription/openai-transcription-model-options.ts',
        'examples/ai-functions/data/galileo.mp3',
      ],
      run: async ({ openai, modelId, requests }, record) => {
        const result = await transcribe({
          model: openai.transcription(modelId),
          audio: await readFile(
            new URL('../../../../data/galileo.mp3', import.meta.url),
          ),
          providerOptions: { openai: { responseFormat: 'diarized_json' } },
        });
        await record({
          type: 'model-output',
          output: { text: result.text },
        });

        return {
          requestChecks: {
            'diarized_json requested':
              at(requests[0], 'response_format') === 'diarized_json',
          },
          behaviorChecks: {
            'Known transcript phrase': /galileo/i.test(result.text),
          },
          observation: result,
          warnings: result.warnings,
        };
      },
    },
  },
  'requestConfig.transcription.chunkingStrategy': {
    auto: {
      expected:
        'chunking_strategy auto is accepted and the transcript mentions Galileo.',
      sources: [
        'packages/openai/src/transcription/openai-transcription-model.ts',
        'packages/openai/src/transcription/openai-transcription-model-options.ts',
        'examples/ai-functions/data/galileo.mp3',
      ],
      run: async ({ openai, modelId, requests }, record) => {
        const result = await transcribe({
          model: openai.transcription(modelId),
          audio: await readFile(
            new URL('../../../../data/galileo.mp3', import.meta.url),
          ),
          providerOptions: { openai: { chunkingStrategy: 'auto' } },
        });
        await record({
          type: 'model-output',
          output: { text: result.text },
        });

        return {
          requestChecks: {
            'Chunking strategy sent':
              at(requests[0], 'chunking_strategy') === 'auto',
          },
          behaviorChecks: {
            'Known transcript phrase': /galileo/i.test(result.text),
          },
          observation: result,
          warnings: result.warnings,
        };
      },
    },
    'server-vad': {
      expected:
        'A server_vad chunking strategy is accepted and the transcript mentions Galileo.',
      sources: [
        'packages/openai/src/transcription/openai-transcription-model.ts',
        'packages/openai/src/transcription/openai-transcription-model-options.ts',
        'examples/ai-functions/data/galileo.mp3',
      ],
      run: async ({ openai, modelId, requests }, record) => {
        const result = await transcribe({
          model: openai.transcription(modelId),
          audio: await readFile(
            new URL('../../../../data/galileo.mp3', import.meta.url),
          ),
          providerOptions: {
            openai: { chunkingStrategy: { type: 'server_vad' } },
          },
        });
        await record({
          type: 'model-output',
          output: { text: result.text },
        });

        return {
          requestChecks: {
            'Chunking strategy sent':
              at(
                parseJSONText(String(at(requests[0], 'chunking_strategy'))),
                'type',
              ) === 'server_vad',
          },
          behaviorChecks: {
            'Known transcript phrase': /galileo/i.test(result.text),
          },
          observation: result,
          warnings: result.warnings,
        };
      },
    },
  },
} satisfies Record<string, Record<string, CapabilityCase>>;
