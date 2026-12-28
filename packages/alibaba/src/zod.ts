import {
  array,
  boolean,
  enum as enumType,
  literal,
  looseObject,
  number,
  object,
  string,
} from 'zod/v4';

// Import individual Zod factories so bundlers can tree-shake the full `z`
// namespace, which also re-exports every locale. List only the factories
// this package uses: each one ends up in every consumer bundle.
export const z = {
  array,
  boolean,
  enum: enumType,
  literal,
  looseObject,
  number,
  object,
  string,
};

export type { infer as ZodInfer } from 'zod/v4';
