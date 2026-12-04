import { getModelCapabilities } from '@ai-sdk/provider-utils';
import {
  liquidModelCatalog,
  type LiquidModelIds,
} from './liquid-model-catalog';

/** Looks up endpoint-specific metadata for a catalog model. */
export function liquidModelCapabilities(
  modelId: LiquidModelIds[keyof LiquidModelIds] | (string & {}),
) {
  return getModelCapabilities({
    provider: 'liquid',
    modelId,
    catalog: liquidModelCatalog,
  });
}
