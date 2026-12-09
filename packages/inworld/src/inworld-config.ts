import type { FetchFunction } from '@ai-sdk/provider-utils';

export type InworldConfig = {
  provider: string;
  baseURL: string;
  headers?: () => Record<string, string | undefined>;
  fetch?: FetchFunction;
};
