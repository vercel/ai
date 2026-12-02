import { getModelCapabilities } from '@ai-sdk/provider-utils';
import {
  scaleDownModelIds,
  type ScaleDownModelIds,
} from './scaledown-model-catalog';

type Operation = keyof typeof scaleDownModelIds;
const catalog: Record<
  string,
  { capabilities: Partial<Record<Operation, Record<string, never>>> }
> = {};
for (const [operation, ids] of Object.entries(scaleDownModelIds)) {
  for (const id of ids) {
    const entry = (catalog[id] ??= { capabilities: {} });
    // This inventory declares model IDs and operations, not feature support.
    entry.capabilities[operation as Operation] = {};
  }
}

/** Looks up declared model operations; undeclared capability details remain omitted. */
export function scaleDownModelCapabilities(
  modelId: ScaleDownModelIds[keyof ScaleDownModelIds] | (string & {}),
) {
  return getModelCapabilities({ provider: 'scaledown', modelId, catalog });
}
