import { getModelCapabilities } from '@ai-sdk/provider-utils';
import {
  deepgramModelCatalog,
  deepgramProviderOptions,
  type DeepgramModelIds,
} from './deepgram-model-catalog';

/** Looks up endpoint-specific metadata for a catalog model. */
export function deepgramModelCapabilities(
  modelId: DeepgramModelIds[keyof DeepgramModelIds] | (string & {}),
) {
  return getModelCapabilities({
    provider: 'deepgram',
    modelId,
    catalog: deepgramModelCatalog,
    providerOptions: deepgramProviderOptions,
  });
}
