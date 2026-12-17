import { generateObject as coreGenerateObject } from '@ai-sdk/core';
import { withLanguageModelDefaults } from './resolve-model';
import { adaptSchema } from './adapt-zod-schema';

export const generateObject: typeof coreGenerateObject = options => {
  const optionsWithDefaults = withLanguageModelDefaults(options);
  return coreGenerateObject(
    'schema' in optionsWithDefaults && optionsWithDefaults.schema != null
      ? {
          ...optionsWithDefaults,
          schema: adaptSchema(optionsWithDefaults.schema),
        }
      : optionsWithDefaults,
  );
};
