import { openaiModelCapabilities } from '@ai-sdk/openai';
import { deepSeekModelCapabilities } from '@ai-sdk/deepseek';
import { getDeepSeekLanguageModelEntry } from '@ai-sdk/deepseek/internal';
import { getModelCapabilities } from '@ai-sdk/provider-utils';
import {
  azureDeepSeekEndpointOptions,
  azureModelCatalog,
  azureProviderOptions,
} from './azure-model-catalog';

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
  // Azure's OpenAI adapter does not expose the Decisions API.
  const { decision: _decision, ...openaiEndpoints } = openai?.endpoints ?? {};
  const deepseek = deepSeekModelCapabilities(modelId);
  if (azure == null && openai == null && deepseek == null) return;
  let azureDeepseek = deepseek?.endpoints.chat;
  if (azureDeepseek != null) {
    const { reasoning, sampling, structuredOutput } =
      getDeepSeekLanguageModelEntry(modelId, azureDeepSeekEndpointOptions)
        .capabilities.language;
    azureDeepseek = {
      ...azureDeepseek,
      capabilities: {
        ...azureDeepseek.capabilities,
        reasoning,
        sampling,
        structuredOutput,
      },
      ...(azureDeepseek.providerOptions == null
        ? {}
        : {
            providerOptions: {
              ...azureDeepseek.providerOptions,
              thinking: {
                ...azureDeepseek.providerOptions.thinking,
                support: reasoning.configurable
                  ? azureDeepseek.providerOptions.thinking.support
                  : false,
              },
              strictJsonSchema: {
                ...azureDeepseek.providerOptions.strictJsonSchema,
                support: structuredOutput.jsonSchema,
              },
            },
          }),
    };
  }
  return {
    provider: 'azure' as const,
    modelId,
    endpoints: {
      ...openaiEndpoints,
      ...(azureDeepseek == null ? {} : { deepseek: azureDeepseek }),
      ...azure?.endpoints,
    },
  };
}
