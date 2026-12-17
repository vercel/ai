import type { SharedV4ProviderMetadata } from '@ai-sdk/provider';

/**
 * Additional provider-specific metadata that is returned from the provider.
 *
 * This is needed to enable provider-specific functionality that can be
 * fully encapsulated in the provider.
 */
export type ProviderMetadata = SharedV4ProviderMetadata;
