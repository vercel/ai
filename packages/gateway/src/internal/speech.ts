import {
  createDefaultGatewayModelConfig,
  getDefaultGatewayOr,
} from '../gateway-context';
import type { GatewayProvider } from '../gateway-provider';
import { GatewaySpeechModel } from '../gateway-speech-model';

export function getGatewaySpeechFallback(): GatewayProvider {
  return getDefaultGatewayOr({
    speechModel: modelId =>
      new GatewaySpeechModel(modelId, {
        ...createDefaultGatewayModelConfig(),
        webSocket: undefined,
      }),
  });
}
