import type { ModelProviderOptionsInput } from '@ai-sdk/provider';

/**
 * Augmentation registry for packages (such as `ai`) to resolve a default
 * provider's string model ID to its typed model for `providerOptions`.
 */
export interface DefaultLanguageModelProviderOptionsRegistry<MODEL> {
  readonly '~model'?: MODEL;
}

type ResolveModelForOptions<MODEL> = [keyof RegisteredProviderModels] extends [
  never,
]
  ? string extends MODEL
    ? MODEL
    : DefaultLanguageModelProviderOptionsRegistry<MODEL> extends {
          readonly model: infer RESOLVED;
        }
      ? RESOLVED
      : MODEL
  : MODEL;

export type LanguageModelProviderOptionsInput<MODEL, OPTIONS> =
  ModelProviderOptionsInput<ResolveModelForOptions<MODEL>, OPTIONS>;
