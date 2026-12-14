export function getProviderOptions<OPTIONS>(
  providerOptions: Record<string, unknown> | undefined,
  provider: string,
): OPTIONS | undefined {
  return (providerOptions?.[provider] ?? undefined) as OPTIONS | undefined;
}
