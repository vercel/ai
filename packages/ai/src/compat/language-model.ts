import type { gateway, GatewayModelId } from '@ai-sdk/gateway';

// GatewayModelId also accepts arbitrary strings. Only the catalog literals
// identify a Gateway model when the caller doesn't pass a provider instance.
type KnownGatewayModelId = Extract<GatewayModelId, `${string}/${string}`>;

declare module '@ai-sdk/core' {
  interface DefaultProviderModelTypes {
    languageModelId: GatewayModelId;
  }

  interface DefaultLanguageModelProviderOptionsRegistry<MODEL> {
    readonly model: MODEL extends KnownGatewayModelId
      ? ReturnType<typeof gateway<MODEL>>
      : MODEL;
  }
}

export type {
  CallWarning,
  CallWarningRegistry,
  FinishReason,
  GlobalProviderModelId,
  LanguageModel,
  ToolChoice,
} from '@ai-sdk/core';
