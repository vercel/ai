import {
  generateText as coreGenerateText,
  type GenerateTextInclude,
} from '@ai-sdk/core';
import { withLanguageModelDefaults } from './resolve-model';
import { withToolSchemas } from './adapt-zod-schema';

export type { GenerateTextInclude };

export const generateText: typeof coreGenerateText = options =>
  coreGenerateText(withToolSchemas(withLanguageModelDefaults(options)));
