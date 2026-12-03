import { getModelCapabilities } from '@ai-sdk/provider-utils';
import {
  gmicloudModelCatalog,
  gmicloudProviderOptions,
  type GmicloudModelIds,
} from './gmicloud-model-catalog';

/** Looks up endpoint-specific metadata for a catalog model. */
export function gmicloudModelCapabilities(
  modelId: GmicloudModelIds[keyof GmicloudModelIds] | (string & {}),
) {
  return getModelCapabilities({
    provider: 'gmicloud',
    modelId,
    catalog: gmicloudModelCatalog,
    providerOptions: gmicloudProviderOptions,
    endpoints: { language: 'chat' },
  });
}
