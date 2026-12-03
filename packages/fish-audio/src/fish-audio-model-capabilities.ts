import { getModelCapabilities } from '@ai-sdk/provider-utils';
import {
  fishAudioModelCatalog,
  fishAudioProviderOptions,
  type FishAudioModelIds,
} from './fish-audio-model-catalog';

/** Looks up endpoint-specific metadata for a catalog model. */
export function fishAudioModelCapabilities(
  modelId: FishAudioModelIds[keyof FishAudioModelIds] | (string & {}),
) {
  return getModelCapabilities({
    provider: 'fish-audio',
    modelId,
    catalog: fishAudioModelCatalog,
    providerOptions: fishAudioProviderOptions,
  });
}
