import {
  createDefaultGatewayModelConfig,
  getDefaultGatewayOr,
} from '../gateway-context';
import type { GatewayProvider } from '../gateway-provider';
import { GatewayRerankingModel } from '../gateway-reranking-model';

export function getGatewayRerankingFallback(): GatewayProvider {
  return getDefaultGatewayOr({
    rerankingModel: modelId =>
      new GatewayRerankingModel(modelId, createDefaultGatewayModelConfig()),
  });
}
