import {
  lazySchema,
  zodSchema,
  type InferSchema,
} from '@ai-sdk/provider-utils';
import { z } from 'zod/v4';
import type { CohereModelIds } from './cohere-model-catalog';

export type CohereEmbeddingModelId =
  | CohereModelIds['embedding']
  | (string & {});

// https://docs.cohere.com/reference/embed#request.body.inputs
const cohereEmbeddingContentPartSchema = () =>
  z.union([
    z.object({ type: z.literal('text'), text: z.string() }),
    z.object({
      type: z.literal('image_url'),
      image_url: z.object({
        /**
         * The image as a base64 data URI.
         */
        url: z.string(),
      }),
    }),
  ]);

export const cohereEmbeddingModelOptions = lazySchema(() =>
  zodSchema(
    z.object({
      /**
       * The format of the returned embedding. Defaults to `float`.
       * Non-float formats require Embed v3.0 or newer.
       * Binary formats contain packed bytes, not individual vector dimensions.
       */
      embeddingType: z
        .enum(['float', 'int8', 'uint8', 'binary', 'ubinary'])
        .optional(),

      /**
       * Specifies the type of input passed to the model. Default is `search_query`.
       *
       * - "search_document": Used for embeddings stored in a vector database for search use-cases.
       * - "search_query": Used for embeddings of search queries run against a vector DB to find relevant documents.
       * - "classification": Used for embeddings passed through a text classifier.
       * - "clustering": Used for embeddings run through a clustering algorithm.
       * - "image": Used for image embeddings. Embed v3.0 models require it for images.
       */
      inputType: z
        .enum([
          'search_document',
          'search_query',
          'classification',
          'clustering',
          'image',
        ])
        .optional(),

      /**
       * Specifies how the API will handle inputs longer than the maximum token length.
       * Default is `END`.
       *
       * - "NONE": If selected, when the input exceeds the maximum input token length will return an error.
       * - "START": Will discard the start of the input until the remaining input is exactly the maximum input token length for the model.
       * - "END": Will discard the end of the input until the remaining input is exactly the maximum input token length for the model.
       */
      truncate: z.enum(['NONE', 'START', 'END']).optional(),

      /**
       * The number of dimensions of the output embedding.
       * Only available for `embed-v4.0` and newer models.
       *
       * Embed v4.0 supports `256`, `512`, `1024`, and `1536` (default).
       * Embed v5.0 Pro and Fast also support `768` and `2048` (default).
       */
      outputDimension: z
        .union([
          z.literal(256),
          z.literal(512),
          z.literal(768),
          z.literal(1024),
          z.literal(1536),
          z.literal(2048),
        ])
        .optional(),

      /**
       * Per-value content parts for embedding images and mixed text and image
       * inputs. Each entry corresponds to the embedding value at the same
       * index. Its parts are sent after the text of the value. Use an empty
       * string as the value for an input without text, and `null` for entries
       * that are text only.
       *
       * The array length must match the number of values being embedded. In
       * the case of a single embedding, the array length must be 1.
       *
       * Images have to be base64 data URIs. Image embeddings require Embed
       * v3.0 or newer.
       */
      content: z
        .array(z.array(cohereEmbeddingContentPartSchema()).min(1).nullable())
        .optional(),
    }),
  ),
);

export type CohereEmbeddingModelOptions = InferSchema<
  typeof cohereEmbeddingModelOptions
>;
