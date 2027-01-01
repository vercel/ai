import {
  createDefaultGatewayModelConfig,
  getDefaultGatewayOr,
} from '../gateway-context';
import type { GatewayProvider } from '../gateway-provider';
import { GatewayImageModel } from '../gateway-image-model';

export function getGatewayImageFallback(): GatewayProvider {
  return getDefaultGatewayOr({
    imageModel: modelId =>
      new GatewayImageModel(modelId, createDefaultGatewayModelConfig()),
  });
}
