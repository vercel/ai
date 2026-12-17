import type { JSONValue } from '@ai-sdk/core';
import { z, type ZodType } from '../util/classic-zod';

export type { JSONValue };

export const jsonValueSchema: ZodType<JSONValue> = z.lazy(() =>
  z.union([
    z.null(),
    z.string(),
    z.number(),
    z.boolean(),
    z.record(z.string(), jsonValueSchema.optional()),
    z.array(jsonValueSchema),
  ]),
);
