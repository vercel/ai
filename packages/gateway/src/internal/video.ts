import {
  createDefaultGatewayModelConfig,
  getDefaultGatewayOr,
} from '../gateway-context';
import type { GatewayProvider } from '../gateway-provider';
import { GatewayVideoModel } from '../gateway-video-model';

export function getGatewayVideoFallback(): GatewayProvider {
  return getDefaultGatewayOr({
    videoModel: modelId =>
      new GatewayVideoModel(modelId, createDefaultGatewayModelConfig()),
  });
}
