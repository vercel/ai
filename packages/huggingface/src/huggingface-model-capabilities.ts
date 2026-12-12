import { getModelCapabilities } from '@ai-sdk/provider-utils';
import {
  huggingFaceModelCatalog,
  huggingFaceProviderOptions,
  type HuggingFaceModelIds,
} from './huggingface-model-catalog';

/** Looks up endpoint-specific metadata for a catalog model. */
export function huggingFaceModelCapabilities(
  modelId: HuggingFaceModelIds[keyof HuggingFaceModelIds] | (string & {}),
) {
  return getModelCapabilities({
    provider: 'huggingface',
    modelId,
    catalog: huggingFaceModelCatalog,
    providerOptions: huggingFaceProviderOptions,
    endpoints: { language: 'responses' },
  });
}
