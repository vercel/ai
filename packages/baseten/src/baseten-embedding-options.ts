import { z, type ZodInfer } from './zod';

// https://www.baseten.co/library/tag/embedding/
// Pass in the model URL directly, we won't be using the model ID

export type BasetenEmbeddingModelId = string & {};

export const basetenEmbeddingModelOptions = z.object({});

export type BasetenEmbeddingModelOptions = ZodInfer<
  typeof basetenEmbeddingModelOptions
>;
