import type { JSONValue as OriginalJSONValue } from '@ai-sdk/provider';
import { z, type ZodType } from '../util/classic-zod';

export const jsonValueSchema: ZodType<JSONValue> = /* @__PURE__ */ (() =>
  z.lazy(() =>
    z.union([
      z.null(),
      z.string(),
      z.number(),
      z.boolean(),
      z.record(z.string(), jsonValueSchema.optional()),
      z.array(jsonValueSchema),
    ]),
  ))();

export type JSONValue = OriginalJSONValue;
