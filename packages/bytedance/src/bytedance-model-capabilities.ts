import { getModelCapabilities } from '@ai-sdk/provider-utils';
import {
  byteDanceModelCatalog,
  byteDanceProviderOptions,
  type ByteDanceModelIds,
} from './bytedance-model-catalog';

/** Looks up endpoint-specific metadata for a catalog model. */
export function byteDanceModelCapabilities(
  modelId: ByteDanceModelIds[keyof ByteDanceModelIds] | (string & {}),
) {
  return getModelCapabilities({
    provider: 'bytedance',
    modelId,
    catalog: byteDanceModelCatalog,
    providerOptions: byteDanceProviderOptions,
  });
}
