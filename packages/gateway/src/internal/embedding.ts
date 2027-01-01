import {
  createDefaultGatewayModelConfig,
  getDefaultGatewayOr,
} from '../gateway-context';
import type { GatewayProvider } from '../gateway-provider';
import { GatewayEmbeddingModel } from '../gateway-embedding-model';

export function getGatewayEmbeddingFallback(): GatewayProvider {
  return getDefaultGatewayOr({
    embeddingModel: modelId =>
      new GatewayEmbeddingModel(modelId, createDefaultGatewayModelConfig()),
  });
}
