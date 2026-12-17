import type {
  ModelCapabilities,
  ModelCapability,
  ModelProviderOptions,
  ProviderOptionDefinition,
  ProviderOptionDefinitions,
} from '@ai-sdk/provider';

type CatalogEntry = {
  readonly capabilities: object;
  readonly providerOptions?: ModelProviderOptions;
};

type EndpointNames = Readonly<Record<string, string | readonly string[]>>;

type EndpointName<Operation, Names> = Operation extends keyof Names
  ? Names[Operation] extends readonly string[]
    ? Names[Operation][number]
    : Names[Operation] & string
  : Operation & string;

type KeysOfUnion<Value> = Value extends unknown ? keyof Value : never;
type ValueOfUnion<Value, Key> = Value extends unknown
  ? Key extends keyof Value
    ? Value[Key]
    : never
  : never;

type CatalogCapabilities<Entry extends CatalogEntry> = [
  KeysOfUnion<Entry['capabilities']>,
] extends [never]
  ? {
      [Operation in keyof ModelCapabilities]?: Partial<
        NonNullable<ModelCapabilities[Operation]>
      >;
    }
  : Entry['capabilities'];

export type ModelCapabilitiesResult<
  Provider,
  Entry extends CatalogEntry,
  Options,
  Names,
> = {
  provider: Provider;
  modelId: string;
  endpoints: {
    [Operation in KeysOfUnion<CatalogCapabilities<Entry>> as EndpointName<
      Operation,
      Names
    >]?: {
      operation: Operation;
      capabilities: NonNullable<
        ValueOfUnion<CatalogCapabilities<Entry>, Operation>
      >;
      providerOptions?: Operation extends keyof Options
        ? {
            [Option in keyof Options[Operation]]: ProviderOptionDefinition & {
              support: ModelCapability;
            };
          }
        : never;
    };
  };
};

/** Projects a provider's catalog into public metadata without request defaults. */
export function getModelCapabilities<
  const Provider extends string,
  Entry extends CatalogEntry,
  Options extends ProviderOptionDefinitions = {},
  const Names extends EndpointNames = {},
>({
  provider,
  modelId,
  catalog,
  providerOptions,
  endpoints: names,
}: {
  provider: Provider;
  modelId: string;
  catalog: Readonly<Record<string, Entry | undefined>>;
  providerOptions?: Options;
  endpoints?: Names;
}): ModelCapabilitiesResult<Provider, Entry, Options, Names> | undefined {
  const entry = Object.prototype.hasOwnProperty.call(catalog, modelId)
    ? catalog[modelId]
    : Object.prototype.hasOwnProperty.call(catalog, '*')
      ? catalog['*']
      : undefined;
  if (entry == null) return undefined;

  const definitions: ProviderOptionDefinitions = providerOptions ?? {};
  const endpointNames: EndpointNames = names ?? {};
  const endpoints: Record<string, unknown> = {};
  const capabilitiesByOperation = entry.capabilities as Record<
    string,
    object | undefined
  >;
  const operations = new Set([
    ...Object.keys(entry.capabilities),
    ...Object.keys(entry.providerOptions ?? {}),
  ]);
  for (const operation of operations) {
    const capabilities = capabilitiesByOperation[operation] ?? {};
    const section = operation as keyof ModelCapabilities;
    const options = definitions[section];
    const metadata = {
      operation,
      capabilities,
      ...(options == null
        ? {}
        : {
            providerOptions: Object.fromEntries(
              Object.entries(options).map(([name, definition]) => [
                name,
                {
                  ...definition,
                  support:
                    entry.providerOptions?.[section]?.[name] ?? 'unknown',
                },
              ]),
            ),
          }),
    };
    const mapped = endpointNames[section] ?? operation;
    for (const endpoint of typeof mapped === 'string' ? [mapped] : mapped) {
      endpoints[endpoint] = metadata;
    }
  }

  return { provider, modelId, endpoints } as ModelCapabilitiesResult<
    Provider,
    Entry,
    Options,
    Names
  >;
}
