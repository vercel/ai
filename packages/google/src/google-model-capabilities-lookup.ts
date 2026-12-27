import type { ModelCapabilities } from '@ai-sdk/provider';
import { getModelCapabilities } from '@ai-sdk/provider-utils';
import {
  getGoogleLanguageModelEntry,
  getGoogleInteractionsModelCapabilities,
  googleModelDefinitions,
  googleProviderOptions,
  type GoogleModelIds,
  type GoogleLanguageModelEntry,
} from './google-model-catalog';

type DeclaredCapabilities = {
  [Operation in keyof ModelCapabilities]?: Partial<
    NonNullable<ModelCapabilities[Operation]>
  >;
} & { language?: GoogleLanguageModelEntry['capabilities']['language'] };

/** Looks up all declared model operations; undeclared capability details remain omitted. */
export function googleModelCapabilities(
  modelId: GoogleModelIds[keyof GoogleModelIds] | (string & {}),
) {
  if (!Object.prototype.hasOwnProperty.call(googleModelDefinitions, modelId))
    return;
  const types: readonly string[] =
    googleModelDefinitions[modelId as keyof typeof googleModelDefinitions]
      .types;
  const language = types.includes('language')
    ? getGoogleLanguageModelEntry(modelId)
    : undefined;
  // The ID matrix also lists operations without capability declarations.
  const capabilities: DeclaredCapabilities = Object.fromEntries(
    types
      .filter(
        operation => operation !== 'interactions' && operation !== 'language',
      )
      .map(operation => [operation, {}]),
  );
  if (language != null) capabilities.language = language.capabilities.language;
  const model = getModelCapabilities({
    provider: 'google',
    modelId,
    catalog: {
      [modelId]: { capabilities, providerOptions: language?.providerOptions },
    },
    providerOptions: googleProviderOptions,
    endpoints: { language: 'generateContent' },
  });
  return {
    ...model,
    provider: 'google' as const,
    modelId,
    endpoints: {
      ...model?.endpoints,
      ...(types.includes('interactions')
        ? {
            interactions: {
              operation: 'language' as const,
              capabilities: getGoogleInteractionsModelCapabilities(modelId),
            },
          }
        : {}),
    },
  };
}
