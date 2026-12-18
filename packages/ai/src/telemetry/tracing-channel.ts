export const AI_SDK_TELEMETRY_TRACING_CHANNEL = 'ai:telemetry';

export type TelemetryTracingEventType =
  | 'generateText'
  | 'streamText'
  | 'step'
  | 'languageModelCall'
  | 'executeTool'
  | 'embed'
  | 'embedMany'
  | 'rerank'
  | 'generateSpeech'
  | 'transcribe'
  | 'streamTranscribe'
  | 'experimental_startBatch'
  | 'experimental_getBatchStatus'
  | 'experimental_getBatchResults'
  | 'experimental_cancelBatch'
  | 'experimental_listBatches'
  | 'experimental_decide'
  | 'experimental_extract';

export type TelemetryTracingChannelMessage<EVENT = unknown> = {
  readonly type: TelemetryTracingEventType;
  readonly event: EVENT;
};
