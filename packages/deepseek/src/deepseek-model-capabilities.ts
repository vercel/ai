import { getModelCapabilities } from '@ai-sdk/provider-utils';
import {
  deepseekModelCatalog,
  deepseekProviderOptions,
  deepseekModelDefinitions,
  type DeepSeekModelIds,
} from './deepseek-model-catalog';

/** Looks up endpoint-specific metadata for a catalog model. */
export function deepSeekModelCapabilities(
  modelId: DeepSeekModelIds[keyof DeepSeekModelIds] | (string & {}),
) {
  const model = getModelCapabilities({
    provider: 'deepseek',
    modelId,
    catalog: deepseekModelCatalog,
    providerOptions: deepseekProviderOptions,
    endpoints: { language: 'chat' },
  });
  const chat = model?.endpoints.chat;
  if (model == null || chat == null) return model;
  const { endpoints: _policies, ...capabilities } = chat.capabilities;
  const endpoints: readonly string[] =
    deepseekModelDefinitions[modelId as keyof typeof deepseekModelDefinitions]
      .endpoints;
  return {
    ...model,
    endpoints: {
      chat: { ...chat, capabilities },
      ...(endpoints.includes('responses')
        ? {
            responses: {
              operation: 'language' as const,
              capabilities: {
                ...capabilities,
                structuredOutput: { jsonSchema: 'unknown' as const },
              },
            },
          }
        : {}),
    },
  };
}
