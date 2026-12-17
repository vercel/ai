import {
  experimental_streamLanguageModelCall as coreStreamLanguageModelCall,
  type LanguageModelStreamPart,
} from '@ai-sdk/core';
import { withLanguageModelDefaults } from './resolve-model';
import { withToolSchemas } from './adapt-zod-schema';

export type { LanguageModelStreamPart };

export const streamLanguageModelCall: typeof coreStreamLanguageModelCall =
  options =>
    coreStreamLanguageModelCall(
      withToolSchemas(withLanguageModelDefaults(options)),
    );
