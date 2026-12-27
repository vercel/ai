import {
  any,
  array,
  boolean,
  discriminatedUnion,
  enum as enumType,
  json,
  literal,
  looseObject,
  number,
  object,
  record,
  string,
  tuple,
  union,
  unknown,
  url,
} from 'zod/v4';

// Import individual Zod factories so bundlers can tree-shake the full `z`
// namespace, which also re-exports every locale. List only the factories
// this package uses: each one ends up in every consumer bundle.
export const z = {
  any,
  array,
  boolean,
  discriminatedUnion,
  enum: enumType,
  json,
  literal,
  looseObject,
  number,
  object,
  record,
  string,
  tuple,
  union,
  unknown,
  url,
};

export type { infer as ZodInfer } from 'zod/v4';
