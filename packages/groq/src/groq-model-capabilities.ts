import { getModelCapabilities } from '@ai-sdk/provider-utils';
import {
  groqModelCatalog,
  groqProviderOptions,
  type GroqModelIds,
} from './groq-model-catalog';

/** Looks up endpoint-specific metadata for a catalog model. */
export function groqModelCapabilities(
  modelId: GroqModelIds[keyof GroqModelIds] | (string & {}),
) {
  return getModelCapabilities({
    provider: 'groq',
    modelId,
    catalog: groqModelCatalog,
    providerOptions: groqProviderOptions,
    endpoints: { language: 'chat' },
  });
}
