import { getModelCapabilities } from '@ai-sdk/provider-utils';
import {
  amazonBedrockModelCatalog,
  amazonBedrockAnthropicModelCatalog,
  amazonBedrockMantleModelCatalog,
  amazonBedrockProviderOptions,
  type AmazonBedrockModelIds,
} from './amazon-bedrock-model-catalog';

/** Looks up Converse, Messages, Mantle, and non-language catalog metadata. */
export function amazonBedrockModelCapabilities(
  modelId: AmazonBedrockModelIds[keyof AmazonBedrockModelIds] | (string & {}),
) {
  const converse = getModelCapabilities({
    provider: 'amazon-bedrock',
    modelId,
    catalog: amazonBedrockModelCatalog,
    providerOptions: amazonBedrockProviderOptions,
    endpoints: { language: 'converse' },
  });
  const messages = getModelCapabilities({
    provider: 'amazon-bedrock',
    modelId,
    catalog: amazonBedrockAnthropicModelCatalog,
    endpoints: { language: 'messages' },
  });
  const mantle = getModelCapabilities({
    provider: 'amazon-bedrock',
    modelId,
    catalog: amazonBedrockMantleModelCatalog,
    endpoints: { language: 'chat' },
  });
  if (converse == null && messages == null && mantle == null) return undefined;
  const { endpoints: mantleEndpoints, ...mantleCapabilities } =
    mantle?.endpoints.chat?.capabilities ?? {};
  return {
    provider: 'amazon-bedrock' as const,
    modelId,
    endpoints: {
      ...converse?.endpoints,
      ...messages?.endpoints,
      ...(mantle == null
        ? {}
        : {
            chat: {
              operation: 'language' as const,
              capabilities: mantleCapabilities,
            },
            ...(mantleEndpoints?.responses
              ? {
                  responses: {
                    operation: 'language' as const,
                    capabilities: mantleCapabilities,
                  },
                }
              : {}),
          }),
    },
  };
}
