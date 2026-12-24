import { expectTypeOf, it } from 'vitest';
import type {
  gatewayModelDefinitions,
  GatewayModelRowSpec,
  GatewayModelType,
} from './gateway-model-catalog';
import type {
  GatewayModelOptions,
  GatewayModelOptionsForRows,
} from './gateway-model-options';
import type { GatewayProviderOptions } from './gateway-provider-options';
import { gateway, type GatewayKnownLiveModelId } from './index';

// Rows for the models these tests name. A model resolves from its catalog row
// while it is listed and from the row pinned here once it has been removed, so
// retiring a model cannot break type-checking.
const pinnedRows = {
  language: {
    'anthropic/claude-opus-5.5': {
      providers: ['anthropic', 'bedrock', 'claudeaws', 'vertex'],
      reasoning: true,
      fast: true,
      autoCache: 'anthropic',
      bedrockAnthropic: true,
      vertexAnthropic: true,
    },
    'anthropic/claude-sonnet-4.6': {
      providers: ['anthropic', 'bedrock', 'claudeaws', 'vertex'],
      reasoning: true,
      autoCache: 'anthropic',
      bedrockAnthropic: true,
      vertexAnthropic: true,
      overrides: { anthropic: { speed: false } },
    },
    'anthropic/claude-opus-5.5-batch': {
      providers: ['anthropic'],
      variant: 'batch',
      reasoning: true,
      autoCache: 'anthropic',
    },
    'openai/gpt-6-astra': {
      providers: ['azure', 'bedrock', 'openai'],
      reasoning: true,
      fast: true,
      tiers: { openai: 'flex+priority' },
      bedrockMantle: true,
      overrides: { openai: { logprobs: false, reasoningEffortUpdate: true } },
    },
    'google/gemini-2.5-flash': {
      providers: ['vertex'],
      reasoning: true,
      tiers: { vertex: 'flex+priority' },
    },
    'openai/gpt-4.1': {
      providers: ['azure', 'openai'],
      reasoning: false,
      fast: true,
      tiers: { openai: 'priority' },
    },
    'openai/gpt-5-nano': {
      providers: ['azure', 'openai'],
      reasoning: true,
      tiers: { openai: 'flex' },
    },
  },
  embedding: {
    'openai/text-embedding-ada-002': {
      providers: ['azure', 'openai'],
      overrides: { openai: { dimensions: false } },
    },
  },
  image: { 'openai/gpt-image-2': { providers: ['openai'] } },
  video: { 'spacexai/grok-imagine-video': { providers: ['xai'] } },
  decision: { 'typesafe-ai/jev': { providers: ['typesafe-ai'] } },
  extraction: { 'scaledown/extract-1': { providers: ['scaledown'] } },
  reranking: {
    'cohere/rerank-v4-fast': {
      providers: ['cohere'],
      overrides: { cohere: { relevantSpans: false } },
    },
  },
  speech: {
    'openai/tts-1': {
      providers: ['openai'],
      overrides: { openai: { instructions: false } },
    },
  },
  transcription: {
    'openai/whisper-1': {
      providers: ['openai'],
      overrides: { openai: { streaming: false } },
    },
  },
  realtime: {
    'openai/gpt-live-1.1': { providers: ['openai'], openaiLive: true },
    'openai/gpt-live-1.2': { providers: ['openai'], openaiLive: true },
  },
} as const satisfies Record<
  GatewayModelType,
  Readonly<Record<string, GatewayModelRowSpec>>
>;

type Catalog = typeof gatewayModelDefinitions;
type ModelOptions<
  TYPE extends GatewayModelType,
  MODEL_ID extends string,
> = GatewayModelOptionsForRows<
  TYPE,
  Omit<(typeof pinnedRows)[TYPE], keyof Catalog[TYPE]> & Catalog[TYPE],
  MODEL_ID
>;

type KnownKeys<T> = keyof {
  [K in keyof T as string extends K ? never : K]: T[K];
};
type Options<
  TYPE extends GatewayModelType,
  MODEL_ID extends string,
  NS extends string = 'gateway',
> = KnownKeys<
  NonNullable<(ModelOptions<TYPE, MODEL_ID> & Record<string, unknown>)[NS]>
>;

// Any one listed, non-router model ID of a type, or an unlisted ID when the type
// has none. Which member is picked does not matter: the factory test only needs
// a model whose options resolve from its own type.
type UnionToIntersection<U> = (
  U extends unknown ? (member: U) => void : never
) extends (member: infer I) => void
  ? I
  : never;
type LastOf<U> =
  UnionToIntersection<U extends unknown ? () => U : never> extends () => infer L
    ? L
    : never;
type ListedIds<TYPE extends GatewayModelType> = {
  [ID in keyof Catalog[TYPE]]: Catalog[TYPE][ID] extends { router: true }
    ? never
    : ID;
}[keyof Catalog[TYPE]] &
  string;
type ListedId<TYPE extends GatewayModelType> = [ListedIds<TYPE>] extends [never]
  ? 'unlisted/model'
  : LastOf<ListedIds<TYPE>>;
type FactoryOptions<FACTORY extends (...args: never[]) => unknown> =
  NonNullable<
    ReturnType<FACTORY> extends { readonly '~providerOptions'?: infer O }
      ? O
      : never
  >;

it('resolves each factory against its own model type', () => {
  type Language = ListedId<'language'>;
  expectTypeOf<FactoryOptions<typeof gateway<Language>>>().toEqualTypeOf<
    GatewayModelOptions<'language', Language>
  >();
  expectTypeOf<FactoryOptions<typeof gateway.chat<Language>>>().toEqualTypeOf<
    GatewayModelOptions<'language', Language>
  >();
  expectTypeOf<
    FactoryOptions<typeof gateway.languageModel<Language>>
  >().toEqualTypeOf<GatewayModelOptions<'language', Language>>();
  expectTypeOf<
    FactoryOptions<typeof gateway.embeddingModel<ListedId<'embedding'>>>
  >().toEqualTypeOf<GatewayModelOptions<'embedding', ListedId<'embedding'>>>();
  expectTypeOf<
    FactoryOptions<typeof gateway.imageModel<ListedId<'image'>>>
  >().toEqualTypeOf<GatewayModelOptions<'image', ListedId<'image'>>>();
  expectTypeOf<
    FactoryOptions<typeof gateway.video<ListedId<'video'>>>
  >().toEqualTypeOf<GatewayModelOptions<'video', ListedId<'video'>>>();
  expectTypeOf<
    FactoryOptions<typeof gateway.decision<ListedId<'decision'>>>
  >().toEqualTypeOf<GatewayModelOptions<'decision', ListedId<'decision'>>>();
  expectTypeOf<
    FactoryOptions<typeof gateway.extractionModel<ListedId<'extraction'>>>
  >().toEqualTypeOf<
    GatewayModelOptions<'extraction', ListedId<'extraction'>>
  >();
  expectTypeOf<
    FactoryOptions<typeof gateway.reranking<ListedId<'reranking'>>>
  >().toEqualTypeOf<GatewayModelOptions<'reranking', ListedId<'reranking'>>>();
  expectTypeOf<
    FactoryOptions<typeof gateway.experimental_speech<ListedId<'speech'>>>
  >().toEqualTypeOf<GatewayModelOptions<'speech', ListedId<'speech'>>>();
  expectTypeOf<
    FactoryOptions<
      typeof gateway.experimental_transcription<ListedId<'transcription'>>
    >
  >().toEqualTypeOf<
    GatewayModelOptions<'transcription', ListedId<'transcription'>>
  >();
  // Calls, not instantiation expressions: one realtime overload only accepts
  // Live model IDs, and Live model IDs select it.
  const realtime = gateway.experimental_realtime('' as ListedId<'realtime'>);
  expectTypeOf<
    NonNullable<(typeof realtime)['~providerOptions']>
  >().toEqualTypeOf<GatewayModelOptions<'realtime', ListedId<'realtime'>>>();
  const live = gateway.experimental_realtime('' as GatewayKnownLiveModelId);
  expectTypeOf<NonNullable<(typeof live)['~providerOptions']>>().toEqualTypeOf<
    GatewayModelOptions<'realtime', GatewayKnownLiveModelId>
  >();
});

it('keeps the open gateway options for router models', () => {
  type Rows = {
    'creator/router': {
      readonly providers: readonly [];
      readonly router: true;
    };
    'creator/model': { readonly providers: readonly [] };
  };
  expectTypeOf<
    GatewayModelOptionsForRows<'language', Rows, 'creator/router'>
  >().toEqualTypeOf<{ gateway?: GatewayProviderOptions }>();
  expectTypeOf<
    GatewayModelOptionsForRows<'language', Rows, 'creator/model'>
  >().not.toEqualTypeOf<{ gateway?: GatewayProviderOptions }>();
});

it('suggests the gateway and upstream options of the selected model', () => {
  type Opus = 'anthropic/claude-opus-5.5';
  type Sonnet = 'anthropic/claude-sonnet-4.6';
  type Batch = 'anthropic/claude-opus-5.5-batch';
  expectTypeOf<'speed' | 'caching' | 'allowFallbackFromFast'>().toExtend<
    Options<'language', Opus>
  >();
  expectTypeOf<'speed'>().not.toExtend<Options<'language', Sonnet>>();
  expectTypeOf<'speed'>().toExtend<Options<'language', Opus, 'anthropic'>>();
  expectTypeOf<'speed'>().not.toExtend<
    Options<'language', Sonnet, 'anthropic'>
  >();
  expectTypeOf<'idempotencyKey'>().not.toExtend<Options<'language', Opus>>();
  expectTypeOf<'idempotencyKey'>().toExtend<Options<'language', Batch>>();
  expectTypeOf<
    Extract<
      Options<'language', Batch>,
      'speed' | 'serviceTier' | 'sessionId' | 'zeroDataRetention'
    >
  >().toBeNever();
});

it('honors reconciled namespaces, overrides and dated model IDs', () => {
  type Gpt = 'openai/gpt-6-astra';
  expectTypeOf<KnownKeys<ModelOptions<'language', Gpt>>>().toEqualTypeOf<
    'gateway' | 'openai' | 'azure'
  >();
  expectTypeOf<
    ModelOptions<'language', 'openai/gpt-6-astra-2026-10-01'>
  >().toEqualTypeOf<ModelOptions<'language', Gpt>>();
  expectTypeOf<'reasoningEffortUpdate'>().toExtend<
    Options<'language', Gpt, 'azure'>
  >();
  expectTypeOf<'logprobs'>().not.toExtend<Options<'language', Gpt, 'openai'>>();
  expectTypeOf<'logprobs'>().not.toExtend<Options<'language', Gpt, 'azure'>>();
  type Gemini = 'google/gemini-2.5-flash';
  expectTypeOf<'labels'>().toExtend<
    Options<'language', Gemini, 'googleVertex'>
  >();
  expectTypeOf<Options<'language', Gemini, 'vertex'>>().toEqualTypeOf<
    Options<'language', Gemini, 'googleVertex'>
  >();
});

it('selects the right options for non-language models', () => {
  type Image = 'openai/gpt-image-2';
  type Video = 'spacexai/grok-imagine-video';
  type Live = 'openai/gpt-live-1.1';
  type Live12 = 'openai/gpt-live-1.2';
  expectTypeOf<'dimensions'>().not.toExtend<
    Options<'embedding', 'openai/text-embedding-ada-002', 'openai'>
  >();
  expectTypeOf<'experimental_streamingImageDecoding'>().toExtend<
    Options<'image', Image>
  >();
  expectTypeOf<'frameCount' | 'inputFidelity'>().toExtend<
    Options<'image', Image, 'openai'>
  >();
  expectTypeOf<'gif'>().toExtend<
    NonNullable<ModelOptions<'image', Image>['openai']>['outputFormat']
  >();
  expectTypeOf<'experimental_streamingImageDecoding'>().not.toExtend<
    Options<'video', Video>
  >();
  expectTypeOf<'pollIntervalMs'>().toExtend<
    Options<'video', Video, 'spacexai'>
  >();
  expectTypeOf<'longContext'>().toExtend<
    Options<'decision', 'typesafe-ai/jev', 'typesafe'>
  >();
  expectTypeOf<'threshold'>().toExtend<
    Options<'extraction', 'scaledown/extract-1', 'scaledown'>
  >();
  expectTypeOf<'relevantSpans'>().not.toExtend<
    Options<'reranking', 'cohere/rerank-v4-fast', 'cohere'>
  >();
  expectTypeOf<
    Options<'speech', 'openai/tts-1', 'openai'>
  >().toEqualTypeOf<'speed'>();
  expectTypeOf<'streaming'>().not.toExtend<
    Options<'transcription', 'openai/whisper-1', 'openai'>
  >();
  expectTypeOf<'order'>().not.toExtend<Options<'realtime', Live>>();
  expectTypeOf<'voice'>().toExtend<Options<'realtime', Live, 'openai'>>();
  expectTypeOf<'speechEagerness'>().toExtend<
    Options<'realtime', Live12, 'openai'>
  >();
  expectTypeOf<'client'>().not.toExtend<
    Options<'realtime', Live12, 'openai'>
  >();
  expectTypeOf<'low' | 'medium' | 'high'>().toEqualTypeOf<
    NonNullable<
      NonNullable<ModelOptions<'realtime', Live12>['openai']>['speechEagerness']
    >
  >();
});

it("suggests 'fast' as a service tier wherever 'priority' is supported", () => {
  // Values the model doesn't support stay assignable but carry a brand that
  // ranks them lower in suggestions; keep only the plain (suggested) values.
  type Suggested<T> = T extends unknown
    ? keyof T extends keyof string
      ? T
      : never
    : never;
  type SuggestedServiceTier<MODEL_ID extends string> = Suggested<
    NonNullable<
      NonNullable<ModelOptions<'language', MODEL_ID>['gateway']>['serviceTier']
    >
  >;
  expectTypeOf<SuggestedServiceTier<'openai/gpt-6-astra'>>().toEqualTypeOf<
    'flex' | 'priority' | 'fast'
  >();
  expectTypeOf<SuggestedServiceTier<'openai/gpt-4.1'>>().toEqualTypeOf<
    'priority' | 'fast'
  >();
  expectTypeOf<
    SuggestedServiceTier<'openai/gpt-5-nano'>
  >().toEqualTypeOf<'flex'>();
});
