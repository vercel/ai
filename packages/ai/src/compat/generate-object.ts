import { generateObject as coreGenerateObject } from '@ai-sdk/core';
import { withLanguageModelDefaults } from './resolve-model';

export const generateObject: typeof coreGenerateObject = options =>
  coreGenerateObject(withLanguageModelDefaults(options));
