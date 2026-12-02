import { getModelCapabilities } from '@ai-sdk/provider-utils';
import {
  openaiCompatibleModelCatalog,
  openaiCompatibleProviderOptions,
} from './openai-compatible-model-catalog';

/** Backend-dependent capabilities remain unknown for this configurable protocol. */
export function openaiCompatibleModelCapabilities(modelId: string) {
  const entry = openaiCompatibleModelCatalog['*'];
  const catalog = {
    '*': {
      ...entry,
      capabilities: { ...entry.capabilities, embedding: {} },
    },
  };
  const model = getModelCapabilities({
    provider: 'openai-compatible',
    modelId,
    catalog,
    providerOptions: openaiCompatibleProviderOptions,
    endpoints: { language: ['chat', 'completion'] },
  });

  const completion = model?.endpoints.completion;
  if (model == null || completion == null) return model;
  return {
    ...model,
    endpoints: {
      ...model.endpoints,
      completion: {
        operation: 'language' as const,
        capabilities: {
          inputs: { image: false, audio: false },
          objectGeneration: false,
          tools: { usage: false, streaming: false },
          reasoning: { support: false },
          sampling: completion.capabilities.sampling,
        },
        ...(completion.providerOptions == null
          ? {}
          : {
              providerOptions: Object.fromEntries(
                Object.entries(completion.providerOptions).filter(([name]) =>
                  ['echo', 'logitBias', 'suffix', 'user'].includes(name),
                ),
              ),
            }),
      },
    },
  };
}
