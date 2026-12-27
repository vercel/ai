// Public message schemas retain classic Zod factories and fluent methods.
// Keep their dependencies classic as well, including nested schema fields.
export {
  array,
  boolean,
  custom,
  discriminatedUnion,
  instanceof,
  lazy,
  literal,
  null,
  number,
  object,
  record,
  string,
  union,
  unknown,
} from 'zod/v4';
