import { getModelCapabilities } from '@ai-sdk/provider-utils';
import { gatewayModelIds, type GatewayModelIds } from './gateway-model-catalog';

type Operation = keyof typeof gatewayModelIds;
const catalog: Record<
  string,
  { capabilities: Partial<Record<Operation, Record<string, never>>> }
> = {};
for (const [operation, ids] of Object.entries(gatewayModelIds)) {
  for (const id of ids) {
    const entry = (catalog[id] ??= { capabilities: {} });
    // This inventory declares model IDs and operations, not feature support.
    entry.capabilities[operation as Operation] = {};
  }
}

/** Looks up declared model operations; undeclared capability details remain omitted. */
export function gatewayModelCapabilities(
  modelId: GatewayModelIds[keyof GatewayModelIds] | (string & {}),
) {
  return getModelCapabilities({ provider: 'gateway', modelId, catalog });
}
