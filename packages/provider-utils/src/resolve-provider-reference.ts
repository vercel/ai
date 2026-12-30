import {
  NoSuchProviderReferenceError,
  type SharedV4ProviderReference,
} from '@ai-sdk/provider';
/**
 * Resolves a provider reference to the provider-specific identifier for the
 * given provider. Throws `NoSuchProviderReferenceError` if the provider is not
 * found in the reference mapping.
 */
export function resolveProviderReference({
  reference,
  provider,
}: {
  reference: SharedV4ProviderReference;
  provider: string;
}): string {
  // Only own properties count: plain bracket access would resolve provider
  // names like "toString" or "constructor" to Object.prototype members and
  // return them instead of throwing NoSuchProviderReferenceError.
  const id = Object.hasOwn(reference, provider)
    ? reference[provider]
    : undefined;
  if (id != null) {
    return id;
  }

  throw new NoSuchProviderReferenceError({
    provider,
    reference,
  });
}
