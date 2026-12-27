import { getModelCapabilities } from '@ai-sdk/provider-utils';
import {
  mistralModelCatalog,
  mistralProviderOptions,
  type MistralModelIds,
} from './mistral-model-catalog';

/** Looks up endpoint-specific metadata for a catalog model. */
export function mistralModelCapabilities(
  modelId: MistralModelIds[keyof MistralModelIds] | (string & {}),
) {
  const metadata = getModelCapabilities({
    provider: 'mistral',
    modelId,
    catalog: mistralModelCatalog,
    providerOptions: mistralProviderOptions,
    endpoints: { language: 'chat' },
  });
  const model =
    metadata == null
      ? undefined
      : {
          ...metadata,
          availability: mistralModelCatalog[modelId].availability,
        };
  const chat = model?.endpoints.chat;
  if (model == null || chat == null) return model;
  const { endpoints, ...capabilities } = chat.capabilities;
  return {
    ...model,
    endpoints: {
      ...model.endpoints,
      chat: { ...chat, capabilities },
      conversation: {
        operation: 'language' as const,
        capabilities: { ...capabilities, ...endpoints.conversation },
      },
    },
  };
}
