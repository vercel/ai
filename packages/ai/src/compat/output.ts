import {
  Output as CoreOutput,
  type OutputInterface as Output,
} from '@ai-sdk/core';
import { asSchema } from '@ai-sdk/provider-utils';

export type { Output };

export {
  outputChoice as choice,
  outputJson as json,
  outputText as text,
} from '@ai-sdk/core/internal';

export const object: typeof CoreOutput.object = <T>({
  schema,
  ...options
}: Parameters<typeof CoreOutput.object<T>>[0]) =>
  CoreOutput.object({ ...options, schema: () => asSchema(schema) });

export const array: typeof CoreOutput.array = <T>({
  element,
  ...options
}: Parameters<typeof CoreOutput.array<T>>[0]) =>
  CoreOutput.array({ ...options, element: () => asSchema(element) });
