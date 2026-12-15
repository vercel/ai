import { getModelCapabilities } from '@ai-sdk/provider-utils';
import {
  alibabaModelCatalog,
  alibabaProviderOptions,
  type AlibabaModelIds,
} from './alibaba-model-catalog';

/** Looks up endpoint-specific metadata for a catalog model. */
export function alibabaModelCapabilities(
  modelId: AlibabaModelIds[keyof AlibabaModelIds] | (string & {}),
) {
  return getModelCapabilities({
    provider: 'alibaba',
    modelId,
    catalog: alibabaModelCatalog,
    providerOptions: alibabaProviderOptions,
    endpoints: { language: 'chat' },
  });
}
