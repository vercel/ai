import {
  createDefaultGatewayModelConfig,
  getDefaultGatewayOr,
} from '../gateway-context';
import type { GatewayProvider } from '../gateway-provider';
import { GatewayDecisionModel } from '../gateway-decision-model';

function createDecisionModel(modelId: string) {
  return new GatewayDecisionModel(modelId, createDefaultGatewayModelConfig());
}

export function getGatewayDecisionFallback(): GatewayProvider {
  return getDefaultGatewayOr({
    decisionModel: createDecisionModel,
    evaluationModel: createDecisionModel,
  });
}
