import { getModelCapabilities } from '@ai-sdk/provider-utils';
import {
  assemblyaiModelCatalog,
  assemblyaiProviderOptions,
  type AssemblyAIModelIds,
} from './assemblyai-model-catalog';

/** Looks up endpoint-specific metadata for a catalog model. */
export function assemblyaiModelCapabilities(
  modelId: AssemblyAIModelIds[keyof AssemblyAIModelIds] | (string & {}),
) {
  return getModelCapabilities({
    provider: 'assemblyai',
    modelId,
    catalog: assemblyaiModelCatalog,
    providerOptions: assemblyaiProviderOptions,
  });
}
