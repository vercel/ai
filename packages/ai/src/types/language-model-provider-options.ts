import type { gateway, GatewayModelId } from '@ai-sdk/gateway';
import type { ModelProviderOptionsInput } from '@ai-sdk/provider';

// GatewayModelId also accepts arbitrary strings. Only the catalog literals
// identify a Gateway model when the caller doesn't pass a provider instance.
type KnownGatewayModelId = Extract<GatewayModelId, `${string}/${string}`>;

type ResolveModelForOptions<MODEL> = [keyof RegisteredProviderModels] extends [
  never,
]
  ? string extends MODEL
    ? MODEL
    : MODEL extends KnownGatewayModelId
      ? ReturnType<typeof gateway<MODEL>>
      : MODEL
  : MODEL;

export type LanguageModelProviderOptionsInput<MODEL, OPTIONS> =
  ModelProviderOptionsInput<ResolveModelForOptions<MODEL>, OPTIONS>;
