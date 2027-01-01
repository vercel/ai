import {
  createDefaultGatewayModelConfig,
  getDefaultGatewayOr,
} from '../gateway-context';
import type { GatewayProvider } from '../gateway-provider';
import { GatewayBatch } from '../gateway-batch';

export function getGatewayBatchFallback(): GatewayProvider {
  return getDefaultGatewayOr({
    experimental_batch: () =>
      new GatewayBatch({
        ...createDefaultGatewayModelConfig(),
        maxLineBytes: undefined,
      }),
  });
}
