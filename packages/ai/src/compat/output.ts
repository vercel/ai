import {
  Output as CoreOutput,
  type OutputInterface as Output,
} from '@ai-sdk/core';
import type { FlexibleSchema } from '@ai-sdk/provider-utils';
import { adaptSchema } from './adapt-zod-schema';

export type { Output };

export {
  outputChoice as choice,
  outputJson as json,
  outputText as text,
} from '@ai-sdk/core/internal';

export const object: typeof CoreOutput.object = (({
  schema,
  ...rest
}: {
  schema: FlexibleSchema;
  name?: string;
  description?: string;
}) =>
  CoreOutput.object({
    ...rest,
    schema: adaptSchema(schema),
  })) as typeof CoreOutput.object;

export const array: typeof CoreOutput.array = (({
  element,
  ...rest
}: {
  element: FlexibleSchema;
  minItems?: number;
  maxItems?: number;
  name?: string;
  description?: string;
}) =>
  CoreOutput.array({
    ...rest,
    element: adaptSchema(element),
  })) as typeof CoreOutput.array;
