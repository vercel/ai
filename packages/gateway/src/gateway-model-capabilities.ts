import { getModelCapabilities } from '@ai-sdk/provider-utils';
import { gatewayModelIds, type GatewayModelIds } from './gateway-model-catalog';

type Operation = keyof typeof gatewayModelIds;

/** Looks up declared model operations; undeclared capability details remain omitted. */
export function gatewayModelCapabilities(
  modelId: GatewayModelIds[keyof GatewayModelIds] | (string & {}),
) {
  const capabilities: Partial<Record<Operation, Record<string, never>>> = {};
  for (const [operation, ids] of Object.entries(gatewayModelIds)) {
    if ((ids as readonly string[]).includes(modelId)) {
      capabilities[operation as Operation] = {};
    }
  }
  if (Object.keys(capabilities).length === 0) return;

  return getModelCapabilities({
    provider: 'gateway',
    modelId,
    catalog: { [modelId]: { capabilities } },
  });
}
