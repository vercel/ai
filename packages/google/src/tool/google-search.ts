import {
  createProviderExecutedToolFactory,
  lazySchema,
  zodSchema,
} from '@ai-sdk/provider-utils';
import { z } from 'zod/v4';

// https://ai.google.dev/gemini-api/docs/google-search
// https://ai.google.dev/api/generate-content#GroundingSupport
// https://cloud.google.com/vertex-ai/generative-ai/docs/grounding/grounding-with-google-search

export const googleSearchToolArgsBaseSchema = () =>
  z.looseObject({
    searchTypes: z
      .object({
        webSearch: z.object({}).optional(),
        imageSearch: z.object({}).optional(),
      })
      .optional(),

    timeRangeFilter: z
      .object({
        startTime: z.string(),
        endTime: z.string(),
      })
      .optional(),
  });

export type GoogleSearchToolArgs = z.infer<
  ReturnType<typeof googleSearchToolArgsBaseSchema>
>;

export const googleSearch = createProviderExecutedToolFactory<
  {
    queries?: Array<string>;
  },
  {},
  GoogleSearchToolArgs
>({
  id: 'google.google_search',
  inputSchema: lazySchema(() =>
    zodSchema(
      z.looseObject({
        queries: z.array(z.string()).optional(),
      }),
    ),
  ),
  outputSchema: lazySchema(() => zodSchema(z.object({}))),
});
