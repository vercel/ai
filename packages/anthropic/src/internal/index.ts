export { AnthropicFiles } from '../files/anthropic-files';
export {
  AnthropicLanguageModel,
  /** @deprecated Use `AnthropicLanguageModel` instead. */
  AnthropicLanguageModel as AnthropicMessagesLanguageModel,
  getModelCapabilities,
} from '../anthropic-language-model';
export { anthropicTools } from '../anthropic-tools';
export type {
  AnthropicLanguageModelOptions,
  AnthropicModelId,
  /** @deprecated Use `AnthropicModelId` instead. */
  AnthropicModelId as AnthropicMessagesModelId,
} from '../anthropic-language-model-options';
export type { AnthropicModelProviderOptions } from '../anthropic-provider-options';
export { prepareTools } from '../anthropic-prepare-tools';
export { sanitizeJsonSchema } from '../sanitize-json-schema';
export { supportsNativeStructuredOutputSchema } from '../supports-native-structured-output-schema';
export { AnthropicSkills } from '../skills/anthropic-skills';

export {
  anthropicModelCatalog,
  anthropicProviderOptions,
  getAnthropicLanguageModelEntry,
} from '../anthropic-model-catalog';
