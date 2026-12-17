import type { ProviderMetadata } from '@ai-sdk/core';
import { z, type ZodType } from '../util/classic-zod';
import { jsonValueSchema } from './json-value';

export type { ProviderMetadata };

export const providerMetadataSchema: ZodType<ProviderMetadata> = z.record(
  z.string(),
  z.record(z.string(), jsonValueSchema.optional()),
);
