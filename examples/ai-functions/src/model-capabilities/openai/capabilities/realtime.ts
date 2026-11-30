import type { CapabilityCase } from '../capabilities';

// Realtime catalog fields. Realtime and Live sessions only run over WebSocket
// or WebRTC, so every field is a manual entry.
export const realtimeCapabilityChecks = {
  'capabilities.realtime.conversation': {
    manual: {
      expected:
        'Realtime and Live sessions run only over WebSocket or WebRTC, which this audit does not exercise.',
      sources: [
        'examples/ai-functions/src/realtime/openai/README.md',
        'packages/openai/src/realtime/openai-realtime-model.ts',
        'packages/openai/src/live/openai-realtime-model-live.ts',
      ],
      manual: true,
      run: async () => {
        return {
          requestChecks: {},
          behaviorChecks: {},
          observation:
            'Realtime and Live sessions run only over WebSocket or WebRTC, which this audit does not exercise.',
        };
      },
    },
  },
  'capabilities.realtime.transports': {
    manual: {
      expected:
        'Realtime and Live sessions run only over WebSocket or WebRTC, which this audit does not exercise.',
      sources: [
        'examples/ai-functions/src/realtime/openai/README.md',
        'packages/openai/src/realtime/openai-realtime-model.ts',
        'packages/openai/src/live/openai-realtime-model-live.ts',
      ],
      manual: true,
      run: async () => {
        return {
          requestChecks: {},
          behaviorChecks: {},
          observation:
            'Realtime and Live sessions run only over WebSocket or WebRTC, which this audit does not exercise.',
        };
      },
    },
  },
  'capabilities.realtime.connections': {
    manual: {
      expected:
        'Realtime and Live sessions run only over WebSocket or WebRTC, which this audit does not exercise.',
      sources: [
        'examples/ai-functions/src/realtime/openai/README.md',
        'packages/openai/src/realtime/openai-realtime-model.ts',
        'packages/openai/src/live/openai-realtime-model-live.ts',
      ],
      manual: true,
      run: async () => {
        return {
          requestChecks: {},
          behaviorChecks: {},
          observation:
            'Realtime and Live sessions run only over WebSocket or WebRTC, which this audit does not exercise.',
        };
      },
    },
  },
  'requestConfig.realtime.api': {
    manual: {
      expected:
        'Realtime and Live sessions run only over WebSocket or WebRTC, which this audit does not exercise.',
      sources: [
        'examples/ai-functions/src/realtime/openai/README.md',
        'packages/openai/src/realtime/openai-realtime-model.ts',
        'packages/openai/src/live/openai-realtime-model-live.ts',
      ],
      manual: true,
      run: async () => {
        return {
          requestChecks: {},
          behaviorChecks: {},
          observation:
            'Realtime and Live sessions run only over WebSocket or WebRTC, which this audit does not exercise.',
        };
      },
    },
  },
  'requestConfig.realtime.startup': {
    manual: {
      expected:
        'Realtime and Live sessions run only over WebSocket or WebRTC, which this audit does not exercise.',
      sources: [
        'examples/ai-functions/src/realtime/openai/README.md',
        'packages/openai/src/realtime/openai-realtime-model.ts',
        'packages/openai/src/live/openai-realtime-model-live.ts',
      ],
      manual: true,
      run: async () => {
        return {
          requestChecks: {},
          behaviorChecks: {},
          observation:
            'Realtime and Live sessions run only over WebSocket or WebRTC, which this audit does not exercise.',
        };
      },
    },
  },
  'requestConfig.realtime.finalization': {
    manual: {
      expected:
        'Realtime and Live sessions run only over WebSocket or WebRTC, which this audit does not exercise.',
      sources: [
        'examples/ai-functions/src/realtime/openai/README.md',
        'packages/openai/src/realtime/openai-realtime-model.ts',
        'packages/openai/src/live/openai-realtime-model-live.ts',
      ],
      manual: true,
      run: async () => {
        return {
          requestChecks: {},
          behaviorChecks: {},
          observation:
            'Realtime and Live sessions run only over WebSocket or WebRTC, which this audit does not exercise.',
        };
      },
    },
  },
} satisfies Record<string, Record<string, CapabilityCase>>;
