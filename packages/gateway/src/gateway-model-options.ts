import type {
  JSONValue,
  NarrowByOptionConditions,
  NarrowProviderOptions,
  ResolveCatalogModelRow,
} from '@ai-sdk/provider';
import type {
  gatewayModelDefinitions,
  GatewayModelType,
} from './gateway-model-catalog';
import type { GatewayProviderOptions } from './gateway-provider-options';
import type { GatewayOptionKeys } from './gateway-provider-option-keys';
import type { GatewayUpstreamOptions } from './gateway-upstream-options';

// Keep the standalone GatewayProviderOptions open for service-owned fields.
// Only suggest these additional options on catalog models that support them.
type GatewayOptions = GatewayProviderOptions & {
  inferenceRegion?: string | Record<string, JSONValue>;
  safetyIdentifier?: string;
  speed?: 'fast';
  allowFallbackFromFast?: boolean;
  sessionAffinity?: boolean;
  sessionId?: string;
};

type ServingProvider<Row> = Row extends {
  readonly providers: readonly (infer P extends string)[];
}
  ? P
  : string;

type Tier<Row> = Row extends { readonly tiers: infer Tiers }
  ? Tiers[keyof Tiers]
  : never;

type RoutingOptions<Row, Keys extends string> = NarrowProviderOptions<
  {
    [K in Keys]?: K extends 'order' | 'only'
      ? readonly (ServingProvider<Row> | (string & {}))[]
      : GatewayOptions[K];
  },
  unknown,
  never,
  {
    serviceTier: 'flex+priority' extends Tier<Row>
      ? 'flex' | 'priority'
      : Extract<Tier<Row>, 'flex' | 'priority'>;
  }
>;

// A single namespace can be read by several adapters. Collect the value
// types from each adapter that defines this option.
type OptionValue<Schema, Key> = Schema extends unknown
  ? Key extends keyof Schema
    ? Schema[Key]
    : never
  : never;

type OptionsForKeys<Schema, Keys extends string> = {
  [K in Keys]?: [OptionValue<Schema, K>] extends [never]
    ? JSONValue
    : OptionValue<Schema, K>;
};

type OptionConditions<Row, NS> = Row extends {
  readonly overrides: infer Overrides;
}
  ? NS extends keyof Overrides
    ? Overrides[NS]
    : NS extends 'azure'
      ? Overrides extends { readonly openai: infer Options }
        ? Options
        : unknown
      : unknown
  : unknown;

type UpstreamOptions<
  TYPE extends GatewayModelType,
  NS,
  Keys extends string,
  Row,
> = NarrowProviderOptions<
  OptionsForKeys<
    NS extends keyof GatewayUpstreamOptions[TYPE]
      ? GatewayUpstreamOptions[TYPE][NS]
      : TYPE extends 'language'
        ? GatewayUpstreamOptions['language']['openaiCompatible']
        : never,
    Keys
  >,
  unknown,
  never,
  NarrowByOptionConditions<
    { providerOptions: OptionConditions<Row, NS> },
    {
      reasoningMode: {
        'Only standard mode.': 'standard';
        'Only pro mode.': 'pro';
      };
      reasoningContext: {
        'Only auto and current_turn.': 'auto' | 'current_turn';
      };
      promptCacheRetention: { 'Only 24h retention.': '24h' };
      textVerbosity: { 'Only medium verbosity.': 'medium' };
    }
  >
>;

type OptionsForRow<TYPE extends GatewayModelType, Row, Namespaces> = [
  Row,
] extends [never]
  ? { gateway?: GatewayProviderOptions }
  : {
      [NS in keyof Namespaces as Namespaces[NS] extends never
        ? never
        : NS]?: NS extends 'gateway'
        ? RoutingOptions<Row, Namespaces[NS] & string>
        : UpstreamOptions<TYPE, NS, Namespaces[NS] & string, Row>;
    };

/** Catalog-specific suggestions with the existing open fallback for unlisted IDs. */
export type GatewayModelOptions<
  TYPE extends GatewayModelType,
  MODEL_ID extends string,
> = string extends MODEL_ID
  ? { gateway?: GatewayProviderOptions }
  : MODEL_ID extends unknown
    ? OptionsForRow<
        TYPE,
        ResolveCatalogModelRow<
          (typeof gatewayModelDefinitions)[TYPE],
          MODEL_ID
        >,
        ResolveCatalogModelRow<GatewayOptionKeys, MODEL_ID>
      >
    : never;
