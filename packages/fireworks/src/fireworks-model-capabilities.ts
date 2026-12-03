import { getModelCapabilities } from '@ai-sdk/provider-utils';
import {
  fireworksModelCatalog,
  fireworksProviderOptions,
  fireworksLanguageModelDefinitions,
  type FireworksModelIds,
  fireworksStabilityModelCatalog,
} from './fireworks-model-catalog';

/** Looks up endpoint-specific metadata for a catalog model. */
export function fireworksModelCapabilities(
  modelId: FireworksModelIds[keyof FireworksModelIds] | (string & {}),
) {
  const definitions = fireworksLanguageModelDefinitions;
  const endpoints: readonly string[] = Object.prototype.hasOwnProperty.call(
    definitions,
    modelId,
  )
    ? definitions[modelId as keyof typeof definitions].endpoints
    : [];
  const model = getModelCapabilities({
    provider: 'fireworks',
    modelId,
    catalog: { ...fireworksModelCatalog, ...fireworksStabilityModelCatalog },
    providerOptions: fireworksProviderOptions,
    endpoints: {
      language:
        endpoints.length === 0
          ? (['chat'] as const)
          : (endpoints.filter(
              endpoint => endpoint === 'chat' || endpoint === 'completion',
            ) as ('chat' | 'completion')[]),
    },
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
