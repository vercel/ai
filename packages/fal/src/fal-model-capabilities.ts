import { getModelCapabilities } from '@ai-sdk/provider-utils';
import {
  falModelCatalog,
  falProviderOptions,
  type FalModelIds,
} from './fal-model-catalog';

/** Looks up endpoint-specific metadata for a catalog model. */
export function falModelCapabilities(
  modelId: FalModelIds[keyof FalModelIds] | (string & {}),
) {
  return getModelCapabilities({
    provider: 'fal',
    modelId,
    catalog: falModelCatalog,
    providerOptions: falProviderOptions,
  });
}
