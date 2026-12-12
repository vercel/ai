import {
  any,
  boolean,
  enum as enumType,
  looseObject,
  number,
  object,
  string,
  union,
} from 'zod/v4';

// Import individual Zod factories so bundlers can tree-shake the full `z`
// namespace, which also re-exports every locale. List only the factories
// this package uses: each one ends up in every consumer bundle.
export const z = {
  any,
  boolean,
  enum: enumType,
  looseObject,
  number,
  object,
  string,
  union,
};

export type { infer as ZodInfer } from 'zod/v4';
