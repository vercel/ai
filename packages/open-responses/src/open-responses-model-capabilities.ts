import { getModelCapabilities } from '@ai-sdk/provider-utils';
import {
  openResponsesModelCatalog,
  openResponsesProviderOptions,
} from './open-responses-model-catalog';

/** Looks up endpoint-specific metadata for a catalog model. */
export function openResponsesModelCapabilities(modelId: string) {
  return getModelCapabilities({
    provider: 'open-responses',
    modelId,
    catalog: openResponsesModelCatalog,
    providerOptions: openResponsesProviderOptions,
    endpoints: { language: 'responses' },
  });
}
