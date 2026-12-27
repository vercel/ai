import type { FetchFunction, Resolvable } from '@ai-sdk/provider-utils';

export type InworldConfig = {
  provider: string;
  baseURL: string;
  headers?: Resolvable<Record<string, string | undefined>>;
  fetch?: FetchFunction;
};
