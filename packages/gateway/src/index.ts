import type { GatewayDecisionModelId } from './gateway-decision-model-settings';
import type { DecisionFallbackCondition } from './gateway-provider-options';

export type { GatewayEmbeddingModelId } from './gateway-embedding-model-settings';
export type { GatewayDecisionModelId } from './gateway-decision-model-settings';
export type { GatewayExtractionModelId } from './gateway-extraction-model-settings';
export type { GatewayImageModelId } from './gateway-image-model-settings';
export { gatewayModelCapabilities } from './gateway-model-catalog';
export type { GatewayModelId } from './gateway-language-model-settings';
export {
  GATEWAY_AUTH_SUBPROTOCOL_PREFIX,
  GATEWAY_REALTIME_SUBPROTOCOL,
  GATEWAY_SPEECH_SUBPROTOCOL,
  GATEWAY_TEAM_SUBPROTOCOL_PREFIX,
  GATEWAY_TRANSCRIPTION_SUBPROTOCOL,
  getGatewayRealtimeAuthToken,
  getGatewayRealtimeProtocols,
  getGatewayRealtimeTeamIdOrSlug,
  getGatewaySpeechProtocols,
  getGatewayTranscriptionProtocols,
} from './gateway-realtime-auth';
export type {
  GatewayKnownLiveModelId,
  GatewayRealtimeModelId,
  GatewayRealtimeOptions,
} from './gateway-realtime-model-settings';
export type { GatewayRerankingModelId } from './gateway-reranking-model-settings';
export type { GatewaySpeechModelId } from './gateway-speech-model-settings';
export type { GatewayTranscriptionModelId } from './gateway-transcription-model-settings';
export type { GatewayVideoModelId } from './gateway-video-model-settings';
export type {
  GatewayLanguageModelEntry,
  GatewayLanguageModelSpecification,
} from './gateway-model-entry';
export type { GatewayCreditsResponse } from './gateway-fetch-metadata';
export type {
  GatewaySpendReportParams,
  GatewaySpendReportRow,
  GatewaySpendReportResponse,
} from './gateway-spend-report';
export type {
  GatewayGenerationInfoParams,
  GatewayGenerationInfo,
} from './gateway-generation-info';
export type { GatewayLanguageModelEntry as GatewayModelEntry } from './gateway-model-entry';
export {
  createGateway,
  /** @deprecated Use `createGateway` instead. */
  createGateway as createGatewayProvider,
  gateway,
} from './gateway-provider';
export type {
  GatewayProvider,
  GatewayProviderSettings,
  GatewayRealtimeFactory,
} from './gateway-provider';
export type {
  GatewayAsyncJobMetadata,
  GatewayProviderMetadata,
} from './gateway-provider-metadata';
export { verifyGatewayWebhook } from './gateway-webhook';
export type {
  GatewayBatchWebhookEvent,
  GatewayVideoWebhookEvent,
  GatewayWebhookError,
  GatewayWebhookEvent,
  VerifyGatewayWebhookOptions,
} from './gateway-webhook';
export type {
  DecisionFallbackCondition,
  GatewayModelFallback,
  GatewayProviderOptions,
  /** @deprecated Use `GatewayProviderOptions` instead. */
  GatewayProviderOptions as GatewayLanguageModelOptions,
} from './gateway-provider-options';
export {
  GatewayError,
  GatewayAccessPolicyDeniedError,
  GatewayAuthenticationError,
  GatewayFailedDependencyError,
  GatewayForbiddenError,
  GatewayInvalidRequestError,
  GatewayRateLimitError,
  GatewayModelNotFoundError,
  GatewayNotFoundError,
  GatewayInternalServerError,
  GatewayResponseError,
  GatewayWebhookVerificationError,
} from './errors';
export type { GatewayErrorResponse } from './errors';
export { VERSION } from './version';

/** @deprecated Use `GatewayDecisionModelId` instead. */
export type GatewayEvaluationModelId = GatewayDecisionModelId;
/** @deprecated Use `DecisionFallbackCondition` instead. */
export type EvaluationFallbackCondition<QUESTION_ID extends string = string> =
  DecisionFallbackCondition<QUESTION_ID>;
