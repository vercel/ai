import { getModelCapabilities } from '@ai-sdk/provider-utils';
import {
  googleVertexModelCatalog,
  googleVertexAnthropicModelCatalog,
  googleVertexMaasModelCatalog,
  googleVertexXaiModelCatalog,
  googleVertexProviderOptions,
  type GoogleVertexModelIds,
} from './google-vertex-model-catalog';

/** Looks up Gemini and partner model catalog metadata on Vertex AI. */
export function googleVertexModelCapabilities(
  modelId: GoogleVertexModelIds[keyof GoogleVertexModelIds] | (string & {}),
) {
  const google = getModelCapabilities({
    provider: 'google-vertex',
    modelId,
    catalog: googleVertexModelCatalog,
    providerOptions: googleVertexProviderOptions,
    endpoints: { language: 'generateContent' },
  });
  const anthropic = getModelCapabilities({
    provider: 'google-vertex',
    modelId,
    catalog: googleVertexAnthropicModelCatalog,
    endpoints: { language: 'messages' },
  });
  const partners = getModelCapabilities({
    provider: 'google-vertex',
    modelId,
    catalog: {
      ...googleVertexMaasModelCatalog,
      ...googleVertexXaiModelCatalog,
    },
    endpoints: { language: 'chat' },
  });
  if (google == null && anthropic == null && partners == null) return undefined;
  return {
    provider: 'google-vertex' as const,
    modelId,
    endpoints: {
      ...google?.endpoints,
      ...anthropic?.endpoints,
      ...partners?.endpoints,
    },
  };
}
