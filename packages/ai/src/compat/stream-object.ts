import {
  streamObject as coreStreamObject,
  type StreamObjectOnFinishCallback,
} from '@ai-sdk/core';
import { withLanguageModelDefaults } from './resolve-model';
import { adaptSchema } from './adapt-zod-schema';

export type { StreamObjectOnFinishCallback };

export const streamObject: typeof coreStreamObject = options => {
  const optionsWithDefaults = withLanguageModelDefaults(options);
  return coreStreamObject(
    'schema' in optionsWithDefaults && optionsWithDefaults.schema != null
      ? {
          ...optionsWithDefaults,
          schema: adaptSchema(optionsWithDefaults.schema),
        }
      : optionsWithDefaults,
  );
};
