import { getModelCapabilities } from '@ai-sdk/provider-utils';
import {
  lumaModelCatalog,
  lumaProviderOptions,
  type LumaModelIds,
} from './luma-model-catalog';

/** Looks up endpoint-specific metadata for a catalog model. */
export function lumaModelCapabilities(
  modelId: LumaModelIds[keyof LumaModelIds] | (string & {}),
) {
  return getModelCapabilities({
    provider: 'luma',
    modelId,
    catalog: lumaModelCatalog,
    providerOptions: lumaProviderOptions,
  });
}
