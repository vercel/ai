import { generateText as coreGenerateText } from '@ai-sdk/core';
import { withLanguageModelDefaults } from './resolve-model';

export const generateText: typeof coreGenerateText = options =>
  coreGenerateText(withLanguageModelDefaults(options));
