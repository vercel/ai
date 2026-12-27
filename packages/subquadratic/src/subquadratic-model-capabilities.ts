import { getModelCapabilities } from '@ai-sdk/provider-utils';
import {
  subquadraticModelCatalog,
  subquadraticProviderOptions,
  type SubquadraticModelIds,
} from './subquadratic-model-catalog';

/** Looks up endpoint-specific metadata for a catalog model. */
export function subquadraticModelCapabilities(
  modelId: SubquadraticModelIds[keyof SubquadraticModelIds] | (string & {}),
) {
  return getModelCapabilities({
    provider: 'subquadratic',
    modelId,
    catalog: subquadraticModelCatalog,
    providerOptions: subquadraticProviderOptions,
    endpoints: { language: 'chat' },
  });
}
