import { generateText, jsonSchema, Output } from '@ai-sdk/core';
import type { LanguageModelV4 } from '@ai-sdk/provider';

const model: LanguageModelV4 = {
  specificationVersion: 'v4',
  provider: 'demo',
  modelId: 'demo-chat',
  supportedUrls: {},
  doGenerate: async () => ({
    content: [{ type: 'text', text: '{"city":"San Francisco","tempF":72}' }],
    finishReason: { unified: 'stop', raw: undefined },
    usage: {
      inputTokens: {
        total: 10,
        noCache: 10,
        cacheRead: undefined,
        cacheWrite: undefined,
      },
      outputTokens: { total: 12, text: 12, reasoning: undefined },
    },
    warnings: [],
  }),
  doStream: async () => {
    throw new Error('Not implemented');
  },
};

const { output } = await generateText({
  model,
  output: Output.object({
    schema: jsonSchema<{ city: string; tempF: number }>({
      type: 'object',
      properties: { city: { type: 'string' }, tempF: { type: 'number' } },
      required: ['city', 'tempF'],
      additionalProperties: false,
    }),
  }),
  prompt: 'Return the weather in San Francisco.',
});

console.log(output);
