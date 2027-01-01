import {
  createDefaultGatewayModelConfig,
  getDefaultGatewayOr,
} from '../gateway-context';
import type { GatewayProvider } from '../gateway-provider';
import { GatewayExtractionModel } from '../gateway-extraction-model';

export function getGatewayExtractionFallback(): GatewayProvider {
  return getDefaultGatewayOr({
    extractionModel: modelId =>
      new GatewayExtractionModel(modelId, createDefaultGatewayModelConfig()),
  });
}
