import type { CapabilityCase } from '../capabilities';

// Speech translation catalog fields. OpenAI speech translation only runs over
// the realtime translation WebSocket, so every field is a manual entry.
export const speechTranslationCapabilityChecks = {
  'capabilities.speechTranslation.translatedAudio': {
    manual: {
      expected:
        'Speech translation runs only over the OpenAI realtime translation WebSocket, which this audit does not exercise.',
      sources: [
        'examples/ai-functions/src/stream-translate/openai/basic.ts',
        'packages/openai/src/speech-translation/openai-speech-translation-model.ts',
      ],
      manual: true,
      run: async () => {
        return {
          requestChecks: {},
          behaviorChecks: {},
          observation:
            'Speech translation runs only over the OpenAI realtime translation WebSocket, which this audit does not exercise.',
        };
      },
    },
  },
  'capabilities.speechTranslation.translatedText': {
    manual: {
      expected:
        'Speech translation runs only over the OpenAI realtime translation WebSocket, which this audit does not exercise.',
      sources: [
        'examples/ai-functions/src/stream-translate/openai/basic.ts',
        'packages/openai/src/speech-translation/openai-speech-translation-model.ts',
      ],
      manual: true,
      run: async () => {
        return {
          requestChecks: {},
          behaviorChecks: {},
          observation:
            'Speech translation runs only over the OpenAI realtime translation WebSocket, which this audit does not exercise.',
        };
      },
    },
  },
  'capabilities.speechTranslation.sourceTranscript': {
    manual: {
      expected:
        'Speech translation runs only over the OpenAI realtime translation WebSocket, which this audit does not exercise.',
      sources: [
        'examples/ai-functions/src/stream-translate/openai/basic.ts',
        'packages/openai/src/speech-translation/openai-speech-translation-model.ts',
      ],
      manual: true,
      run: async () => {
        return {
          requestChecks: {},
          behaviorChecks: {},
          observation:
            'Speech translation runs only over the OpenAI realtime translation WebSocket, which this audit does not exercise.',
        };
      },
    },
  },
} satisfies Record<string, Record<string, CapabilityCase>>;
