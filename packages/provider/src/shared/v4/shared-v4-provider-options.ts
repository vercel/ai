import type { JSONObject, JSONValue } from '../../json-value/json-value';

/**
 * Additional provider-specific options.
 * Options are additional input to the provider.
 * They are passed through to the provider from the AI SDK
 * and enable provider-specific functionality
 * that can be fully encapsulated in the provider.
 *
 * This enables us to quickly ship provider-specific functionality
 * without affecting the core AI SDK.
 *
 * The outer record is keyed by the provider name, and the inner
 * record is keyed by the provider-specific metadata key.
 *
 * ```ts
 * {
 *   "anthropic": {
 *     "cacheControl": { "type": "ephemeral" }
 *   }
 * }
 * ```
 */
export type SharedV4ProviderOptions = Record<string, JSONObject>;

/**
 * Attaches model-specific provider options typing to a model without changing
 * its runtime shape or breaking assignability to the base model interface.
 *
 * Uses an optional structural property (`'~providerOptions'`) so it works
 * across package boundaries and multiple copies of `@ai-sdk/provider`.
 */
export type WithProviderOptions<
  MODEL,
  PROVIDER_OPTIONS extends Record<string, Record<string, unknown> | undefined>,
> = MODEL & {
  readonly '~providerOptions'?: PROVIDER_OPTIONS;
};

/**
 * Extracts the model-specific provider options type attached via
 * `WithProviderOptions`, falling back to `SharedV4ProviderOptions` for models
 * without typed provider options.
 */
export type InferModelProviderOptions<MODEL> = MODEL extends {
  readonly '~providerOptions'?: infer PROVIDER_OPTIONS;
}
  ? [NonNullable<PROVIDER_OPTIONS>] extends [never]
    ? SharedV4ProviderOptions
    : [unknown] extends [NonNullable<PROVIDER_OPTIONS>]
      ? SharedV4ProviderOptions
      : NonNullable<PROVIDER_OPTIONS> & {
          [providerName: string]: JSONObject | undefined;
        }
  : SharedV4ProviderOptions;

type ExtractProperty<INPUT, K extends PropertyKey> = INPUT extends {
  readonly [P in K]?: infer V;
}
  ? Exclude<V, undefined>
  : never;

type WidenTupleValue<
  OPTION extends readonly unknown[],
  INPUT extends readonly unknown[],
> = {
  readonly [K in keyof OPTION]: WidenOptionValue<
    OPTION[K],
    K extends keyof INPUT ? INPUT[K] : never
  >;
};

type WidenOptionValue<OPTION, INPUT> = 0 extends 1 & OPTION
  ? OPTION
  : [INPUT] extends [never]
    ? OPTION
    : INPUT extends unknown
      ? string extends INPUT
        ? Extract<OPTION, string> extends never
          ? OPTION
          : OPTION | string
        : INPUT extends readonly (infer INPUT_EL)[]
          ? OPTION extends readonly (infer OPTION_EL)[]
            ? readonly OPTION_EL[] extends Readonly<OPTION>
              ? readonly WidenOptionValue<OPTION_EL, INPUT_EL>[]
              : WidenTupleValue<OPTION, INPUT>
            : OPTION
          : INPUT extends Record<string, unknown>
            ? OPTION extends Record<string, unknown>
              ? OPTION extends readonly unknown[]
                ? OPTION
                : {
                    [K in keyof OPTION]: string extends K
                      ? OPTION[K]
                      : K extends keyof INPUT
                        ? WidenOptionValue<OPTION[K], INPUT[K]>
                        : OPTION[K];
                  }
              : OPTION
            : OPTION
      : never;

/**
 * Provider options constraint for model-calling functions. Suggests and
 * validates model-specific options while still accepting variables whose string
 * enum properties were already widened to `string`.
 */
export type ModelProviderOptionsInput<MODEL, OPTIONS> = {
  [K in keyof InferModelProviderOptions<NoInfer<MODEL>>]: string extends K
    ? InferModelProviderOptions<NoInfer<MODEL>>[K]
    : WidenOptionValue<
        InferModelProviderOptions<NoInfer<MODEL>>[K],
        ExtractProperty<NoInfer<OPTIONS>, K>
      >;
};

/** Extends provider options with an index signature for extension/unsupported keys. */
export type ExtensibleProviderOptions<OPTIONS> = OPTIONS & {
  [key: string]: JSONValue | undefined;
};

type StripDateSuffix<MODEL_ID extends string> =
  MODEL_ID extends `${infer PREFIX}-${infer REST}`
    ? REST extends `${number}-${number}-${number}`
      ? PREFIX
      : `${PREFIX}-${StripDateSuffix<REST>}`
    : MODEL_ID;

/** Resolves a model ID against a catalog map, stripping trailing `-YYYY-MM-DD` dates. */
export type ResolveCatalogModelRow<
  DEFINITIONS extends Record<string, unknown>,
  MODEL_ID extends string,
> = string extends MODEL_ID
  ? never
  : MODEL_ID extends keyof DEFINITIONS
    ? DEFINITIONS[MODEL_ID]
    : StripDateSuffix<MODEL_ID> extends keyof DEFINITIONS
      ? DEFINITIONS[StripDateSuffix<MODEL_ID>]
      : never;

declare const lessSuggestedValue: unique symbol;

export type ProviderOptionValueRule = string | { readonly exclude: string };

type NarrowStringValue<
  CURRENT extends string,
  ALLOWED extends string,
> = string extends CURRENT
  ? ALLOWED | (string & {})
  :
      | Extract<CURRENT, ALLOWED>
      | (Exclude<CURRENT, ALLOWED> & {
          readonly [lessSuggestedValue]?: never;
        });

type ResolveAllowed<CURRENT extends string, RULE> = RULE extends {
  readonly exclude: infer EXCLUDED extends string;
}
  ? Exclude<CURRENT, EXCLUDED>
  : RULE & string;

/** Narrows string, string enum, or string-array values while preserving nullability. */
export type NarrowProviderOptionValue<
  CURRENT,
  RULE extends ProviderOptionValueRule,
> = CURRENT extends readonly (infer ELEMENT extends string)[]
  ? readonly NarrowStringValue<ELEMENT, ResolveAllowed<ELEMENT, RULE>>[]
  : CURRENT extends string
    ? NarrowStringValue<CURRENT, ResolveAllowed<CURRENT, RULE>>
    : CURRENT;

/** Maps `row.providerOptions[key].condition` strings to value narrowing rules. */
export type NarrowByOptionConditions<
  ROW,
  MAP extends Record<string, Record<string, ProviderOptionValueRule>>,
> = {
  [KEY in keyof MAP]: ROW extends {
    readonly providerOptions: {
      readonly [K in KEY]: {
        readonly condition: infer CONDITION extends keyof MAP[KEY];
      };
    };
  }
    ? MAP[KEY][CONDITION]
    : string;
};

type FalseKeys<OBJ, KEYS extends PropertyKey> = {
  [K in KEYS & keyof OBJ]: OBJ[K] extends false ? K : never;
}[KEYS & keyof OBJ];

type UnsupportedRowOptionKeys<ROW, OPTIONS> =
  | FalseKeys<ROW, keyof OPTIONS>
  | (ROW extends { readonly providerOptions?: infer PROVIDER_OPTIONS }
      ? FalseKeys<NonNullable<PROVIDER_OPTIONS>, keyof OPTIONS>
      : never);

/**
 * Derives model-aware provider options from an endpoint schema and catalog row,
 * hiding unsupported keys (including `false` entries on the row or
 * `row.providerOptions`) and narrowing suggested values without breaking callers.
 */
export type NarrowProviderOptions<
  OPTIONS,
  ROW = unknown,
  UNSUPPORTED extends PropertyKey = never,
  NARROWED extends Partial<Record<PropertyKey, ProviderOptionValueRule>> = {},
> = ExtensibleProviderOptions<{
  [K in keyof OPTIONS as K extends
    | UNSUPPORTED
    | UnsupportedRowOptionKeys<ROW, OPTIONS>
    ? never
    : K]: K extends keyof NARROWED
    ? NarrowProviderOptionValue<OPTIONS[K], NonNullable<NARROWED[K]>>
    : OPTIONS[K];
}>;
