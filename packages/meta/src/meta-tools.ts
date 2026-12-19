import { webSearch } from '@ai-sdk/openai/internal';

export const metaTools: {
  /**
   * Grounds responses in web search results with citations.
   * Supported by the reasoning models on the Responses API.
   */
  webSearch: typeof webSearch;
} = {
  webSearch,
};
