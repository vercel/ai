import { getModelCapabilities } from '@ai-sdk/provider-utils';
import {
  tencentModelCatalog,
  tencentProviderOptions,
  type TencentModelIds,
} from './tencent-model-catalog';

/** Looks up endpoint-specific metadata for a catalog model. */
export function tencentModelCapabilities(
  modelId: TencentModelIds[keyof TencentModelIds] | (string & {}),
) {
  return getModelCapabilities({
    provider: 'tencent',
    modelId,
    catalog: tencentModelCatalog,
    providerOptions: tencentProviderOptions,
    endpoints: { language: 'chat' },
  });
}
