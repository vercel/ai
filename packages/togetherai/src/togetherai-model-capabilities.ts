import { getModelCapabilities } from '@ai-sdk/provider-utils';
import {
  togetheraiModelCatalog,
  togetherAIProviderOptions,
  togetherAILanguageModelDefinitions,
  type TogetherAIModelIds,
} from './togetherai-model-catalog';

/** Looks up endpoint-specific metadata for a catalog model. */
export function togetheraiModelCapabilities(
  modelId: TogetherAIModelIds[keyof TogetherAIModelIds] | (string & {}),
) {
  const definitions = togetherAILanguageModelDefinitions;
  const endpoints: readonly string[] = Object.prototype.hasOwnProperty.call(
    definitions,
    modelId,
  )
    ? definitions[modelId as keyof typeof definitions].endpoints
    : [];
  const metadata = getModelCapabilities({
    provider: 'togetherai',
    modelId,
    catalog: togetheraiModelCatalog,
    providerOptions: togetherAIProviderOptions,
    endpoints: {
      language: endpoints.filter(
        endpoint => endpoint === 'chat' || endpoint === 'completion',
      ) as ('chat' | 'completion')[],
    },
  });
  const model =
    metadata == null
      ? undefined
      : {
          ...metadata,
          availability: togetheraiModelCatalog[modelId].availability,
        };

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
