import { getModelCapabilities } from '@ai-sdk/provider-utils';
import {
  scaleDownModelIds,
  type ScaleDownModelIds,
} from './scaledown-model-catalog';

type Operation = keyof typeof scaleDownModelIds;

/** Looks up declared model operations; undeclared capability details remain omitted. */
export function scaleDownModelCapabilities(
  modelId: ScaleDownModelIds[keyof ScaleDownModelIds] | (string & {}),
) {
  const capabilities: Partial<Record<Operation, Record<string, never>>> = {};
  for (const [operation, ids] of Object.entries(scaleDownModelIds)) {
    if ((ids as readonly string[]).includes(modelId)) {
      capabilities[operation as Operation] = {};
    }
  }
  if (Object.keys(capabilities).length === 0) return;

  return getModelCapabilities({
    provider: 'scaledown',
    modelId,
    catalog: { [modelId]: { capabilities } },
  });
}
