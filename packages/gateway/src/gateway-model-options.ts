import type {
  JSONObject,
  JSONValue,
  NarrowProviderOptions,
  ResolveCatalogModelRow,
} from '@ai-sdk/provider';
import type {
  gatewayModelDefinitions,
  GatewayModelType,
  gatewayProviderOptions,
} from './gateway-model-catalog';
import type { GatewayProviderOptions } from './gateway-provider-options';
import type * as Upstream from './gateway-upstream-options';

// Keep the standalone GatewayProviderOptions open for service-owned fields.
// Only suggest these additional options on catalog models that support them.
type GatewayOptions = GatewayProviderOptions & {
  inferenceRegion?: string | Record<string, JSONValue>;
  safetyIdentifier?: string;
  sessionAffinity?: boolean;
  sessionId?: string;
};

type ServingProvider<Row> = Row extends {
  readonly providers: readonly (infer P extends string)[];
}
  ? P
  : never;

// `'fast'` is accepted wherever `'priority'` is: AI Gateway treats it as an
// alias.
type WithFastAlias<TIER> = 'priority' extends TIER ? TIER | 'fast' : TIER;

type ServiceTier<Row> = Row extends { readonly tiers: infer Tiers }
  ? 'flex+priority' extends Tiers[keyof Tiers]
    ? 'flex' | 'priority' | 'fast'
    : WithFastAlias<Extract<Tiers[keyof Tiers], 'flex' | 'priority'>>
  : never;

// Mirrors `buildGatewayNamespaceOptions`: the `gateway` options the catalog
// marks unsupported for a model.
type UnsupportedGatewayOptions<TYPE, Row> =
  | (Row extends { variant: 'batch' }
      ?
          | 'zeroDataRetention'
          | 'serviceTier'
          | 'speed'
          | 'allowFallbackFromFast'
          | 'sessionAffinity'
          | 'sessionId'
      : 'idempotencyKey')
  | (Row extends { fast: true } | { variant: 'fast' }
      ? never
      : 'speed' | 'allowFallbackFromFast')
  | (Row extends { autoCache: string } ? never : 'caching')
  | ([ServiceTier<Row>] extends [never] ? 'serviceTier' : never)
  | (TYPE extends 'realtime'
      ? Row extends { openaiLive: true }
        ? never
        : 'inferenceRegion'
      : never)
  | (Row extends { azureMai: true }
      ? never
      : TYPE extends 'image'
        ? 'meta' extends ServingProvider<Row>
          ? never
          : 'safetyIdentifier'
        : TYPE extends 'speech' | 'transcription'
          ? 'safetyIdentifier'
          : never);

type CamelCase<SLUG extends string> = SLUG extends `${infer HEAD}-${infer TAIL}`
  ? `${HEAD}${Capitalize<CamelCase<TAIL>>}`
  : SLUG;

type UnionToIntersection<UNION> = (
  UNION extends unknown ? (value: UNION) => void : never
) extends (value: infer INTERSECTION) => void
  ? INTERSECTION
  : never;

type Anthropic = Upstream.AnthropicLanguageModelOptions;
type Compatible = Upstream.OpenAICompatibleLanguageModelChatOptions;
type Google = Upstream.GoogleLanguageModelOptions;
type OpenAI = Upstream.OpenAILanguageModelResponsesOptions;
// Generation and edit requests share the namespace. Combined like the image
// options of `@ai-sdk/openai`: generation also allows `outputFormat: 'gif'`.
type OpenAIImage = Omit<Upstream.OpenAIImageModelEditOptions, 'outputFormat'> &
  Upstream.OpenAIImageModelGenerationOptions;
type TypeSafeRoute = {
  typesafe: Upstream.TypeSafeAiDecisionModelOptions &
    Upstream.TypeSafeAiFilePartProviderOptions;
};

// Mirrors the routing in `buildGatewayModelEntry`: the `providerOptions`
// namespaces that Gateway reads when a serving provider handles the model, and
// the upstream options each namespace accepts.
type UpstreamRoutes<Row> = {
  language: {
    alibaba: { alibaba: Upstream.AlibabaLanguageModelChatOptions };
    anthropic: { anthropic: Anthropic };
    azure: Row extends { azureDeepSeek: true }
      ? {
          azure: Upstream.DeepSeekLanguageModelChatOptions;
          // Gateway copies these options into the Azure DeepSeek request.
          openai: Pick<
            OpenAI,
            'reasoningEffort' | 'reasoningSummary' | 'strictJsonSchema' | 'user'
          >;
        }
      : Record<'azure' | 'openai', OpenAI>;
    bedrock: Row extends { bedrockAnthropic: true }
      ? Record<'anthropic' | 'bedrock', Anthropic>
      : Row extends { bedrockMantle: true }
        ? { openai: OpenAI }
        : Record<
            'amazonBedrock' | 'bedrock',
            Upstream.AmazonBedrockLanguageModelChatOptions
          >;
    cerebras: {
      cerebras: Upstream.CerebrasLanguageModelChatOptions;
      openaiCompatible: Compatible;
    };
    claudeaws: Record<'anthropic' | 'claudeaws' | 'anthropic-aws', Anthropic>;
    cohere: { cohere: Upstream.CohereLanguageModelChatOptions };
    deepseek: { deepseek: Upstream.DeepSeekLanguageModelChatOptions };
    fireworks: {
      fireworks: Upstream.FireworksLanguageModelOptions;
      openaiCompatible: Compatible;
    };
    friendli: Record<
      'friendli' | 'friendliai' | 'openaiCompatible',
      Compatible
    >;
    google: {
      google: Row extends { geminiInteractions: true }
        ? Upstream.GoogleLanguageModelInteractionsOptions
        : Google;
    };
    groq: { groq: Upstream.GroqLanguageModelChatOptions };
    humansand: { openai: OpenAI };
    meta: { openai: OpenAI };
    minimax: Record<
      'minimax' | 'anthropic',
      Upstream.MiniMaxLanguageModelOptions
    >;
    mistral: { mistral: Upstream.MistralLanguageModelChatOptions };
    moonshotai: { moonshotai: Upstream.MoonshotAILanguageModelOptions };
    openai: { openai: OpenAI };
    perplexity: { perplexity: Upstream.PerplexityLanguageModelOptions };
    quiverai: { quiverai: Upstream.OpenResponsesLanguageModelOptions };
    sakana: { openai: OpenAI };
    stealth: { stealth: JSONObject };
    subquadratic: {
      subquadratic: Upstream.SubquadraticLanguageModelChatOptions;
      openaiCompatible: Compatible;
    };
    vertex: Row extends { vertexAnthropic: true }
      ? Record<'anthropic' | 'googleVertex' | 'vertex', Anthropic>
      : Row extends { geminiInteractions: true }
        ? { google: Upstream.GoogleLanguageModelInteractionsOptions }
        : Row extends { vertexMaas: true }
          ? Record<'vertex' | 'openaiCompatible', Compatible>
          : Row extends { vertexXai: true }
            ? Record<'googleVertex' | 'openaiCompatible', Compatible>
            : Record<'google' | 'googleVertex' | 'vertex', Google>;
    xai: Record<'xai' | 'spacexai', Upstream.XaiLanguageModelResponsesOptions>;
    zai: {
      zai: Upstream.ZaiLanguageModelChatOptions;
      openaiCompatible: Compatible;
    };
  };
  embedding: {
    azure: Record<'azure' | 'openai', Upstream.OpenAIEmbeddingModelOptions>;
    bedrock: Record<
      'amazonBedrock' | 'bedrock',
      Upstream.AmazonBedrockEmbeddingModelOptions
    >;
    cohere: { cohere: Upstream.CohereEmbeddingModelOptions };
    google: { google: Upstream.GoogleEmbeddingModelOptions };
    mistral: { mistral: Upstream.MistralEmbeddingModelOptions };
    openai: { openai: Upstream.OpenAIEmbeddingModelOptions };
    perplexity: { perplexity: Upstream.PerplexityEmbeddingModelOptions };
    vertex: { google: Upstream.GoogleEmbeddingModelOptions } & Record<
      'googleVertex' | 'vertex',
      Upstream.GoogleVertexEmbeddingModelOptions
    >;
    voyage: { voyage: Upstream.VoyageEmbeddingModelOptions };
  };
  decision: Row extends { azureTypesafe: true }
    ? Record<string, TypeSafeRoute>
    : Record<
        'boundless' | 'digitalocean' | 'modaic' | 'nace-ai' | 'typesafe-ai',
        TypeSafeRoute
      > & {
        google: { google: Google };
        openai: { openai: Upstream.OpenAIDecisionModelOptions };
        parallel: { parallel: Upstream.ParallelDecisionModelOptions };
        perplexity: { perplexity: Upstream.PerplexityDecisionModelOptions };
      };
  extraction: {
    scaledown: { scaledown: Upstream.ScaleDownExtractionModelOptions };
  };
  image: {
    azure: { azure: Upstream.AzureImageModelOptions };
    bfl: { blackForestLabs: Upstream.BlackForestLabsImageModelOptions };
    bytedance: { bytedance: Upstream.ByteDanceImageModelOptions };
    meta: { meta: Upstream.MetaImageModelOptions; openai: OpenAIImage };
    minimax: { minimax: Upstream.MiniMaxImageModelOptions };
    openai: { openai: OpenAIImage };
    prodia: { prodia: Upstream.ProdiaImageModelOptions };
    topaz: { topaz: Upstream.TopazImageModelOptions };
    xai: Record<'xai' | 'spacexai', Upstream.XaiImageModelOptions>;
  };
  video: {
    alibaba: { alibaba: Upstream.AlibabaVideoModelOptions };
    bfl: { blackForestLabs: Upstream.BlackForestLabsVideoModelOptions };
    bytedance: { bytedance: Upstream.ByteDanceVideoModelOptions };
    heygen: { heygen: Upstream.HeyGenVideoModelOptions };
    klingai: { klingai: Upstream.KlingAIVideoModelOptions };
    minimax: { minimax: Upstream.MiniMaxVideoModelOptions };
    tencent: { tencent: Upstream.TencentVideoModelOptions };
    topaz: { topaz: Upstream.TopazVideoModelOptions };
    vertex: Record<
      'googleVertex' | 'vertex',
      Upstream.GoogleVertexVideoModelOptions
    >;
    xai: Record<'xai' | 'spacexai', Upstream.XaiVideoModelOptions>;
  };
  realtime: {
    google: { google: Upstream.GoogleRealtimeModelOptions };
    openai: Row extends { openaiLive: true }
      ? {
          // Gateway Live is WebSocket-only; matches its closed OpenAI option list.
          openai: Pick<
            Upstream.OpenAIRealtimeModelLiveOptions,
            'delegation' | 'input' | 'speechEagerness' | 'store' | 'voice'
          >;
        }
      : unknown;
  };
  reranking: {
    bedrock: Record<
      'amazonBedrock' | 'bedrock',
      Upstream.AmazonBedrockRerankingModelOptions
    >;
    cohere: { cohere: Upstream.CohereRerankingModelOptions };
    voyage: { voyage: Upstream.VoyageRerankingModelOptions };
  };
  speech: {
    assemblyai: { assemblyai: Upstream.AssemblyAISpeechModelOptions };
    azure: { azure: Upstream.AzureSpeechModelOptions };
    elevenlabs: { elevenlabs: Upstream.ElevenLabsSpeechModelOptions };
    'fish-audio': { fishAudio: Upstream.FishAudioSpeechModelOptions };
    google: { google: Upstream.GoogleSpeechModelOptions };
    inworld: { inworld: Upstream.InworldSpeechModelOptions };
    mistral: { mistral: Upstream.MistralSpeechModelOptions };
    openai: { openai: Upstream.OpenAISpeechModelOptions };
    vertex: Record<
      'google' | 'googleVertex' | 'vertex',
      Upstream.GoogleVertexSpeechModelOptions
    >;
    xai: { xai: Upstream.XaiSpeechModelOptions };
  };
  transcription: {
    assemblyai: { assemblyai: Upstream.AssemblyAITranscriptionModelOptions };
    azure: { azure: Upstream.AzureTranscriptionModelOptions };
    elevenlabs: { elevenlabs: Upstream.ElevenLabsTranscriptionModelOptions };
    'fish-audio': { fishAudio: Upstream.FishAudioTranscriptionModelOptions };
    google: { google: Upstream.GoogleTranscriptionModelOptions };
    inworld: { inworld: Upstream.InworldTranscriptionModelOptions };
    mistral: { mistral: Upstream.MistralTranscriptionModelOptions };
    openai: { openai: Upstream.OpenAITranscriptionModelOptions };
    xai: { xai: Upstream.XaiTranscriptionModelOptions };
  };
};

type Overrides<Row> = Row extends { readonly overrides: infer OVERRIDES }
  ? OVERRIDES
  : {};

// The namespaces of a route are read by the same adapter. Hide the options that
// the model's catalog overrides mark unsupported for any of them.
type NarrowRoute<Row, ROUTE> = {
  [NS in keyof ROUTE]: NarrowProviderOptions<
    ROUTE[NS],
    {
      providerOptions: UnionToIntersection<
        Overrides<Row>[keyof ROUTE & keyof Overrides<Row>]
      >;
    }
  >;
};

// Providers without a route are OpenAI-compatible for language and embedding
// models, read their own namespace for image models, and none otherwise.
type DefaultRoute<TYPE, PROVIDER extends string> = TYPE extends 'language'
  ? Record<PROVIDER | CamelCase<PROVIDER> | 'openaiCompatible', Compatible>
  : TYPE extends 'embedding'
    ? Record<
        PROVIDER | CamelCase<PROVIDER> | 'openaiCompatible',
        Upstream.OpenAICompatibleEmbeddingModelOptions
      >
    : TYPE extends 'image'
      ? Record<PROVIDER, JSONObject>
      : unknown;

type UpstreamRoute<
  TYPE extends GatewayModelType,
  Row,
  PROVIDER extends string = ServingProvider<Row>,
> = PROVIDER extends unknown
  ? NarrowRoute<
      Row,
      PROVIDER extends keyof UpstreamRoutes<Row>[TYPE]
        ? UpstreamRoutes<Row>[TYPE][PROVIDER]
        : DefaultRoute<TYPE, PROVIDER>
    >
  : never;

// Catalog overrides can also name a namespace that no route covers.
type UpstreamOptions<
  Row,
  ROUTES,
  NAMESPACE extends PropertyKey = keyof ROUTES | keyof Overrides<Row>,
> = {
  [NS in NAMESPACE]?: NS extends keyof ROUTES ? ROUTES[NS] : JSONObject;
};

// Unlisted models and routers (whose member model is chosen per request) keep
// the open `gateway` options.
type OptionsForRow<TYPE extends GatewayModelType, Row> = [Row] extends [never]
  ? { gateway?: GatewayProviderOptions }
  : Row extends { readonly router: true }
    ? { gateway?: GatewayProviderOptions }
    : {
        gateway?: NarrowProviderOptions<
          Partial<
            Pick<
              GatewayOptions,
              keyof (typeof gatewayProviderOptions)[TYPE] & string
            >
          >,
          unknown,
          UnsupportedGatewayOptions<TYPE, Row>,
          { serviceTier: ServiceTier<Row> }
        >;
      } & UpstreamOptions<Row, UnionToIntersection<UpstreamRoute<TYPE, Row>>>;

/**
 * Model-aware `providerOptions` derived from the Gateway model catalog: the
 * `gateway` options the model supports, and the options of the upstream
 * providers that serve it. Unlisted model IDs keep the open `gateway` options.
 */
export type GatewayModelOptions<
  TYPE extends GatewayModelType,
  MODEL_ID extends string,
> = GatewayModelOptionsForRows<
  TYPE,
  (typeof gatewayModelDefinitions)[TYPE],
  MODEL_ID
>;

/**
 * `GatewayModelOptions` resolved against the given catalog rows. Not part of
 * the package entry point; the type tests use it with pinned rows.
 */
export type GatewayModelOptionsForRows<
  TYPE extends GatewayModelType,
  ROWS extends Record<string, unknown>,
  MODEL_ID extends string,
> = string extends MODEL_ID
  ? { gateway?: GatewayProviderOptions }
  : MODEL_ID extends unknown
    ? OptionsForRow<TYPE, ResolveCatalogModelRow<ROWS, MODEL_ID>>
    : never;
