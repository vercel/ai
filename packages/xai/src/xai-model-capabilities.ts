import { getModelCapabilities } from '@ai-sdk/provider-utils';
import {
  xaiModelCatalog,
  xaiProviderOptions,
  xaiVideoModelIds,
  type XaiModelIds,
} from './xai-model-catalog';

/** Looks up endpoint-specific metadata for a catalog model. */
export function xaiModelCapabilities(
  modelId: XaiModelIds[keyof XaiModelIds] | (string & {}),
) {
  return getModelCapabilities({
    provider: 'xai',
    modelId,
    catalog: {
      ...xaiModelCatalog,
      ...Object.fromEntries(
        xaiVideoModelIds.map(id => [id, { capabilities: { video: {} } }]),
      ),
    },
    providerOptions: xaiProviderOptions,
    endpoints: { language: 'responses' },
  });
}
