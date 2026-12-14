import { getProviderOptions } from '@ai-sdk/provider-utils';

export function getProviderOptionsWithOpenAIFallback<OPTIONS>(
  providerOptions: Record<string, unknown> | undefined,
  provider: string,
): OPTIONS | undefined {
  return (
    getProviderOptions<OPTIONS>(providerOptions, provider) ??
    getProviderOptions<OPTIONS>(providerOptions, 'openai')
  );
}
