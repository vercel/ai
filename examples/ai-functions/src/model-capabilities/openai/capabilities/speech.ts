import { generateSpeech } from 'ai';
import type { CapabilityCase } from '../capabilities';
import { at } from '../observations';

// Speech catalog fields. Each case calls `generateSpeech` with
// `openai.speech(modelId)`.
export const speechCapabilityChecks = {
  'capabilities.speech.instructions': {
    'cheerful-tone': {
      expected:
        'Voice instructions reach the speech endpoint and audio returns; the tone itself needs listening review.',
      sources: [
        'examples/ai-functions/src/generate-speech/openai/instructions.ts',
        'packages/openai/src/speech/openai-speech-model.ts',
      ],
      note: 'Acceptance only: the effect of instructions on the voice is not machine-checked.',
      run: async ({ openai, modelId, requests }, record) => {
        const result = await generateSpeech({
          model: openai.speech(modelId),
          text: 'Hello from the AI SDK capability audit.',
          instructions: 'Speak in a cheerful, upbeat tone.',
        });
        await record({
          type: 'model-output',
          output: {
            audio: `[${result.audio.mediaType} audio omitted: ${result.audio.uint8Array.length} bytes]`,
          },
        });

        return {
          requestChecks: {
            'Instructions forwarded':
              at(requests[0], 'instructions') ===
              'Speak in a cheerful, upbeat tone.',
          },
          behaviorChecks: {},
          observation: result,
          warnings: result.warnings,
        };
      },
    },
  },
} satisfies Record<string, Record<string, CapabilityCase>>;
