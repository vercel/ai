import type { OpenAIModelIds } from '../openai-model-catalog';

export type OpenAISpeechTranslationModelId =
  | OpenAIModelIds['speechTranslation']
  | (string & {});

export type OpenAISpeechTranslationModelOptions = Record<string, never>;
