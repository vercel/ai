import {
  any,
  array,
  boolean,
  enum as enumType,
  literal,
  looseObject,
  number,
  object,
  record,
  string,
  union,
  unknown,
} from 'zod/v4';

// Import individual Zod factories so bundlers can tree-shake the full `z`
// namespace, which also re-exports every locale. List only the factories
// this package uses: each one ends up in every consumer bundle.
export const z = {
  any,
  array,
  boolean,
  enum: enumType,
  literal,
  looseObject,
  number,
  object,
  record,
  string,
  union,
  unknown,
};

export type { infer as ZodInfer, ZodType } from 'zod/v4';
export type { $ZodType } from 'zod/v4/core';
