import type { GoogleVertexModelIds } from '../google-vertex-model-catalog';

// https://docs.cloud.google.com/gemini/platform/models/partner-models/openai
export type GoogleVertexOpenAIModelId =
  | GoogleVertexModelIds['openai']
  | (string & {});
