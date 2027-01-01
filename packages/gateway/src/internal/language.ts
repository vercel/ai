import {
  createDefaultGatewayModelConfig,
  getDefaultGatewayOr,
} from '../gateway-context';
import type { GatewayProvider } from '../gateway-provider';
import { GatewayLanguageModel } from '../gateway-language-model';

export function getGatewayLanguageFallback(): GatewayProvider {
  return getDefaultGatewayOr({
    languageModel: modelId =>
      new GatewayLanguageModel(modelId, createDefaultGatewayModelConfig()),
  });
}
