import {
  experimental_streamLanguageModelCall as coreStreamLanguageModelCall,
  type LanguageModelStreamPart,
} from '@ai-sdk/core';
import { withLanguageModelDefaults } from './resolve-model';

export type { LanguageModelStreamPart };

export const streamLanguageModelCall: typeof coreStreamLanguageModelCall =
  options => coreStreamLanguageModelCall(withLanguageModelDefaults(options));
