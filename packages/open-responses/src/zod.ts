import {
  any,
  array,
  boolean,
  enum as enumType,
  number,
  object,
  record,
  string,
} from 'zod/v4';

// Import individual Zod factories so bundlers can tree-shake the full `z`
// namespace, which also re-exports every locale. List only the factories
// this package uses: each one ends up in every consumer bundle.
export const z = {
  any,
  array,
  boolean,
  enum: enumType,
  number,
  object,
  record,
  string,
};
