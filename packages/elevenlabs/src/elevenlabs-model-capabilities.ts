import { getModelCapabilities } from '@ai-sdk/provider-utils';
import {
  elevenLabsModelCatalog,
  elevenLabsProviderOptions,
  type ElevenLabsModelIds,
} from './elevenlabs-model-catalog';

/** Looks up endpoint-specific metadata for a catalog model. */
export function elevenLabsModelCapabilities(
  modelId: ElevenLabsModelIds[keyof ElevenLabsModelIds] | (string & {}),
) {
  return getModelCapabilities({
    provider: 'elevenlabs',
    modelId,
    catalog: elevenLabsModelCatalog,
    providerOptions: elevenLabsProviderOptions,
  });
}
