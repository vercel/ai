import { streamObject as coreStreamObject } from '@ai-sdk/core';
import { withLanguageModelDefaults } from './resolve-model';

export const streamObject: typeof coreStreamObject = options =>
  coreStreamObject(withLanguageModelDefaults(options));
