import { openaiModelCatalog } from '@ai-sdk/openai/internal';
import { embed } from 'ai';
import type { CapabilityCase } from '../capabilities';
import { at } from '../observations';

// Embedding catalog fields. Each case calls `embed` with
// `openai.embedding(modelId)`.
export const embeddingCapabilityChecks = {
  'capabilities.embedding.defaultDimensions': {
    default: {
      expected:
        'Without a dimensions setting, the returned vector length equals the catalog default for this model.',
      sources: [
        'examples/ai-functions/src/embed/openai/basic.ts',
        'packages/openai/src/embedding/openai-embedding-model.ts',
      ],
      note: 'The observed length is compared with the catalog value; the case runs whatever that value is.',
      run: async ({ openai, modelId, requests }, record) => {
        const result = await embed({
          model: openai.embedding(modelId),
          value: 'sunny day at the beach',
        });
        await record({
          type: 'model-output',
          output: { dimensions: result.embedding.length },
        });

        return {
          requestChecks: {
            'No dimensions sent': at(requests[0], 'dimensions') === undefined,
          },
          behaviorChecks: {
            'Length equals catalog default':
              result.embedding.length ===
              at(
                openaiModelCatalog[modelId],
                'capabilities.embedding.defaultDimensions',
              ),
          },
          observation: result,
          warnings: result.warnings,
        };
      },
    },
  },
  'capabilities.embedding.customDimensions': {
    'dimensions-256': {
      expected:
        'dimensions 256 reaches the API and the returned vector has 256 values.',
      sources: [
        'packages/openai/src/embedding/openai-embedding-model.ts',
        'packages/openai/src/embedding/openai-embedding-model-options.ts',
      ],
      run: async ({ openai, modelId, requests }, record) => {
        const result = await embed({
          model: openai.embedding(modelId),
          value: 'sunny day at the beach',
          dimensions: 256,
        });
        await record({
          type: 'model-output',
          output: { dimensions: result.embedding.length },
        });

        return {
          requestChecks: {
            'Dimensions forwarded': at(requests[0], 'dimensions') === 256,
          },
          behaviorChecks: {
            'Vector has 256 values': result.embedding.length === 256,
          },
          observation: result,
          warnings: result.warnings,
        };
      },
    },
  },
} satisfies Record<string, Record<string, CapabilityCase>>;
