import {
  createDefaultGatewayModelConfig,
  getDefaultGatewayOr,
} from '../gateway-context';
import type { GatewayProvider } from '../gateway-provider';
import { GatewayTranscriptionModel } from '../gateway-transcription-model';

export function getGatewayTranscriptionFallback(): GatewayProvider {
  return getDefaultGatewayOr({
    transcriptionModel: modelId =>
      new GatewayTranscriptionModel(modelId, {
        ...createDefaultGatewayModelConfig(),
        webSocket: undefined,
      }),
  });
}
