import { getModelCapabilities } from '@ai-sdk/provider-utils';
import {
  typeSafeAiModelCatalog,
  typeSafeAiProviderOptions,
  type TypeSafeAiModelIds,
} from './typesafe-ai-model-catalog';

/** Looks up endpoint-specific metadata for a catalog model. */
export function typeSafeAiModelCapabilities(
  modelId: TypeSafeAiModelIds[keyof TypeSafeAiModelIds] | (string & {}),
) {
  return getModelCapabilities({
    provider: 'typesafe-ai',
    modelId,
    catalog: typeSafeAiModelCatalog,
    providerOptions: typeSafeAiProviderOptions,
  });
}
