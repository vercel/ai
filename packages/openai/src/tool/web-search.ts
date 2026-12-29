import {
  createProviderExecutedToolFactory,
  lazySchema,
  zodSchema,
} from '@ai-sdk/provider-utils';
import { z } from 'zod/v4';

export const webSearchArgsSchema = lazySchema(() =>
  zodSchema(
    z.object({
      externalWebAccess: z.boolean().optional(),
      filters: z
        .object({
          allowedDomains: z.array(z.string()).optional(),
          blockedDomains: z.array(z.string()).optional(),
        })
        .optional(),
      imageSettings: z
        .object({
          caption: z.boolean().optional(),
          maxResults: z.number().int().min(1).optional(),
        })
        .optional(),
      searchContentTypes: z
        .array(z.enum(['text', 'image']))
        .min(1)
        .optional(),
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

const webSearchInputSchema = lazySchema(() => zodSchema(z.object({})));

export const webSearchOutputSchema = lazySchema(() =>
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
      results: z
        .array(
          z.discriminatedUnion('type', [
            z.object({
              type: z.literal('imageResult'),
              imageUrl: z.string(),
              sourceWebsiteUrl: z.string(),
              thumbnailUrl: z.string().optional(),
              caption: z.string().optional(),
              imageWidth: z.number().optional(),
              imageHeight: z.number().optional(),
              thumbnailWidth: z.number().optional(),
              thumbnailHeight: z.number().optional(),
            }),
            z.object({
              type: z.literal('textResult'),
              url: z.string().optional(),
              title: z.string().optional(),
              snippet: z.string().optional(),
            }),
          ]),
        )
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

export const webSearchToolFactory = createProviderExecutedToolFactory<
  {
    // Web search doesn't take input parameters - it's controlled by the prompt
  },
  {
    /**
     * An object describing the specific action taken in this web search call.
     * Includes details on how the model used the web (search, open_page, find_in_page).
     */
    action?:
      | {
          /**
           * Action type "search" - Performs a web search query.
           */
          type: 'search';

          /**
           * The search query.
           *
           * @deprecated Use `queries` instead.
           */
          query?: string;

          /**
           * The search queries the model used.
           */
          queries?: string[];
        }
      | {
          /**
           * Action type "openPage" - Opens a specific URL from search results.
           */
          type: 'openPage';

          /**
           * The URL opened by the model.
           */
          url?: string | null;
        }
      | {
          /**
           * Action type "findInPage": Searches for a pattern within a loaded page.
           */
          type: 'findInPage';

          /**
           * The URL of the page searched for the pattern.
           */
          url?: string | null;

          /**
           * The pattern or text to search for within the page.
           */
          pattern?: string | null;
        };

    /**
     * Results returned by the web search call when `web_search_call.results`
     * is included in the response (automatically included when
     * `searchContentTypes` contains `'image'`).
     */
    results?: Array<
      | {
          type: 'imageResult';

          /**
           * The canonical image URL for the result.
           */
          imageUrl: string;

          /**
           * The source website URL where the image was found.
           */
          sourceWebsiteUrl: string;

          /**
           * Optional thumbnail URL for the image result.
           */
          thumbnailUrl?: string;

          /**
           * Optional short caption or description for the image result.
           */
          caption?: string;

          /**
           * Indexed original image width in pixels, when available.
           */
          imageWidth?: number;

          /**
           * Indexed original image height in pixels, when available.
           */
          imageHeight?: number;

          /**
           * Indexed thumbnail width in pixels, when available.
           */
          thumbnailWidth?: number;

          /**
           * Indexed thumbnail height in pixels, when available.
           */
          thumbnailHeight?: number;
        }
      | {
          type: 'textResult';

          /**
           * The URL of the webpage result.
           */
          url?: string;

          /**
           * The title of the webpage result.
           */
          title?: string;

          /**
           * The snippet of the webpage result.
           */
          snippet?: string;
        }
    >;

    /**
     * Optional sources cited by the model for the web search call.
     */
    sources?: Array<
      { type: 'url'; url: string } | { type: 'api'; name: string }
    >;
  },
  {
    /**
     * Whether to use external web access for fetching live content.
     * - true: Fetch live web content (default)
     * - false: Use cached/indexed results
     */
    externalWebAccess?: boolean;

    /**
     * Filters for the search.
     */
    filters?: {
      /**
       * Allowed domains for the search.
       * If not provided, all domains are allowed.
       * Subdomains of the provided domains are allowed as well.
       * Omit the HTTP or HTTPS prefix. Maximum 100 domains.
       */
      allowedDomains?: string[];

      /**
       * Blocked domains for the search.
       * Subdomains of the provided domains are blocked as well.
       * Omit the HTTP or HTTPS prefix. Maximum 100 domains.
       */
      blockedDomains?: string[];
    };

    /**
     * Image-specific settings applied when searching for image results.
     */
    imageSettings?: {
      /**
       * Whether to include short captions or descriptions for image results
       * when available.
       */
      caption?: boolean;

      /**
       * Maximum number of image results to return (must be at least 1).
       */
      maxResults?: number;
    };

    /**
     * Content types to include in web search results.
     * Include `'image'` to return image results (automatically includes
     * `web_search_call.results` in the request). Add `'text'` alongside
     * `'image'` for supporting text results.
     */
    searchContentTypes?: Array<'text' | 'image'>;

    /**
     * Search context size to use for the web search.
     * - high: Most comprehensive context, highest cost, slower response
     * - medium: Balanced context, cost, and latency (default)
     * - low: Least context, lowest cost, fastest response
     */
    searchContextSize?: 'low' | 'medium' | 'high';

    /**
     * User location information to provide geographically relevant search results.
     */
    userLocation?: {
      /**
       * Type of location (always 'approximate')
       */
      type: 'approximate';
      /**
       * Two-letter ISO country code (e.g., 'US', 'GB')
       */
      country?: string;
      /**
       * City name (free text, e.g., 'Minneapolis')
       */
      city?: string;
      /**
       * Region name (free text, e.g., 'Minnesota')
       */
      region?: string;
      /**
       * IANA timezone (e.g., 'America/Chicago')
       */
      timezone?: string;
    };
  }
>({
  id: 'openai.web_search',
  inputSchema: webSearchInputSchema,
  outputSchema: webSearchOutputSchema,
});

export const webSearch = (
  args: Parameters<typeof webSearchToolFactory>[0] = {}, // default
) => webSearchToolFactory(args);
