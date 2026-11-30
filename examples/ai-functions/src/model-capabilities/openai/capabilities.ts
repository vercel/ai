import type { OpenAIProvider } from '@ai-sdk/openai';
import type { WebSocketConstructor } from '@ai-sdk/provider-utils';
import type { LanguageModel } from 'ai';
import { embeddingCapabilityChecks } from './capabilities/embedding';
import { imageCapabilityChecks } from './capabilities/image';
import { languageCapabilityChecks } from './capabilities/language';
import { realtimeCapabilityChecks } from './capabilities/realtime';
import { speechCapabilityChecks } from './capabilities/speech';
import { speechTranslationCapabilityChecks } from './capabilities/speech-translation';
import { transcriptionCapabilityChecks } from './capabilities/transcription';

export type CheckResult = {
  requestChecks: Record<string, boolean>;
  behaviorChecks: Record<string, boolean>;
  observation: unknown;
  /**
   * Warnings returned by SDK results that do not pass through the language
   * model middleware (embedding, image, transcription, speech, translation).
   */
  warnings?: unknown[];
};

/** What the runner hands every case for one catalog model. */
export type AuditContext = {
  modelId: string;
  /** OpenAI provider whose HTTP bodies and WebSocket frames are recorded. */
  openai: OpenAIProvider;
  /** `openai.responses(modelId)`; also records model output and SDK warnings. */
  responsesModel: LanguageModel;
  /** `openai.chat(modelId)`; also records model output and SDK warnings. */
  chatModel: LanguageModel;
  /** Recorded `ws` constructor for realtime cases that open their own socket. */
  webSocket: WebSocketConstructor;
  /** Bodies of the HTTP requests this case sent so far, in order. */
  requests: unknown[];
  /** JSON frames this case sent over WebSockets so far, audio labelled. */
  sentFrames: unknown[];
};

export type CapabilityCase = {
  expected: string;
  sources: string[];
  requires?: string[];
  note?: string;
  manual?: boolean;
  run: (
    context: AuditContext,
    record: (event: unknown) => Promise<void>,
  ) => Promise<CheckResult>;
};

// Read a catalog field, then a named case. Its run function is the exact SDK
// code executed. No request factories, shared settings, or primitive dispatch.
// The catalog has one section per operation; each file below owns one section.
export const capabilityChecks = {
  ...languageCapabilityChecks,
  ...embeddingCapabilityChecks,
  ...imageCapabilityChecks,
  ...transcriptionCapabilityChecks,
  ...speechTranslationCapabilityChecks,
  ...speechCapabilityChecks,
  ...realtimeCapabilityChecks,
} satisfies Record<string, Record<string, CapabilityCase>>;
