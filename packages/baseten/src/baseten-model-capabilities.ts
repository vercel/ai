import { getModelCapabilities } from '@ai-sdk/provider-utils';
import {
  basetenModelCatalog,
  basetenProviderOptions,
  type BasetenModelIds,
} from './baseten-model-catalog';

/** Looks up endpoint-specific metadata for a catalog model. */
export function basetenModelCapabilities(
  modelId: BasetenModelIds[keyof BasetenModelIds] | (string & {}),
) {
  return getModelCapabilities({
    provider: 'baseten',
    modelId,
    catalog: basetenModelCatalog,
    providerOptions: basetenProviderOptions,
    endpoints: { language: 'chat' },
  });
}
