import { openaiModelCapabilities } from '@ai-sdk/openai';
import { deepSeekModelCapabilities } from '@ai-sdk/deepseek';
import { getModelCapabilities } from '@ai-sdk/provider-utils';
import { azureModelCatalog, azureProviderOptions } from './azure-model-catalog';

/** Looks up backing model IDs; custom deployment names have no catalog metadata. */
export function azureModelCapabilities(
  modelId:
    | keyof typeof azureModelCatalog
    | Parameters<typeof openaiModelCapabilities>[0]
    | Parameters<typeof deepSeekModelCapabilities>[0],
) {
  const azure = getModelCapabilities({
    provider: 'azure',
    modelId: modelId.toLowerCase(),
    catalog: azureModelCatalog,
    providerOptions: azureProviderOptions,
  });
  const openai = openaiModelCapabilities(modelId);
  const deepseek = deepSeekModelCapabilities(modelId);
  if (azure == null && openai == null && deepseek == null) return undefined;
  return {
    provider: 'azure' as const,
    modelId,
    endpoints: {
      ...openai?.endpoints,
      ...(deepseek?.endpoints.chat == null
        ? {}
        : { deepseek: deepseek.endpoints.chat }),
      ...azure?.endpoints,
    },
  };
}
