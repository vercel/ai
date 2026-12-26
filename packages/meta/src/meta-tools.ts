import {
  createProviderExecutedToolFactory,
  lazySchema,
  zodSchema,
} from '@ai-sdk/provider-utils';
import { z } from 'zod/v4';

export const metaWebSearchArgsSchema = lazySchema(() =>
  zodSchema(
    z.object({
      searchContextSize: z.enum(['low', 'medium', 'high']).optional(),
      userLocation: z
        .object({
          type: z.literal('approximate'),
          country: z.string().optional(),
          city: z.string().optional(),
          region: z.string().optional(),
          timezone: z.string().optional(),
        })
        .optional(),
    }),
  ),
);

const metaWebSearchInputSchema = lazySchema(() => zodSchema(z.object({})));

export const metaWebSearchOutputSchema = lazySchema(() =>
  zodSchema(
    z.object({
      action: z
        .discriminatedUnion('type', [
          z.object({
            type: z.literal('search'),
            query: z.string().optional(),
            queries: z.array(z.string()).optional(),
          }),
          z.object({
            type: z.literal('openPage'),
            url: z.string().nullish(),
          }),
          z.object({
            type: z.literal('findInPage'),
            url: z.string().nullish(),
            pattern: z.string().nullish(),
          }),
        ])
        .optional(),
      sources: z
        .array(
          z.discriminatedUnion('type', [
            z.object({ type: z.literal('url'), url: z.string() }),
            z.object({ type: z.literal('api'), name: z.string() }),
          ]),
        )
        .optional(),
    }),
  ),
);

export type MetaWebSearchArgs = {
  /**
   * Controls how much retrieved content reaches the model.
   * - `low`: Minimal context, fastest responses, lowest token usage.
   * - `medium`: Balanced context (default).
   * - `high`: Maximum context for complex queries.
   */
  searchContextSize?: 'low' | 'medium' | 'high';

  /**
   * Approximate end-user location to localize search results.
   */
  userLocation?: {
    type: 'approximate';
    country?: string;
    city?: string;
    region?: string;
    timezone?: string;
  };
};

export type MetaWebSearchOutput = {
  action?:
    | {
        type: 'search';
        query?: string;
        queries?: string[];
      }
    | {
        type: 'openPage';
        url?: string | null;
      }
    | {
        type: 'findInPage';
        url?: string | null;
        pattern?: string | null;
      };
  sources?: Array<{ type: 'url'; url: string } | { type: 'api'; name: string }>;
};

const metaWebSearchToolFactory = createProviderExecutedToolFactory<
  Record<string, never>,
  MetaWebSearchOutput,
  MetaWebSearchArgs
>({
  id: 'meta.web_search',
  inputSchema: metaWebSearchInputSchema,
  outputSchema: metaWebSearchOutputSchema,
});

export const metaWebSearch = (
  args: Parameters<typeof metaWebSearchToolFactory>[0] = {},
) => metaWebSearchToolFactory(args);

export const metaTools: {
  /**
   * Grounds responses in web search results with citations.
   * Supported by the reasoning models on the Responses API.
   */
  webSearch: typeof metaWebSearch;
} = {
  webSearch: metaWebSearch,
};
