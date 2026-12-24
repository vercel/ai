import { getModelCapabilities } from '@ai-sdk/provider-utils';
import {
  quiveraiModelCatalog,
  quiveraiProviderOptions,
  type QuiverAIModelIds,
} from './quiverai-model-catalog';

/** Looks up endpoint-specific metadata for a catalog model. */
export function quiveraiModelCapabilities(
  modelId: QuiverAIModelIds[keyof QuiverAIModelIds] | (string & {}),
) {
  return getModelCapabilities({
    provider: 'quiverai',
    modelId,
    catalog: quiveraiModelCatalog,
    providerOptions: quiveraiProviderOptions,
    endpoints: { language: 'responses' },
  });
}
