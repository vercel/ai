import type {
  GoogleDecisionFileOptions,
  GoogleDecisionModelOptions,
} from '@ai-sdk/google/internal';

// https://cloud.google.com/model-garden/pricing#gemini-decision-2-preview
export type GoogleVertexDecisionModelId = 'gemini-decision-2' | (string & {});

/** Call-level options for Gemini decision models on Vertex AI. */
export type GoogleVertexDecisionModelOptions = GoogleDecisionModelOptions;

/** Per-file options for Gemini decision model state on Vertex AI. */
export type GoogleVertexDecisionFileOptions = GoogleDecisionFileOptions;
