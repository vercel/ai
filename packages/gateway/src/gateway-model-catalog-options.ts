import type {
  ModelCapability,
  ProviderOptionDefinition,
  ProviderOptionDefinitions,
} from '@ai-sdk/provider';

export type GatewayModelType =
  | 'language'
  | 'embedding'
  | 'decision'
  | 'extraction'
  | 'image'
  | 'video'
  | 'realtime'
  | 'reranking'
  | 'speech'
  | 'transcription';

/**
 * Per-option support map within one top-level `providerOptions` namespace
 * (for example `gateway`, `openai`, `anthropic`, `bedrock`, `vertex`, `xai`).
 */
export type GatewayNamespaceProviderOptions = Readonly<
  Record<string, ModelCapability>
>;

/**
 * Per-namespace `providerOptions` support for a Gateway model ID.
 * Keys are top-level `providerOptions` namespaces (always `gateway`, plus
 * every upstream provider namespace accepted, forwarded, or reconciled by
 * AI Gateway for the model).
 */
export type GatewayModelProviderOptions = Readonly<
  Record<string, GatewayNamespaceProviderOptions>
>;

/**
 * Catalog entry describing a valid AI Gateway model ID, the public upstream
 * providers serving it, and the accurate `providerOptions` accepted when
 * called through AI Gateway.
 */
export type GatewayModelCatalogEntry = {
  readonly type: GatewayModelType;
  /** Public upstream provider slugs serving this model in AI Gateway. */
  readonly providers: readonly string[];
  /**
   * Supported `providerOptions` grouped by top-level namespace (`gateway` plus
   * every serving or reconciled upstream provider namespace).
   */
  readonly providerOptions: GatewayModelProviderOptions;
};

// ---------------------------------------------------------------------------
// Gateway-namespace option definitions (`providerOptions.gateway`)
// ---------------------------------------------------------------------------

const commonHttpGatewayOptionDefinitions = {
  only: {
    description: 'Array of provider slugs that are the only ones allowed.',
  },
  order: {
    description: 'Array of provider slugs specifying provider attempt order.',
  },
  models: {
    description: 'Fallback model IDs to try in order.',
  },
  sort: {
    description: 'Sort providers by cost, ttft, or tps before routing.',
  },
  has: {
    description:
      'Restrict routing to providers matching capability tags or weight quantization.',
  },
  byok: {
    description: 'Request-scoped BYOK credentials keyed by provider slug.',
  },
  providerTimeouts: {
    description: 'Per-provider BYOK request timeouts in milliseconds.',
  },
  inferenceRegion: {
    description: 'Preferred inference region or per-provider region policy.',
  },
  headquarters: {
    description: 'ISO 3166-1 alpha-2 country allowlist or !exclusions.',
  },
  zeroDataRetention: {
    description: 'Restrict routing to zero-data-retention providers.',
  },
  hipaaCompliant: {
    description: 'Restrict routing to HIPAA-compliant providers.',
  },
  disallowPromptTraining: {
    description: 'Restrict routing to providers that do not train on prompts.',
  },
  user: {
    description: 'End-user identifier for spend attribution and reporting.',
  },
  tags: {
    description: 'User-specified tags for reporting and filtering usage.',
  },
  quotaEntityId: {
    description: 'Entity identifier against which quota is tracked.',
  },
  allowFallbackFromFree: {
    description: 'Allow a -free model alias to fall back to its paid base ID.',
  },
  transcripts: {
    description: 'Control request transcript capture for entitled teams.',
  },
} as const satisfies Record<string, ProviderOptionDefinition>;

const realtimeGatewayOptionDefinitions = {
  byok: commonHttpGatewayOptionDefinitions.byok,
  disallowPromptTraining:
    commonHttpGatewayOptionDefinitions.disallowPromptTraining,
  headquarters: commonHttpGatewayOptionDefinitions.headquarters,
  hipaaCompliant: commonHttpGatewayOptionDefinitions.hipaaCompliant,
  inferenceRegion: commonHttpGatewayOptionDefinitions.inferenceRegion,
  quotaEntityId: commonHttpGatewayOptionDefinitions.quotaEntityId,
  tags: commonHttpGatewayOptionDefinitions.tags,
  user: commonHttpGatewayOptionDefinitions.user,
  zeroDataRetention: commonHttpGatewayOptionDefinitions.zeroDataRetention,
} as const satisfies Record<string, ProviderOptionDefinition>;

/**
 * Options accepted under `providerOptions.gateway`, grouped by model type.
 */
export const gatewayProviderOptions = {
  language: {
    ...commonHttpGatewayOptionDefinitions,
    safetyIdentifier: {
      description: 'End-user safety identifier forwarded as an opaque HMAC.',
    },
    caching: {
      description: 'Automatic prompt cache breakpoint placement (`auto`).',
    },
    cacheTtl: {
      description: 'Cache TTL hint (`5m` or `1h`) for Anthropic auto-caching.',
    },
    cacheAnchorMessageIndex: {
      description: 'Advisory message index for a stable cache frontier anchor.',
    },
    serviceTier: {
      description: 'Unified service tier (`flex` or `priority`).',
    },
    speed: {
      description: 'Request fast-mode routing (`fast`) when supported.',
    },
    allowFallbackFromFast: {
      description: 'Allow a fast-mode request to fall back to standard speed.',
    },
    sessionAffinity: {
      description: 'Enable or disable sticky provider session affinity.',
    },
    sessionId: {
      description: 'Explicit session identifier for provider affinity.',
    },
    optIn: {
      description: 'Opt-in Gateway behavior flags (e.g. strict tool calls).',
    },
    contextManagement: {
      description: 'Server-side compaction forwarded to OpenAI Responses.',
    },
    idempotencyKey: {
      description: 'Idempotency key for `experimental_startBatch`.',
    },
  },
  embedding: {
    ...commonHttpGatewayOptionDefinitions,
  },
  decision: {
    ...commonHttpGatewayOptionDefinitions,
    models: {
      description:
        'Fallback models, with an optional leading conditional `{ model, when }` entry.',
    },
    safetyIdentifier: {
      description: 'End-user safety identifier forwarded as an opaque HMAC.',
    },
  },
  extraction: {
    ...commonHttpGatewayOptionDefinitions,
    safetyIdentifier: {
      description: 'End-user safety identifier forwarded as an opaque HMAC.',
    },
  },
  image: {
    ...commonHttpGatewayOptionDefinitions,
    experimental_streamingImageDecoding: {
      description:
        'Client-side streaming base64 decoding for large generated images.',
    },
    safetyIdentifier: {
      description:
        'End-user safety identifier forwarded on Meta and Azure MAI image models.',
    },
  },
  video: {
    ...commonHttpGatewayOptionDefinitions,
  },
  realtime: {
    ...realtimeGatewayOptionDefinitions,
  },
  reranking: {
    ...commonHttpGatewayOptionDefinitions,
  },
  speech: {
    ...commonHttpGatewayOptionDefinitions,
    safetyIdentifier: {
      description:
        'End-user safety identifier forwarded on Azure MAI speech models.',
    },
  },
  transcription: {
    ...commonHttpGatewayOptionDefinitions,
    safetyIdentifier: {
      description:
        'End-user safety identifier forwarded on Azure MAI transcription models.',
    },
  },
} as const satisfies ProviderOptionDefinitions & {
  readonly extraction: Readonly<Record<string, ProviderOptionDefinition>>;
};

// ---------------------------------------------------------------------------
// Shared Gateway condition constants
// ---------------------------------------------------------------------------

export const GATEWAY_CONDITIONS = {
  byokOnly: {
    condition:
      'Requires a BYOK credential for this provider; rejected on Gateway system credentials.',
  },
  byokOnlyResource: {
    condition:
      'References provider-scoped state and requires a BYOK credential; rejected on Gateway system credentials.',
  },
  strippedOnSystem: {
    condition:
      'Requires a BYOK credential; stripped on Gateway system credentials.',
  },
  storeForcedFalse: {
    condition:
      'Forced to false on Gateway system credentials and ZDR-attested BYOK requests.',
  },
  safetyIdOverridden: {
    condition:
      'Overwritten with an opaque Gateway safety identifier on system credentials; preserved on BYOK.',
  },
  promptCacheKeyCapped: {
    condition:
      'Values longer than 64 characters are hashed to a 64-character SHA-256 digest by Gateway.',
  },
  anthropicFastDirectOnly: {
    condition:
      'First-party Anthropic only; stripped when routed to Bedrock, Vertex, or Claude on AWS.',
  },
  anthropicInferenceGeo: {
    condition:
      'First-party Anthropic only (unsupported on Bedrock, Vertex, and Claude on AWS). Non-global values require a configured regional inference endpoint; otherwise stripped by Gateway.',
  },
  anthropicServiceTierDirectOnly: {
    condition:
      'First-party Anthropic and Claude on AWS only (`auto`, `standard_only`; unsupported on Bedrock and Vertex).',
  },
  anthropicFallbacksDirectOnly: {
    condition:
      'First-party Anthropic only (unsupported on Bedrock, Vertex, and Claude on AWS).',
  },
  anthropicCacheControlRelocated: {
    condition:
      'Top-level cacheControl is relocated to a message-level breakpoint when routed to Bedrock or Vertex.',
  },
  anthropicBetaSanitized: {
    condition:
      'Unsupported beta headers are stripped when routed to Bedrock or Vertex.',
  },
  anthropicSafeguardsBeta: {
    condition: 'Requires a paired safeguards beta header.',
  },
  anthropicMcpServersGateway: {
    condition:
      'First-party Anthropic and Claude on AWS only (unsupported on Bedrock and Vertex). Stripped on Gateway system credentials when zeroDataRetention is enabled.',
  },
  anthropicContainerGateway: {
    condition:
      'First-party Anthropic and Claude on AWS only (unsupported on Bedrock and Vertex). Container IDs and custom skills require BYOK; stripped on system credentials when zeroDataRetention is enabled.',
  },
  anthropicUserIdOverridden: {
    condition:
      'metadata.userId is overwritten with an opaque Gateway safety identifier on system credentials.',
  },
  bedrockAnthropicMerged: {
    condition:
      'Merged into anthropic options when routed to Bedrock (bedrock takes precedence on v3/v4).',
  },
  bedrockReasoningTranslated: {
    condition:
      'Translated into anthropic thinking/effort when routed to Bedrock for Claude models.',
  },
  vertexAnthropicMerged: {
    condition:
      'Merged into anthropic options when routed to Vertex (googleVertex/vertex takes precedence on v3/v4).',
  },
  claudeAwsMerged: {
    condition:
      'Merged into anthropic options when routed to Claude on AWS (claudeaws > anthropic-aws > anthropic).',
  },
  googleVertexReconciled: {
    condition:
      'Reconciled across google, vertex, and googleVertex namespaces by Gateway.',
  },
  googleVertexLabels: {
    condition:
      'Only supported on Vertex AI; labels.safety_identifier is set by Gateway on system credentials.',
  },
  googleVertexOnly: {
    condition: 'Only supported when routed to Vertex AI.',
  },
  googleImageConfigGateway: {
    condition: '8K imageSize is rejected by Gateway.',
  },
  googleInteractionsImageTask: {
    condition:
      'upscale requires an explicit output size; 8K imageSize is rejected by Gateway.',
  },
  googleInteractionsModalities: {
    condition:
      'Response modalities are normalized to lowercase by Gateway for the Interactions API.',
  },
  vertexFlexRequestType: {
    condition:
      'Defaults to shared on non-BYOK Vertex flex requests to bypass Provisioned Throughput.',
  },
  xaiSpaceXaiAlias: {
    condition:
      'Also accepted under providerOptions.spacexai on language, image, and video (xai takes precedence).',
  },
  xaiVideoOutputNoUpload: {
    condition: 'output.uploadUrl is rejected by Gateway.',
  },
  azureResponsesPrecedence: {
    condition:
      'When routed to Azure Responses, setting any key under azure selects the azure namespace as a whole over openai.',
  },
  azureDeepSeekOpenAICopy: {
    condition:
      'Copied from openai into azure when routed to Azure DeepSeek (minimal reasoningEffort maps to low).',
  },
  bedrockMantleOpenAI: {
    condition:
      'Bedrock serves this model via the OpenAI Responses API (reads providerOptions.openai, sets forceReasoning when reasoning options are present, and strips temperature/topP).',
  },
  metaResponsesReasoning: {
    condition:
      'Gateway sets forceReasoning: true on Meta Responses and maps reasoningEffort "none" to "minimal".',
  },
  humansandResponsesPrep: {
    condition:
      'Gateway forces store: false and forceReasoning: true and strips temperature/topP.',
  },
  fireworksServiceTierForced: {
    condition:
      'Forced to priority on Gateway system credentials; configurable on BYOK.',
  },
  deepInfraServiceTierStripped: {
    condition:
      'flex and priority tiers are stripped on Gateway system credentials; configurable on BYOK.',
  },
  minimaxPriorityStripped: {
    condition:
      'priority tier is stripped on Gateway system credentials across anthropic and minimax namespaces.',
  },
  alibabaThinkingForcedTool: {
    condition:
      'Defaults to false when forced tool choice conflicts with thinking.',
  },
  moonshotSamplingPinned: {
    condition:
      'Gateway pins temperature (0.6 when thinking is disabled, 1 otherwise) and topP (0.95) on Kimi models.',
  },
  zaiToolStreamRenamed: {
    condition:
      'Renamed to tool_stream and defaulted to true when streaming with tools.',
  },
  perplexityPresetManaged: {
    condition:
      'Rejected by Gateway; Gateway sets the preset automatically unless search is disabled.',
  },
  cohereBedrockEmbedReconciled: {
    condition:
      'Reconciled across cohere and bedrock/amazonBedrock namespaces by Gateway.',
  },
  byteDanceVideoNoFlex: {
    condition: 'flex service tier is rejected by Gateway.',
  },
  tencentVideoMapped: {
    condition:
      'Also accepts providerOptions.bytedance / providerOptions.klingai mapped into tencent by Gateway.',
  },
  heyGenRefVideos: {
    condition:
      'asset_id references are rejected by Gateway; HTTPS URLs are downloaded and base64-encoded (max 3 videos, 16 MB, 15s total).',
  },
  assemblyAiBilledAddon: {
    condition:
      'Rejected on Gateway system credentials; requires a BYOK AssemblyAI credential.',
  },
  elevenLabsStreamKeyterms: {
    condition:
      'streaming.keyterms is rejected on Gateway system credentials; streaming.enableLogging is forced to false under zeroDataRetention.',
  },
  recraftResponseFormatDefault: {
    condition: 'Defaults to b64_json on AI SDK v4 image requests.',
  },
  metaImagePassthrough: {
    condition:
      'Forwarded to Meta image endpoints; meta.model and meta.user are stripped as Gateway-managed fields.',
  },
  azureMai27Background: {
    condition:
      'Also copied from providerOptions.openai.background when azure.background is unset.',
  },
  openAiCompatReservedKeys: {
    condition:
      'Provider-specific body keys pass through; reserved transport keys (model, models, stream, stream_options) may be stripped on system credentials.',
  },
  gatewayDecisionModels: {
    condition:
      'Accepts string fallback model IDs and one leading conditional { model, when } fallback.',
  },
  gatewayTranscripts: {
    condition: 'Requires team transcript capture entitlement.',
  },
  gatewayRealtimeByok: {
    condition: 'Not allowed on client-secret sessions.',
  },
  gatewayLiveByok: {
    condition:
      'Supports openai credentials only; not allowed on client-secret sessions.',
  },
  gatewayRealtimeCompliance: {
    condition:
      'Must match the pinned session value when using client-secret authentication.',
  },
  gatewayBatchIdempotency: {
    condition:
      'Applies to experimental_startBatch requests via the idempotency-key header.',
  },
  gatewayAutoCacheAnthropic: {
    condition:
      'Injects up to 3 ephemeral cacheControl breakpoints (supports cacheTtl and cacheAnchorMessageIndex).',
  },
  gatewayAutoCacheAlibaba: {
    condition:
      'Injects up to 3 ephemeral cacheControl breakpoints (cacheTtl is ignored on Alibaba).',
  },
  gatewayAutoCacheOpenAI: {
    condition:
      'Projects cacheAnchorMessageIndex onto openai.promptCacheBreakpoint.',
  },
  gatewayVideoAsyncRegion: {
    condition: 'Sync video only; async video jobs reject credential overlays.',
  },
  gatewayStreamWsCompliance: {
    condition:
      'WebSocket streaming sessions allowlist only compliance, headquarters, and attribution options (no byok/routing).',
  },
  stealthPolicyAllowlisted: {
    condition:
      'Only policy-allowlisted options pass through; unsupported keys are dropped or rejected.',
  },
  serviceTierFlexAndPriority: {
    condition:
      'Supports flex and priority on Gateway system credentials; other priced tiers require BYOK.',
  },
  serviceTierPriorityOnly: {
    condition:
      'Supports priority (and fast, normalized to priority) on Gateway system credentials; flex is stripped on system credentials.',
  },
  serviceTierFlexOnly: {
    condition:
      'Supports flex on Gateway system credentials; priority is stripped on system credentials.',
  },
  serviceTierUnpricedOnSystem: {
    condition:
      'Priced tiers (flex, priority) are stripped on Gateway system credentials; configurable on BYOK.',
  },
} as const satisfies Record<string, { readonly condition: string }>;

// ---------------------------------------------------------------------------
// Compact per-model catalog spec & option builders
// ---------------------------------------------------------------------------

export type ServiceTierSupport = 'none' | 'flex' | 'priority' | 'flex+priority';

export type GatewayModelVariant = 'batch' | 'fast' | 'free';

export type AutoCacheKind = 'anthropic' | 'alibaba' | 'openai';

export type GatewayModelRowSpec = Omit<GatewayModelSpec, 'type'>;

export type GatewayModelSpec = {
  readonly type: GatewayModelType;
  /** Public upstream provider slugs serving this model in AI Gateway. */
  readonly providers: readonly string[];
  /** Synthesized variant suffix when applicable. */
  readonly variant?: GatewayModelVariant;
  /** Whether the model supports reasoning in AI Gateway. */
  readonly reasoning?: boolean;
  /** Whether the model supports fast-mode routing. */
  readonly fast?: boolean;
  /** Configured priced service tiers by provider slug (e.g. openai, google, vertex, xai). */
  readonly tiers?: Readonly<Record<string, ServiceTierSupport>>;
  /** Auto-caching strategy when `gateway.caching: 'auto'` applies. */
  readonly autoCache?: AutoCacheKind;
  /** True when the model is served through the Google Interactions API on v3/v4. */
  readonly geminiInteractions?: boolean;
  /** True when Bedrock serves this model via Mantle (OpenAI Responses) rather than Converse. */
  readonly bedrockMantle?: boolean;
  /** True when Bedrock serves this model via Bedrock Anthropic (Claude). */
  readonly bedrockAnthropic?: boolean;
  /** True when Vertex serves this model via Vertex Anthropic (Claude). */
  readonly vertexAnthropic?: boolean;
  /** True when Vertex serves this model via Vertex MaaS (OpenAI-compatible). */
  readonly vertexMaas?: boolean;
  /** True when Vertex serves this model via Vertex xAI. */
  readonly vertexXai?: boolean;
  /** True when Azure serves this model via `azure.deepseek`. */
  readonly azureDeepSeek?: boolean;
  /** True when Azure serves this model via Azure MAI APIs (image/speech/transcription). */
  readonly azureMai?: boolean;
  /** True when Azure serves a decision model via `@ai-sdk/typesafe-ai`. */
  readonly azureTypesafe?: boolean;
  /** True when OpenAI serves this model via OpenAI Live WebSocket (`gpt-live-*`). */
  readonly openaiLive?: boolean;
  /** Model-specific per-namespace overrides from upstream provider catalogs and Gateway rules. */
  readonly overrides?: Readonly<
    Record<string, Readonly<Record<string, ModelCapability>>>
  >;
};

function tierCapability(tier: ServiceTierSupport | undefined): ModelCapability {
  switch (tier) {
    case 'flex+priority':
      return GATEWAY_CONDITIONS.serviceTierFlexAndPriority;
    case 'priority':
      return GATEWAY_CONDITIONS.serviceTierPriorityOnly;
    case 'flex':
      return GATEWAY_CONDITIONS.serviceTierFlexOnly;
    default:
      return GATEWAY_CONDITIONS.serviceTierUnpricedOnSystem;
  }
}

function mergeOptions(
  base: GatewayNamespaceProviderOptions,
  extra?: Readonly<Record<string, ModelCapability>>,
): GatewayNamespaceProviderOptions {
  if (!extra) return base;
  return { ...base, ...extra };
}

function toCamelCase(slug: string): string {
  return slug.replace(/-([a-z0-9])/g, (_, ch: string) => ch.toUpperCase());
}

// ---------------------------------------------------------------------------
// Gateway namespace (`providerOptions.gateway`) builder
// ---------------------------------------------------------------------------

function buildGatewayNamespaceOptions(
  spec: GatewayModelSpec,
): GatewayNamespaceProviderOptions {
  const isBatch = spec.variant === 'batch';
  const isFree = spec.variant === 'free';
  const isFast = spec.fast === true || spec.variant === 'fast';

  if (spec.type === 'realtime') {
    const isLive = spec.openaiLive === true;
    return {
      byok: isLive
        ? GATEWAY_CONDITIONS.gatewayLiveByok
        : GATEWAY_CONDITIONS.gatewayRealtimeByok,
      disallowPromptTraining: true,
      headquarters: GATEWAY_CONDITIONS.gatewayRealtimeCompliance,
      hipaaCompliant: GATEWAY_CONDITIONS.gatewayRealtimeCompliance,
      inferenceRegion: isLive,
      quotaEntityId: true,
      tags: true,
      user: true,
      zeroDataRetention: GATEWAY_CONDITIONS.gatewayRealtimeCompliance,
    };
  }

  const baseHttp: Record<string, ModelCapability> = {
    only: true,
    order: true,
    models:
      spec.type === 'decision'
        ? GATEWAY_CONDITIONS.gatewayDecisionModels
        : true,
    sort: true,
    has: true,
    byok: true,
    providerTimeouts: true,
    inferenceRegion:
      spec.type === 'video' ? GATEWAY_CONDITIONS.gatewayVideoAsyncRegion : true,
    headquarters: true,
    zeroDataRetention: isBatch ? false : true,
    hipaaCompliant: true,
    disallowPromptTraining: true,
    user: true,
    tags: true,
    quotaEntityId: true,
    allowFallbackFromFree: isFree,
    transcripts: GATEWAY_CONDITIONS.gatewayTranscripts,
  };

  if (spec.type === 'language') {
    const allTiers = new Set<string>();
    if (!isBatch && spec.tiers) {
      for (const tier of Object.values(spec.tiers)) {
        if (tier === 'flex+priority') {
          allTiers.add('flex');
          allTiers.add('priority');
        } else if (tier !== 'none') {
          allTiers.add(tier);
        }
      }
    }
    const gatewayServiceTier: ModelCapability = isBatch
      ? false
      : allTiers.has('flex') && allTiers.has('priority')
        ? true
        : allTiers.has('priority')
          ? GATEWAY_CONDITIONS.serviceTierPriorityOnly
          : allTiers.has('flex')
            ? GATEWAY_CONDITIONS.serviceTierFlexOnly
            : false;

    const autoCacheCap: ModelCapability =
      spec.autoCache === 'anthropic'
        ? GATEWAY_CONDITIONS.gatewayAutoCacheAnthropic
        : spec.autoCache === 'alibaba'
          ? GATEWAY_CONDITIONS.gatewayAutoCacheAlibaba
          : spec.autoCache === 'openai'
            ? GATEWAY_CONDITIONS.gatewayAutoCacheOpenAI
            : false;

    return {
      ...baseHttp,
      safetyIdentifier: true,
      caching: autoCacheCap,
      cacheTtl: spec.autoCache === 'anthropic',
      cacheAnchorMessageIndex: spec.autoCache !== undefined,
      serviceTier: gatewayServiceTier,
      speed: !isBatch && isFast,
      allowFallbackFromFast: !isBatch && isFast,
      sessionAffinity: !isBatch,
      sessionId: !isBatch,
      optIn: true,
      contextManagement: spec.providers.includes('openai'),
      idempotencyKey: isBatch
        ? GATEWAY_CONDITIONS.gatewayBatchIdempotency
        : false,
    };
  }

  if (spec.type === 'decision' || spec.type === 'extraction') {
    return {
      ...baseHttp,
      safetyIdentifier: true,
    };
  }

  if (spec.type === 'image') {
    const supportsSafetyId =
      spec.providers.includes('meta') || spec.azureMai === true;
    return {
      ...baseHttp,
      experimental_streamingImageDecoding: true,
      safetyIdentifier: supportsSafetyId,
    };
  }

  if (spec.type === 'speech' || spec.type === 'transcription') {
    return {
      ...baseHttp,
      safetyIdentifier: spec.azureMai === true,
    };
  }

  return baseHttp;
}

// ---------------------------------------------------------------------------
// Upstream provider option profiles (per adapter & modality, with Gateway rules)
// ---------------------------------------------------------------------------

// Anthropic options that only work on first-party Anthropic (never Bedrock, Vertex, or Claude on AWS).
const ANTHROPIC_FIRST_PARTY_ONLY_KEYS = new Set([
  'speed',
  'inferenceGeo',
  'fallbacks',
]);

// Anthropic options that work on Anthropic-operated surfaces (Anthropic & Claude on AWS)
// but are NOT supported on third-party clouds (Bedrock and Vertex).
const ANTHROPIC_UNSUPPORTED_ON_THIRD_PARTY_CLOUDS = new Set([
  ...ANTHROPIC_FIRST_PARTY_ONLY_KEYS,
  'container',
  'mcpServers',
  'serviceTier',
]);

function buildAnthropicLanguageOptions(
  spec: GatewayModelSpec,
  multiProvider: boolean,
  isClaude5Or55: boolean,
): GatewayNamespaceProviderOptions {
  const isBatch = spec.variant === 'batch';
  return {
    // Rejected by Gateway across all Anthropic-family providers.
    thread: false,
    sendReasoning: true,
    includePings: true,
    midConversationSystemMessages: true,
    structuredOutputMode: true,
    thinking: true,
    disableParallelToolUse: true,
    cacheControl: multiProvider
      ? GATEWAY_CONDITIONS.anthropicCacheControlRelocated
      : true,
    metadata: GATEWAY_CONDITIONS.anthropicUserIdOverridden,
    // Batch jobs reject provider-executed tools including mcpServers.
    mcpServers: isBatch ? false : GATEWAY_CONDITIONS.anthropicMcpServersGateway,
    container: GATEWAY_CONDITIONS.anthropicContainerGateway,
    toolStreaming: true,
    effort: true,
    taskBudget: true,
    speed: isBatch
      ? false
      : spec.fast
        ? multiProvider
          ? GATEWAY_CONDITIONS.anthropicFastDirectOnly
          : true
        : false,
    serviceTier: multiProvider
      ? GATEWAY_CONDITIONS.anthropicServiceTierDirectOnly
      : true,
    inferenceGeo: GATEWAY_CONDITIONS.anthropicInferenceGeo,
    // Always stripped by Gateway on Claude 5 / 5.5 / Fable 5 models.
    fallbacks: isClaude5Or55
      ? false
      : multiProvider
        ? GATEWAY_CONDITIONS.anthropicFallbacksDirectOnly
        : true,
    anthropicBeta: multiProvider
      ? GATEWAY_CONDITIONS.anthropicBetaSanitized
      : true,
    safeguards: GATEWAY_CONDITIONS.anthropicSafeguardsBeta,
    compaction: true,
    contextManagement: true,
  };
}

function buildBedrockAnthropicNamespaceOptions(
  anthropicOpts: GatewayNamespaceProviderOptions,
): GatewayNamespaceProviderOptions {
  const merged: Record<string, ModelCapability> = {};
  for (const [key, value] of Object.entries(anthropicOpts)) {
    if (
      key === 'thread' ||
      ANTHROPIC_UNSUPPORTED_ON_THIRD_PARTY_CLOUDS.has(key)
    ) {
      merged[key] = false;
    } else if (value === true) {
      merged[key] = GATEWAY_CONDITIONS.bedrockAnthropicMerged;
    } else {
      merged[key] = value;
    }
  }
  merged.reasoningConfig = GATEWAY_CONDITIONS.bedrockReasoningTranslated;
  return merged;
}

function buildVertexAnthropicNamespaceOptions(
  anthropicOpts: GatewayNamespaceProviderOptions,
): GatewayNamespaceProviderOptions {
  const merged: Record<string, ModelCapability> = {};
  for (const [key, value] of Object.entries(anthropicOpts)) {
    if (
      key === 'thread' ||
      ANTHROPIC_UNSUPPORTED_ON_THIRD_PARTY_CLOUDS.has(key)
    ) {
      merged[key] = false;
    } else if (value === true) {
      merged[key] = GATEWAY_CONDITIONS.vertexAnthropicMerged;
    } else {
      merged[key] = value;
    }
  }
  merged.labels = GATEWAY_CONDITIONS.googleVertexLabels;
  return merged;
}

function buildClaudeAwsNamespaceOptions(
  anthropicOpts: GatewayNamespaceProviderOptions,
): GatewayNamespaceProviderOptions {
  const merged: Record<string, ModelCapability> = {};
  for (const [key, value] of Object.entries(anthropicOpts)) {
    if (key === 'thread' || ANTHROPIC_FIRST_PARTY_ONLY_KEYS.has(key)) {
      merged[key] = false;
    } else if (value === true) {
      merged[key] = GATEWAY_CONDITIONS.claudeAwsMerged;
    } else {
      merged[key] = value;
    }
  }
  return merged;
}

function buildOpenAILanguageOptions(
  spec: GatewayModelSpec,
  mode: 'openai' | 'azure' | 'mantle' | 'meta' | 'humansand' | 'sakana',
): GatewayNamespaceProviderOptions {
  const isBatch = spec.variant === 'batch';
  const reasons = spec.reasoning !== false;
  const serviceTier: ModelCapability = isBatch
    ? false
    : mode === 'openai'
      ? tierCapability(spec.tiers?.openai)
      : GATEWAY_CONDITIONS.serviceTierUnpricedOnSystem;

  const base: Record<string, ModelCapability> = {
    conversation: GATEWAY_CONDITIONS.byokOnlyResource,
    include: true,
    includeWebSearchSources: true,
    instructions: true,
    logprobs: true,
    maxToolCalls: true,
    metadata: true,
    parallelToolCalls: true,
    previousResponseId: GATEWAY_CONDITIONS.byokOnlyResource,
    promptCacheKey: GATEWAY_CONDITIONS.promptCacheKeyCapped,
    promptCacheOptions: false,
    promptCacheRetention: true,
    reasoningEffort: reasons
      ? mode === 'meta'
        ? GATEWAY_CONDITIONS.metaResponsesReasoning
        : true
      : false,
    reasoningEffortUpdate: false,
    reasoningMode: reasons ? true : false,
    reasoningContext: reasons ? true : false,
    reasoningSummary: reasons ? true : false,
    safetyIdentifier: GATEWAY_CONDITIONS.safetyIdOverridden,
    serviceTier,
    store: GATEWAY_CONDITIONS.storeForcedFalse,
    passThroughUnsupportedFiles: true,
    strictJsonSchema: true,
    textVerbosity: true,
    textFormat: true,
    truncation: true,
    user: GATEWAY_CONDITIONS.safetyIdOverridden,
    systemMessageMode: true,
    forceReasoning:
      mode === 'mantle' || spec.bedrockMantle === true
        ? GATEWAY_CONDITIONS.bedrockMantleOpenAI
        : mode === 'meta'
          ? GATEWAY_CONDITIONS.metaResponsesReasoning
          : mode === 'humansand'
            ? GATEWAY_CONDITIONS.humansandResponsesPrep
            : true,
    contextManagement: true,
    compactionTrigger: true,
    allowedTools: true,
  };

  if (mode === 'azure') {
    for (const key of Object.keys(base)) {
      if (base[key] === true) {
        base[key] = GATEWAY_CONDITIONS.azureResponsesPrecedence;
      }
    }
  }

  return base;
}

function buildGoogleGenerateContentOptions(
  spec: GatewayModelSpec,
  namespace: 'google' | 'vertex',
): GatewayNamespaceProviderOptions {
  const isBatch = spec.variant === 'batch';
  const isVertex = namespace === 'vertex';
  const googleTier = isBatch ? false : tierCapability(spec.tiers?.google);
  const vertexTier = isBatch ? false : tierCapability(spec.tiers?.vertex);

  return {
    responseModalities: true,
    thinkingConfig: spec.reasoning !== false,
    cachedContent: GATEWAY_CONDITIONS.byokOnlyResource,
    structuredOutputs: true,
    safetySettings: true,
    threshold: true,
    // Vertex-only options are false under `google` and supported under `vertex`/`googleVertex`.
    audioTimestamp: isVertex ? true : false,
    labels: isVertex ? GATEWAY_CONDITIONS.googleVertexLabels : false,
    mediaResolution: true,
    imageConfig: GATEWAY_CONDITIONS.googleImageConfigGateway,
    retrievalConfig: true,
    streamFunctionCallArguments: isVertex ? true : false,
    // First-party Google uses `serviceTier` (Gateway translates it to `vertex.sharedRequestType`
    // when routing to Vertex); Vertex itself drops `vertex.serviceTier`.
    serviceTier: isVertex ? false : googleTier,
    continuationToken: true,
    sharedRequestType: isVertex ? vertexTier : false,
    requestType: isVertex ? GATEWAY_CONDITIONS.vertexFlexRequestType : false,
  };
}

function buildGoogleInteractionsOptions(
  spec: GatewayModelSpec,
): GatewayNamespaceProviderOptions {
  return {
    labels: spec.providers.includes('vertex')
      ? GATEWAY_CONDITIONS.googleVertexLabels
      : false,
    previousInteractionId: GATEWAY_CONDITIONS.byokOnlyResource,
    store: GATEWAY_CONDITIONS.storeForcedFalse,
    agent: true,
    agentConfig: true,
    thinkingLevel: spec.reasoning !== false,
    thinkingSummaries: spec.reasoning !== false,
    responseFormat: GATEWAY_CONDITIONS.googleImageConfigGateway,
    imageConfig: GATEWAY_CONDITIONS.googleImageConfigGateway,
    mediaResolution: true,
    imageTask: GATEWAY_CONDITIONS.googleInteractionsImageTask,
    responseModalities: GATEWAY_CONDITIONS.googleInteractionsModalities,
    serviceTier:
      spec.variant === 'batch' ? false : tierCapability(spec.tiers?.google),
    systemInstruction: true,
    signature: true,
    interactionId: GATEWAY_CONDITIONS.byokOnlyResource,
    pollingTimeoutMs: true,
    background: true,
    environment: true,
  };
}

function buildBedrockConverseOptions(
  spec: GatewayModelSpec,
): GatewayNamespaceProviderOptions {
  return {
    structuredOutputMode: true,
    additionalModelRequestFields: true,
    reasoningConfig: spec.reasoning === true,
    anthropicBeta: false,
    serviceTier: true,
    requestMetadata: true,
  };
}

function buildXaiLanguageOptions(
  spec: GatewayModelSpec,
): GatewayNamespaceProviderOptions {
  const isBatch = spec.variant === 'batch';
  return {
    reasoningEffort: spec.reasoning === true,
    reasoningSummary: false,
    logprobs: 'unknown',
    topLogprobs: 'unknown',
    minP: true,
    maxTurns: true,
    parallelToolCalls: true,
    promptCacheKey: true,
    safetyIdentifier: GATEWAY_CONDITIONS.safetyIdOverridden,
    serviceTier: isBatch ? false : tierCapability(spec.tiers?.xai),
    store: GATEWAY_CONDITIONS.storeForcedFalse,
    previousResponseId: GATEWAY_CONDITIONS.byokOnlyResource,
    user: true,
    include:
      spec.reasoning === true
        ? {
            condition:
              'Encrypted reasoning requires reasoning to be enabled; tool output data requires the corresponding tool.',
          }
        : {
            condition:
              'Tool output data requires the corresponding tool; encrypted reasoning is unavailable.',
          },
  };
}

function buildAlibabaLanguageOptions(
  spec: GatewayModelSpec,
): GatewayNamespaceProviderOptions {
  const reasons = spec.reasoning === true;
  return {
    enableThinking: reasons
      ? GATEWAY_CONDITIONS.alibabaThinkingForcedTool
      : false,
    thinkingBudget: reasons ? true : false,
    reasoningEffort: reasons ? true : false,
    parallelToolCalls: true,
    preserveThinking: reasons ? 'unknown' : false,
    promptCacheOptions: true,
  };
}

function buildDeepSeekLanguageOptions(
  spec: GatewayModelSpec,
  isAzureDeepSeek: boolean,
): GatewayNamespaceProviderOptions {
  const reasons = spec.reasoning === true;
  return {
    logprobs: true,
    topLogprobs: true,
    userId: isAzureDeepSeek ? true : GATEWAY_CONDITIONS.safetyIdOverridden,
    thinking: reasons ? true : false,
    reasoningEffort: reasons ? true : false,
    strictJsonSchema: {
      condition:
        'Requires a serving endpoint with JSON schema response formatting.',
    },
  };
}

function buildMistralLanguageOptions(
  spec: GatewayModelSpec,
): GatewayNamespaceProviderOptions {
  return {
    safePrompt: true,
    documentImageLimit: true,
    documentPageLimit: true,
    structuredOutputs: true,
    strictJsonSchema: true,
    parallelToolCalls: true,
    promptCacheKey: true,
    reasoningEffort: spec.reasoning === true,
  };
}

function buildCohereLanguageOptions(
  spec: GatewayModelSpec,
): GatewayNamespaceProviderOptions {
  return {
    thinking: spec.reasoning === true,
    safetyMode: { condition: "'OFF' is not supported." },
    citationOptions: true,
    strictTools: true,
    logprobs: false,
    priority: true,
  };
}

function buildPerplexityLanguageOptions(
  spec: GatewayModelSpec,
): GatewayNamespaceProviderOptions {
  return {
    instructions: true,
    language_preference: true,
    max_steps: true,
    max_tool_calls: true,
    models: false,
    previous_response_id: GATEWAY_CONDITIONS.byokOnlyResource,
    reasoning:
      spec.reasoning === true
        ? {
            condition:
              'Nested `{ effort }` object; availability depends on the routed model.',
          }
        : false,
    skills: true,
    store: GATEWAY_CONDITIONS.storeForcedFalse,
    tools: true,
    background: false,
    // Rejected by Gateway; Gateway sets the preset automatically unless search is disabled.
    preset: false,
    profile: false,
  };
}

function buildGroqLanguageOptions(
  spec: GatewayModelSpec,
): GatewayNamespaceProviderOptions {
  return {
    reasoningEffort: spec.reasoning === true,
    reasoningFormat: spec.reasoning === true,
    parallelToolCalls: true,
    user: true,
    structuredOutputs: true,
    serviceTier: true,
    strictJsonSchema: true,
  };
}

function buildFireworksLanguageOptions(
  spec: GatewayModelSpec,
): GatewayNamespaceProviderOptions {
  return {
    reasoningEffort: spec.reasoning === true,
    thinking: spec.reasoning === true,
    reasoningHistory: spec.reasoning === true,
    promptCacheKey: true,
    serviceTier: GATEWAY_CONDITIONS.fireworksServiceTierForced,
    strictJsonSchema: true,
    textVerbosity: true,
    user: true,
    logitBias: true,
    parallelToolCalls: false,
    inference_geo: {
      condition:
        'Stripped when a regional inference endpoint encodes the region in its model ID.',
    },
  };
}

function buildDeepInfraLanguageOptions(
  spec: GatewayModelSpec,
): GatewayNamespaceProviderOptions {
  return {
    reasoningEffort: spec.reasoning === true,
    strictJsonSchema: true,
    textVerbosity: true,
    user: true,
    logitBias: true,
    models: GATEWAY_CONDITIONS.strippedOnSystem,
    serviceTier: GATEWAY_CONDITIONS.deepInfraServiceTierStripped,
  };
}

function buildCerebrasLanguageOptions(
  spec: GatewayModelSpec,
): GatewayNamespaceProviderOptions {
  return {
    logitBias: true,
    logprobs: true,
    topLogprobs: true,
    parallelToolCalls: true,
    prediction: true,
    promptCacheKey: true,
    queueThreshold: true,
    reasoningEffort: spec.reasoning === true,
    reasoningFormat: spec.reasoning === true,
    serviceTier: true,
    strictJsonSchema: true,
    user: true,
  };
}

function buildMoonshotAiLanguageOptions(
  spec: GatewayModelSpec,
): GatewayNamespaceProviderOptions {
  const reasons = spec.reasoning === true;
  return {
    thinking: reasons ? GATEWAY_CONDITIONS.moonshotSamplingPinned : false,
    reasoningEffort: reasons
      ? GATEWAY_CONDITIONS.moonshotSamplingPinned
      : false,
    reasoningHistory: reasons
      ? {
          condition:
            'Preserved reasoning is supported by Kimi K2.6, K2.7, and K3.',
        }
      : false,
    promptCacheKey: true,
    promptCacheOptions: {
      condition:
        'Supported on AI SDK v3/v4 (rejected on v2); Kimi K3 context caching.',
    },
    safetyIdentifier: true,
    logprobs: true,
    topLogprobs: true,
    prediction: true,
    strictJsonSchema: true,
  };
}

function buildMiniMaxLanguageOptions(
  spec: GatewayModelSpec,
): GatewayNamespaceProviderOptions {
  return {
    thinking: spec.reasoning === true,
    effort: spec.reasoning === true,
    serviceTier: GATEWAY_CONDITIONS.minimaxPriorityStripped,
  };
}

function buildZaiLanguageOptions(
  spec: GatewayModelSpec,
): GatewayNamespaceProviderOptions {
  return {
    doSample: 'unknown',
    thinking: spec.reasoning === true ? true : false,
    reasoningEffort: spec.reasoning === true ? true : false,
    toolStream: GATEWAY_CONDITIONS.zaiToolStreamRenamed,
    requestId: 'unknown',
    userId: 'unknown',
    strictJsonSchema: true,
    user: true,
  };
}

function buildFriendliLanguageOptions(
  spec: GatewayModelSpec,
): GatewayNamespaceProviderOptions {
  return {
    chat_template_kwargs: spec.reasoning === true,
    reasoningEffort: spec.reasoning === true,
    strictJsonSchema: true,
    textVerbosity: true,
    user: true,
  };
}

function buildOpenAICompatibleLanguageOptions(
  spec: GatewayModelSpec,
  extra?: Readonly<Record<string, ModelCapability>>,
): GatewayNamespaceProviderOptions {
  return mergeOptions(
    {
      logitBias: true,
      reasoningEffort: spec.reasoning === true,
      strictJsonSchema: true,
      textVerbosity: true,
      user: true,
    },
    extra,
  );
}

function buildOpenResponsesLanguageOptions(
  spec: GatewayModelSpec,
): GatewayNamespaceProviderOptions {
  return {
    reasoningEffort: spec.reasoning === true,
    reasoningSummary: spec.reasoning === true,
  };
}

// ---------------------------------------------------------------------------
// Non-language modality option profiles
// ---------------------------------------------------------------------------

function buildEmbeddingOptionsForProvider(
  provider: string,
  spec: GatewayModelSpec,
): Record<string, GatewayNamespaceProviderOptions> {
  const out: Record<string, GatewayNamespaceProviderOptions> = {};
  switch (provider) {
    case 'openai':
      out.openai = { dimensions: true, user: true };
      break;
    case 'azure':
      out.azure = { dimensions: true, user: true };
      out.openai = { dimensions: true, user: true };
      break;
    case 'google':
      out.google = {
        outputDimensionality: true,
        taskType: true,
        content: true,
      };
      break;
    case 'vertex': {
      const vertexEmbed: GatewayNamespaceProviderOptions = {
        outputDimensionality: true,
        taskType: true,
        title: { condition: 'Requires taskType RETRIEVAL_DOCUMENT.' },
        autoTruncate: true,
        content: { condition: 'Multimodal embedContent models only.' },
      };
      out.googleVertex = vertexEmbed;
      out.vertex = vertexEmbed;
      out.google = {
        outputDimensionality: true,
        taskType: true,
        content: true,
      };
      break;
    }
    case 'cohere': {
      const reconciled = spec.providers.includes('bedrock');
      const cohereEmbed: GatewayNamespaceProviderOptions = {
        inputType: reconciled
          ? GATEWAY_CONDITIONS.cohereBedrockEmbedReconciled
          : true,
        truncate: reconciled
          ? GATEWAY_CONDITIONS.cohereBedrockEmbedReconciled
          : true,
        outputDimension: reconciled
          ? GATEWAY_CONDITIONS.cohereBedrockEmbedReconciled
          : true,
        embeddingType: true,
        content: true,
      };
      out.cohere = cohereEmbed;
      break;
    }
    case 'bedrock': {
      const isCohere = spec.providers.includes('cohere');
      const bedrockEmbed: GatewayNamespaceProviderOptions = isCohere
        ? {
            dimensions: false,
            normalize: false,
            embeddingDimension: false,
            embeddingPurpose: false,
            inputType: GATEWAY_CONDITIONS.cohereBedrockEmbedReconciled,
            truncate: GATEWAY_CONDITIONS.cohereBedrockEmbedReconciled,
            outputDimension: GATEWAY_CONDITIONS.cohereBedrockEmbedReconciled,
          }
        : {
            dimensions: true,
            normalize: true,
            embeddingDimension: false,
            embeddingPurpose: false,
            inputType: false,
            truncate: false,
            outputDimension: false,
          };
      out.amazonBedrock = bedrockEmbed;
      out.bedrock = bedrockEmbed;
      break;
    }
    case 'mistral':
      out.mistral = {
        metadata: true,
        outputDimension: true,
        outputDtype: true,
      };
      break;
    case 'perplexity':
      out.perplexity = {
        dimensions: true,
        encodingFormat: true,
      };
      break;
    case 'voyage':
      out.voyage = {
        inputType: 'unknown',
        outputDimension: 'unknown',
        outputDtype: 'unknown',
        truncation: 'unknown',
      };
      break;
    default: {
      const compat: GatewayNamespaceProviderOptions = {
        dimensions: true,
        user: true,
      };
      out[provider] = compat;
      const camel = toCamelCase(provider);
      if (camel !== provider) out[camel] = compat;
      out.openaiCompatible = compat;
      break;
    }
  }
  return out;
}

function buildDecisionOptionsForProvider(
  provider: string,
  spec: GatewayModelSpec,
): Record<string, GatewayNamespaceProviderOptions> {
  const out: Record<string, GatewayNamespaceProviderOptions> = {};
  if (
    provider === 'typesafe-ai' ||
    provider === 'modaic' ||
    provider === 'nace-ai' ||
    provider === 'boundless' ||
    provider === 'digitalocean' ||
    spec.azureTypesafe === true
  ) {
    out.typesafe = {
      reference: true,
      insertReference: true,
      longContext: true,
    };
    return out;
  }
  switch (provider) {
    case 'openai':
      out.openai = {
        safetyIdentifier: GATEWAY_CONDITIONS.safetyIdOverridden,
        promptCacheKey: GATEWAY_CONDITIONS.promptCacheKeyCapped,
      };
      break;
    case 'google':
      out.google = buildGoogleGenerateContentOptions(spec, 'google');
      break;
    case 'perplexity':
      out.perplexity = {
        mode: true,
        maxStaleness: true,
      };
      break;
    case 'parallel':
      out.parallel = {
        includeExcerpts: true,
      };
      break;
    case 'baseten':
    case 'heygen':
    case 'liquid':
    case 'scaledown':
    case 'subquadratic':
      // Decision adapters for these providers accept no provider-specific options.
      break;
  }
  return out;
}

function buildExtractionOptionsForProvider(
  provider: string,
): Record<string, GatewayNamespaceProviderOptions> {
  if (provider === 'scaledown') {
    return {
      scaledown: {
        threshold: true,
      },
    };
  }
  return {};
}

function buildImageOptionsForProvider(
  provider: string,
): Record<string, GatewayNamespaceProviderOptions> {
  const out: Record<string, GatewayNamespaceProviderOptions> = {};
  switch (provider) {
    case 'openai':
      out.openai = {
        quality: true,
        background: true,
        outputFormat: true,
        complexity: true,
        outputCompression: true,
        user: GATEWAY_CONDITIONS.safetyIdOverridden,
        safetyIdentifier: GATEWAY_CONDITIONS.safetyIdOverridden,
        style: true,
        frameCount: true,
        frameDurationMs: true,
        moderation: true,
        inputFidelity: { condition: 'Image edit requests only.' },
        markup: { condition: 'Image edit requests only.' },
      };
      break;
    case 'meta':
      out.openai = {
        quality: true,
        background: true,
        outputFormat: true,
        outputCompression: true,
        user: GATEWAY_CONDITIONS.safetyIdOverridden,
      };
      out.meta = {
        model: false,
        user: false,
        promptUpsampling: GATEWAY_CONDITIONS.metaImagePassthrough,
      };
      break;
    case 'azure':
      out.azure = {
        api: true,
        autoAspectRatio: true,
        webGrounding: false,
        background: true,
      };
      break;
    case 'bfl':
      out.blackForestLabs = {
        resolution: 'unknown',
        grounding: 'unknown',
        version: 'unknown',
        mode: 'unknown',
        imagePrompt: 'unknown',
        imagePromptStrength: 'unknown',
        inputImage: 'unknown',
        inputImage2: 'unknown',
        inputImage3: 'unknown',
        inputImage4: 'unknown',
        inputImage5: 'unknown',
        inputImage6: 'unknown',
        inputImage7: 'unknown',
        inputImage8: 'unknown',
        inputImage9: 'unknown',
        inputImage10: 'unknown',
        outputFormat: 'unknown',
        promptUpsampling: 'unknown',
        raw: 'unknown',
        safetyTolerance: 'unknown',
        steps: 'unknown',
        guidance: 'unknown',
        width: 'unknown',
        height: 'unknown',
        pollIntervalMillis: 'unknown',
        pollTimeoutMillis: 'unknown',
        webhookUrl: 'unknown',
        webhookSecret: 'unknown',
      };
      break;
    case 'prodia':
      out.prodia = {
        width: true,
        height: true,
        steps: true,
        loras: true,
        progressive: true,
        stylePreset: true,
      };
      break;
    case 'bytedance':
      out.bytedance = {
        watermark: 'unknown',
        outputFormat: 'unknown',
        size: 'unknown',
        sequentialImageGeneration: 'unknown',
        maxImages: 'unknown',
        optimizePromptMode: 'unknown',
      };
      break;
    case 'minimax':
      out.minimax = {
        area: true,
        disablePromptEnhanced: {
          condition: 'Text-to-image requests only.',
        },
        outputCompression: {
          condition: 'JPEG or WebP output only.',
        },
        outputFormat: true,
      };
      break;
    case 'recraft':
      out.recraft = {
        background: true,
        output_compression: true,
        output_format: true,
        quality: true,
        response_format: GATEWAY_CONDITIONS.recraftResponseFormatDefault,
        size: true,
      };
      break;
    case 'xai': {
      const xaiImg: GatewayNamespaceProviderOptions = {
        aspect_ratio: true,
        output_format: {
          condition:
            'jpeg output is verified at default resolution; requesting png there still returns JPEG.',
        },
        sync_mode: true,
        resolution: true,
        quality: true,
        user: true,
        responseFormat: true,
        storageOptions: GATEWAY_CONDITIONS.strippedOnSystem,
      };
      out.xai = xaiImg;
      out.spacexai = xaiImg;
      break;
    }
    case 'topaz':
      out.topaz = {
        cropToFill: true,
        enhancementStrength: true,
        grain: true,
        grainDensity: true,
        grainModel: true,
        grainSize: true,
        grainStrength: true,
        inputHeight: true,
        inputWidth: true,
        outputFormat: true,
        outputHeight: true,
        outputWidth: true,
        pollIntervalMillis: true,
        pollTimeoutMillis: true,
        webhookUrl: true,
      };
      break;
    default:
      out[provider] = {
        background: true,
        output_compression: true,
        output_format: true,
        quality: true,
        size: true,
      };
      break;
  }
  return out;
}

function buildVideoOptionsForProvider(
  provider: string,
  spec: GatewayModelSpec,
): Record<string, GatewayNamespaceProviderOptions> {
  const out: Record<string, GatewayNamespaceProviderOptions> = {};
  switch (provider) {
    case 'alibaba':
      out.alibaba = {
        audio: true,
        audioUrl: true,
        media: true,
        negativePrompt: true,
        outputFormat: true,
        pollIntervalMs: true,
        pollTimeoutMs: true,
        promptExtend: true,
        ratio: true,
        referenceTaskType: true,
        referenceUrls: {
          condition:
            'Reference-to-video generation using the legacy media protocol.',
        },
        returnLastFrame: true,
        shotType: true,
        watermark: true,
      };
      break;
    case 'bfl':
      out.blackForestLabs = {
        resolution: 'unknown',
        aspectRatio: 'unknown',
        keyframes: 'unknown',
        safetyTolerance: 'unknown',
        draft: 'unknown',
        draftCache: 'unknown',
        version: 'unknown',
        mode: 'unknown',
      };
      break;
    case 'bytedance':
      out.bytedance = {
        watermark: 'unknown',
        generateAudio: 'unknown',
        cameraFixed: 'unknown',
        returnLastFrame: 'unknown',
        serviceTier: GATEWAY_CONDITIONS.byteDanceVideoNoFlex,
        draft: 'unknown',
        lastFrameImage: 'unknown',
        referenceImages: 'unknown',
        referenceVideos: 'unknown',
        referenceAudio: 'unknown',
        pollIntervalMs: 'unknown',
        pollTimeoutMs: 'unknown',
      };
      break;
    case 'tencent': {
      const tencentVideo: GatewayNamespaceProviderOptions = {
        assets: true,
        audio: true,
        characterOrientation: true,
        elements: true,
        enhancePrompt: true,
        enhanceSwitch: true,
        extInfo: true,
        externalTaskId: true,
        inputComplianceCheck: true,
        inputRegion: true,
        multiShot: true,
        negativePrompt: true,
        offPeak: true,
        outputComplianceCheck: true,
        personGeneration: true,
        referenceVideoType: true,
        resolution: true,
        sceneType: true,
        sessionContext: true,
        sessionId: true,
        tasksPriority: true,
        voices: true,
        watermark: true,
      };
      out.tencent = tencentVideo;
      break;
    }
    case 'vertex': {
      const veoOpts: GatewayNamespaceProviderOptions = {
        pollIntervalMs: true,
        pollTimeoutMs: true,
        personGeneration: true,
        negativePrompt: true,
        generateAudio: true,
        gcsOutputDirectory: GATEWAY_CONDITIONS.byokOnlyResource,
        referenceImages: true,
      };
      out.googleVertex = veoOpts;
      out.vertex = veoOpts;
      break;
    }
    case 'heygen':
      out.heygen = {
        mode: 'unknown',
        resolution: 'unknown',
        promptEnhancement: 'unknown',
        image: 'unknown',
        referenceImages: 'unknown',
        referenceVideos: GATEWAY_CONDITIONS.heyGenRefVideos,
        referenceAudio: 'unknown',
        pollIntervalMillis: false,
        pollTimeoutMillis: false,
      };
      break;
    case 'klingai':
      out.klingai = {
        aspectRatio: 'unknown',
        audio: 'unknown',
        callbackUrl: 'unknown',
        cameraControl: 'unknown',
        cfgScale: 'unknown',
        characterOrientation: 'unknown',
        contents: 'unknown',
        dynamicMasks: 'unknown',
        elementList: 'unknown',
        elements: 'unknown',
        endpoint: 'unknown',
        externalTaskId: 'unknown',
        imageTail: 'unknown',
        keepOriginalSound: 'unknown',
        mode: 'unknown',
        multiPrompt: 'unknown',
        multiShot: 'unknown',
        negativePrompt: 'unknown',
        pollIntervalMs: 'unknown',
        pollTimeoutMs: 'unknown',
        referenceVideoType: 'unknown',
        resolution: 'unknown',
        shotType: 'unknown',
        sound: 'unknown',
        staticMask: 'unknown',
        videoUrl: 'unknown',
        voiceList: 'unknown',
        watermarkEnabled: 'unknown',
      };
      break;
    case 'minimax':
      out.minimax = {
        aigcWatermark: true,
        pollIntervalMs: true,
        pollTimeoutMs: true,
        ratio: true,
        referenceAudioUrls: true,
        resolution: true,
      };
      break;
    case 'xai': {
      const xaiVideo: GatewayNamespaceProviderOptions = {
        mode: true,
        videoUrl: true,
        referenceImageUrls: true,
        referenceVoiceIds: true,
        keyframes: true,
        storageOptions: GATEWAY_CONDITIONS.strippedOnSystem,
        user: true,
        output: GATEWAY_CONDITIONS.xaiVideoOutputNoUpload,
        pollIntervalMs: true,
        pollTimeoutMs: true,
        resolution: true,
      };
      out.xai = xaiVideo;
      out.spacexai = xaiVideo;
      break;
    }
    case 'topaz':
      out.topaz = {
        additionalFilters: true,
        auto: true,
        blur: true,
        compression: true,
        details: true,
        fieldOrder: true,
        filter: {
          condition:
            'Overrides typed filter settings, including model selection; support depends on the resulting model.',
        },
        focusFixLevel: true,
        grain: true,
        grainSigma: true,
        grainSize: true,
        grainType: true,
        halo: true,
        noise: true,
        output: true,
        preblur: true,
        prenoise: true,
        recoverOriginalDetailValue: true,
        sharpness: true,
        source: true,
        videoBitDepth: true,
        videoCodec: true,
        videoProfile: true,
        videoType: true,
        watermark: true,
      };
      break;
  }
  if (
    spec.providers.includes('tencent') &&
    spec.providers.includes('bytedance')
  ) {
    out.bytedance = mergeOptions(out.bytedance ?? {}, {
      watermark: GATEWAY_CONDITIONS.tencentVideoMapped,
      generateAudio: GATEWAY_CONDITIONS.tencentVideoMapped,
    });
  }
  return out;
}

function buildRealtimeOptionsForProvider(
  provider: string,
  spec: GatewayModelSpec,
): Record<string, GatewayNamespaceProviderOptions> {
  if (provider === 'openai' && spec.openaiLive === true) {
    return {
      openai: {
        client: true,
        delegation: true,
        input: true,
        store: GATEWAY_CONDITIONS.storeForcedFalse,
        voice: true,
      },
    };
  }
  if (provider === 'google') {
    return {
      google: {
        translationConfig: false,
        thinkingConfig: spec.reasoning === true,
        defaultToolBehavior:
          spec.reasoning === true
            ? {
                condition:
                  'Background-reasoning Live models accept only NON_BLOCKING.',
              }
            : true,
      },
    };
  }
  // Standard OpenAI Realtime, ElevenLabs Realtime, and xAI Realtime accept no upstream providerOptions schema keys.
  return {};
}

function buildRerankingOptionsForProvider(
  provider: string,
): Record<string, GatewayNamespaceProviderOptions> {
  const out: Record<string, GatewayNamespaceProviderOptions> = {};
  switch (provider) {
    case 'cohere':
      out.cohere = {
        maxTokensPerDoc: true,
        priority: true,
        relevantSpans: true,
      };
      break;
    case 'bedrock': {
      const bedrockRerank: GatewayNamespaceProviderOptions = {
        nextToken: true,
        additionalModelRequestFields: true,
      };
      out.amazonBedrock = bedrockRerank;
      out.bedrock = bedrockRerank;
      break;
    }
    case 'voyage':
      out.voyage = {
        returnDocuments: 'unknown',
        truncation: 'unknown',
      };
      break;
  }
  return out;
}

function buildSpeechOptionsForProvider(
  provider: string,
): Record<string, GatewayNamespaceProviderOptions> {
  const out: Record<string, GatewayNamespaceProviderOptions> = {};
  switch (provider) {
    case 'assemblyai':
      out.assemblyai = {
        bitRate: { condition: 'MP3 output only.' },
        container: { condition: 'Requires a pcm_* encoding.' },
        encoding: true,
        sampleRate: true,
      };
      break;
    case 'elevenlabs':
      out.elevenlabs = {
        applyLanguageTextNormalization: true,
        applyTextNormalization: true,
        compositionPlan: false,
        dialogue: false,
        durationSeconds: false,
        enableLogging: true,
        forceInstrumental: false,
        inputs: { condition: 'Non-streaming text-to-dialogue only.' },
        languageCode: true,
        loop: false,
        musicLengthMs: false,
        nextRequestIds: true,
        nextText: true,
        previousRequestIds: true,
        previousText: true,
        promptInfluence: false,
        pronunciationDictionaryLocators: true,
        seed: true,
        streaming: { condition: 'Streaming speech only.' },
        voiceSettings: true,
        withTimestamps: true,
      };
      break;
    case 'fish-audio':
      out.fishAudio = {
        chunkLength: true,
        conditionOnPreviousChunks: true,
        earlyStopThreshold: true,
        features: true,
        latency: true,
        maxNewTokens: true,
        minChunkLength: true,
        mp3Bitrate: { condition: 'MP3 output only.' },
        normalize: true,
        normalizeLoudness: true,
        opusBitrate: { condition: 'Opus output only.' },
        referenceId: {
          condition:
            'A string selects one voice; arrays require a multi-speaker S2 Pro model and speaker tokens in the prompt.',
        },
        repetitionPenalty: true,
        sampleRate: true,
        temperature: true,
        topP: true,
        volume: true,
      };
      break;
    case 'google':
      out.google = {
        speechMetadata: true,
        turns: true,
        multiSpeakerVoiceConfig: true,
      };
      break;
    case 'vertex': {
      const speechOpts: GatewayNamespaceProviderOptions = {
        speechMetadata: true,
        turns: true,
        multiSpeakerVoiceConfig: true,
      };
      out.googleVertex = speechOpts;
      out.vertex = speechOpts;
      out.google = speechOpts;
      break;
    }
    case 'azure':
      out.azure = {
        api: true,
        style: {
          condition: 'Supported styles depend on the selected voice and model.',
        },
        styleDegree: { condition: 'Requires a supported speaking style.' },
      };
      break;
    case 'inworld':
      out.inworld = {
        sampleRate: true,
        bitRate: {
          condition: 'Applies to compressed formats (MP3 and OGG_OPUS) only.',
        },
        deliveryMode: true,
        temperature: false,
        timestampType: true,
        applyTextNormalization: true,
        enhanceGeneration: true,
        synthesisContext: true,
        enableCustomPronunciation: true,
        pronunciationDictionarySettings: true,
        lipsyncConfig: true,
      };
      break;
    case 'mistral':
      out.mistral = {
        expressiveness: true,
        phonemeHints: true,
        refAudio: {
          condition: 'Reference audio must be at most 30 seconds long.',
        },
      };
      break;
    case 'openai':
      out.openai = {
        instructions: true,
        speed: true,
      };
      break;
    case 'xai':
      // Note: Gateway does NOT fold `spacexai` -> `xai` on speech endpoints.
      out.xai = {
        sampleRate: true,
        bitRate: { condition: 'Only supported for MP3 output.' },
        optimizeStreamingLatency: true,
        textNormalization: true,
        withTimestamps: true,
        replace: true,
      };
      break;
  }
  return out;
}

function buildTranscriptionOptionsForProvider(
  provider: string,
): Record<string, GatewayNamespaceProviderOptions> {
  const out: Record<string, GatewayNamespaceProviderOptions> = {};
  switch (provider) {
    case 'assemblyai':
      out.assemblyai = {
        audioEndAt: true,
        audioStartFrom: true,
        autoChapters: GATEWAY_CONDITIONS.assemblyAiBilledAddon,
        autoHighlights: GATEWAY_CONDITIONS.assemblyAiBilledAddon,
        boostParam: false,
        contentSafety: GATEWAY_CONDITIONS.assemblyAiBilledAddon,
        contentSafetyConfidence: true,
        customSpelling: true,
        disfluencies: true,
        domain: GATEWAY_CONDITIONS.assemblyAiBilledAddon,
        entityDetection: GATEWAY_CONDITIONS.assemblyAiBilledAddon,
        filterProfanity: GATEWAY_CONDITIONS.assemblyAiBilledAddon,
        formatText: true,
        iabCategories: GATEWAY_CONDITIONS.assemblyAiBilledAddon,
        keytermsPrompt: GATEWAY_CONDITIONS.assemblyAiBilledAddon,
        languageCode: true,
        languageConfidenceThreshold: true,
        languageDetection: true,
        languageDetectionOptions: true,
        multichannel: true,
        prompt: GATEWAY_CONDITIONS.assemblyAiBilledAddon,
        punctuate: true,
        redactPii: GATEWAY_CONDITIONS.assemblyAiBilledAddon,
        redactPiiAudio: GATEWAY_CONDITIONS.assemblyAiBilledAddon,
        redactPiiAudioOptions: { condition: 'Requires redactPiiAudio (BYOK).' },
        redactPiiAudioQuality: true,
        redactPiiPolicies: true,
        redactPiiReturnUnredacted: { condition: 'Requires redactPii (BYOK).' },
        redactPiiSub: true,
        redactStaticEntities: { condition: 'Requires redactPii (BYOK).' },
        removeAudioTags: true,
        sentimentAnalysis: GATEWAY_CONDITIONS.assemblyAiBilledAddon,
        speakerLabels: GATEWAY_CONDITIONS.assemblyAiBilledAddon,
        speakerOptions: true,
        speakersExpected: true,
        speechThreshold: true,
        streaming: false,
        summarization: GATEWAY_CONDITIONS.assemblyAiBilledAddon,
        summaryModel: true,
        summaryType: true,
        temperature: true,
        webhookAuthHeaderName: GATEWAY_CONDITIONS.assemblyAiBilledAddon,
        webhookAuthHeaderValue: GATEWAY_CONDITIONS.assemblyAiBilledAddon,
        webhookUrl: GATEWAY_CONDITIONS.assemblyAiBilledAddon,
        wordBoost: false,
      };
      break;
    case 'elevenlabs':
      out.elevenlabs = {
        diarize: true,
        fileFormat: true,
        languageCode: true,
        numSpeakers: true,
        sourceUrl: true,
        streaming: false,
        tagAudioEvents: true,
        timestampsGranularity: true,
      };
      break;
    case 'fish-audio':
      out.fishAudio = {
        ignoreTimestamps: true,
        language: {
          condition: 'A hint only; automatic detection remains authoritative.',
        },
      };
      break;
    case 'google':
      out.google = {
        languageCodes: true,
        customVocabulary: true,
        wordTimestamp: true,
        diarization: true,
        mode: true,
        streaming: true,
      };
      break;
    case 'azure':
      out.azure = {
        api: true,
        language: { condition: 'Requires the MAI streaming API override.' },
        timestamps: true,
        transcribeStyle: true,
        locales: true,
        diarization: true,
        phraseList: true,
      };
      break;
    case 'inworld':
      out.inworld = {
        audioEncoding: true,
        language: {
          condition:
            'A hint only. The model detects the spoken language without returning a language code.',
        },
        sampleRate: true,
        numberOfChannels: true,
        prompts: true,
        includeWordTimestamps: true,
        voiceProfile: true,
      };
      break;
    case 'mistral':
      out.mistral = {
        contextBias: true,
        diarize: true,
        language: true,
        returnLanguage: {
          condition: 'Only supported when language is not pinned.',
        },
        speakerReferences: false,
        targetStreamingDelayMs: false,
        temperature: true,
        timestampGranularities: {
          condition: 'Supported granularities: segment.',
        },
        turnDetection: false,
      };
      break;
    case 'openai':
      out.openai = {
        include: true,
        language: true,
        languages: true,
        keywords: true,
        prompt: true,
        temperature: true,
        timestampGranularities: true,
        responseFormat: true,
        chunkingStrategy: true,
        streaming: true,
      };
      break;
    case 'xai':
      // Note: Gateway does NOT fold `spacexai` -> `xai` on transcription endpoints.
      out.xai = {
        audioFormat: {
          condition: 'Opus encoding is supported for streaming requests only.',
        },
        channels: true,
        diarize: true,
        fillerWords: true,
        format: {
          condition:
            'Requires language and a request/response transcription request.',
        },
        keyterm: true,
        language: true,
        multichannel: true,
        sampleRate: true,
        streaming: { condition: 'Only supported for streaming transcription.' },
        vadThreshold: true,
      };
      break;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Unified entry builder
// ---------------------------------------------------------------------------

/**
 * Builds a `GatewayModelCatalogEntry` from a compact per-model spec, combining
 * Gateway-level options with every serving/reconciled upstream provider
 * namespace and applying per-model overrides.
 */
export function buildGatewayModelEntry(
  modelId: string,
  type: GatewayModelType,
  rowSpec: GatewayModelRowSpec,
): GatewayModelCatalogEntry {
  const spec: GatewayModelSpec = { type, ...rowSpec };
  const namespaces: Record<string, GatewayNamespaceProviderOptions> = {
    gateway: buildGatewayNamespaceOptions(spec),
  };

  if (spec.type === 'language') {
    const isAnthropicFamily =
      spec.providers.includes('anthropic') ||
      spec.bedrockAnthropic === true ||
      spec.vertexAnthropic === true ||
      spec.providers.includes('claudeaws');
    const isClaude5Or55 =
      modelId.startsWith('anthropic/claude-fable-5') ||
      modelId.startsWith('anthropic/claude-opus-5') ||
      modelId.startsWith('anthropic/claude-sonnet-5.5') ||
      modelId.startsWith('anthropic/claude-haiku-5.5');
    const anthropicMultiProvider = spec.providers.length > 1;

    if (isAnthropicFamily) {
      const anthropicOpts = mergeOptions(
        buildAnthropicLanguageOptions(
          spec,
          anthropicMultiProvider,
          isClaude5Or55,
        ),
        spec.overrides?.anthropic,
      );
      namespaces.anthropic = anthropicOpts;
      if (spec.bedrockAnthropic) {
        namespaces.bedrock =
          buildBedrockAnthropicNamespaceOptions(anthropicOpts);
      }
      if (spec.vertexAnthropic) {
        const vertexAnthropicOpts =
          buildVertexAnthropicNamespaceOptions(anthropicOpts);
        namespaces.googleVertex = vertexAnthropicOpts;
        namespaces.vertex = vertexAnthropicOpts;
      }
      if (spec.providers.includes('claudeaws')) {
        const claudeAwsOpts = buildClaudeAwsNamespaceOptions(anthropicOpts);
        namespaces.claudeaws = claudeAwsOpts;
        namespaces['anthropic-aws'] = claudeAwsOpts;
      }
    }

    for (const provider of spec.providers) {
      if (
        provider === 'anthropic' ||
        provider === 'claudeaws' ||
        (provider === 'bedrock' && spec.bedrockAnthropic) ||
        (provider === 'vertex' && spec.vertexAnthropic)
      ) {
        continue;
      }

      switch (provider) {
        case 'openai':
          namespaces.openai = buildOpenAILanguageOptions(spec, 'openai');
          break;
        case 'azure':
          if (spec.azureDeepSeek) {
            namespaces.azure = buildDeepSeekLanguageOptions(spec, true);
            namespaces.openai = {
              reasoningEffort:
                spec.reasoning === true
                  ? GATEWAY_CONDITIONS.azureDeepSeekOpenAICopy
                  : false,
              reasoningSummary: GATEWAY_CONDITIONS.azureDeepSeekOpenAICopy,
              strictJsonSchema: GATEWAY_CONDITIONS.azureDeepSeekOpenAICopy,
              user: GATEWAY_CONDITIONS.azureDeepSeekOpenAICopy,
            };
          } else {
            namespaces.azure = buildOpenAILanguageOptions(spec, 'azure');
            if (!namespaces.openai) {
              namespaces.openai = buildOpenAILanguageOptions(spec, 'openai');
            }
          }
          break;
        case 'bedrock':
          if (spec.bedrockMantle) {
            if (!namespaces.openai) {
              namespaces.openai = buildOpenAILanguageOptions(spec, 'mantle');
            }
          } else {
            const converse = buildBedrockConverseOptions(spec);
            namespaces.amazonBedrock = converse;
            namespaces.bedrock = converse;
          }
          break;
        case 'google':
          if (spec.geminiInteractions) {
            namespaces.google = buildGoogleInteractionsOptions(spec);
          } else {
            namespaces.google = buildGoogleGenerateContentOptions(
              spec,
              'google',
            );
          }
          break;
        case 'vertex':
          if (spec.geminiInteractions) {
            // Interactions adapter reads `google` only, even when served by Vertex.
            namespaces.google = buildGoogleInteractionsOptions(spec);
          } else if (spec.vertexMaas) {
            const maasOpts = buildOpenAICompatibleLanguageOptions(spec, {
              chat_template_kwargs: spec.reasoning === true,
            });
            namespaces.vertex = maasOpts;
            namespaces.openaiCompatible = maasOpts;
          } else if (spec.vertexXai) {
            const vxaiOpts = buildOpenAICompatibleLanguageOptions(spec);
            namespaces.googleVertex = vxaiOpts;
            namespaces.openaiCompatible = vxaiOpts;
          } else {
            const vertexGemini = buildGoogleGenerateContentOptions(
              spec,
              'vertex',
            );
            namespaces.googleVertex = vertexGemini;
            namespaces.vertex = vertexGemini;
            if (!namespaces.google) {
              namespaces.google = buildGoogleGenerateContentOptions(
                spec,
                'google',
              );
            }
          }
          break;
        case 'xai': {
          const xaiOpts = buildXaiLanguageOptions(spec);
          namespaces.xai = xaiOpts;
          namespaces.spacexai = xaiOpts;
          break;
        }
        case 'alibaba':
          namespaces.alibaba = buildAlibabaLanguageOptions(spec);
          break;
        case 'deepseek':
          namespaces.deepseek = buildDeepSeekLanguageOptions(spec, false);
          break;
        case 'mistral':
          namespaces.mistral = buildMistralLanguageOptions(spec);
          break;
        case 'cohere':
          namespaces.cohere = buildCohereLanguageOptions(spec);
          break;
        case 'perplexity':
          namespaces.perplexity = buildPerplexityLanguageOptions(spec);
          break;
        case 'groq':
          namespaces.groq = buildGroqLanguageOptions(spec);
          break;
        case 'fireworks':
          namespaces.fireworks = buildFireworksLanguageOptions(spec);
          namespaces.openaiCompatible =
            buildOpenAICompatibleLanguageOptions(spec);
          break;
        case 'deepinfra':
          namespaces.deepinfra = buildDeepInfraLanguageOptions(spec);
          namespaces.openaiCompatible =
            buildOpenAICompatibleLanguageOptions(spec);
          break;
        case 'cerebras':
          namespaces.cerebras = buildCerebrasLanguageOptions(spec);
          namespaces.openaiCompatible =
            buildOpenAICompatibleLanguageOptions(spec);
          break;
        case 'moonshotai':
          namespaces.moonshotai = buildMoonshotAiLanguageOptions(spec);
          break;
        case 'minimax': {
          const mmOpts = buildMiniMaxLanguageOptions(spec);
          namespaces.minimax = mmOpts;
          if (!namespaces.anthropic) {
            namespaces.anthropic = mmOpts;
          }
          break;
        }
        case 'zai':
          namespaces.zai = buildZaiLanguageOptions(spec);
          namespaces.openaiCompatible =
            buildOpenAICompatibleLanguageOptions(spec);
          break;
        case 'friendli': {
          const friendliOpts = buildFriendliLanguageOptions(spec);
          namespaces.friendli = friendliOpts;
          namespaces.friendliai = friendliOpts;
          namespaces.openaiCompatible =
            buildOpenAICompatibleLanguageOptions(spec);
          break;
        }
        case 'meta':
          namespaces.openai = buildOpenAILanguageOptions(spec, 'meta');
          break;
        case 'humansand':
          namespaces.openai = buildOpenAILanguageOptions(spec, 'humansand');
          break;
        case 'sakana':
          namespaces.openai = buildOpenAILanguageOptions(spec, 'sakana');
          break;
        case 'quiverai':
          namespaces.quiverai = buildOpenResponsesLanguageOptions(spec);
          break;
        case 'stealth':
          namespaces.stealth = {
            safetyIdentifier: GATEWAY_CONDITIONS.stealthPolicyAllowlisted,
            user: GATEWAY_CONDITIONS.stealthPolicyAllowlisted,
          };
          break;
        case 'reflection': {
          const reflOpts = buildOpenAICompatibleLanguageOptions(spec, {
            safety_identifier: GATEWAY_CONDITIONS.safetyIdOverridden,
          });
          namespaces.reflection = reflOpts;
          namespaces.openaiCompatible =
            buildOpenAICompatibleLanguageOptions(spec);
          break;
        }
        default: {
          const compatOpts = buildOpenAICompatibleLanguageOptions(spec);
          namespaces[provider] = compatOpts;
          const camel = toCamelCase(provider);
          if (camel !== provider) {
            namespaces[camel] = compatOpts;
          }
          namespaces.openaiCompatible = compatOpts;
          break;
        }
      }
    }
  } else {
    for (const provider of spec.providers) {
      let built: Record<string, GatewayNamespaceProviderOptions> = {};
      switch (spec.type) {
        case 'embedding':
          built = buildEmbeddingOptionsForProvider(provider, spec);
          break;
        case 'decision':
          built = buildDecisionOptionsForProvider(provider, spec);
          break;
        case 'extraction':
          built = buildExtractionOptionsForProvider(provider);
          break;
        case 'image':
          built = buildImageOptionsForProvider(provider);
          break;
        case 'video':
          built = buildVideoOptionsForProvider(provider, spec);
          break;
        case 'realtime':
          built = buildRealtimeOptionsForProvider(provider, spec);
          break;
        case 'reranking':
          built = buildRerankingOptionsForProvider(provider);
          break;
        case 'speech':
          built = buildSpeechOptionsForProvider(provider);
          break;
        case 'transcription':
          built = buildTranscriptionOptionsForProvider(provider);
          break;
      }
      for (const [ns, opts] of Object.entries(built)) {
        namespaces[ns] = namespaces[ns] ? { ...namespaces[ns], ...opts } : opts;
      }
    }
  }

  // Apply per-model overrides cleanly on top of base profiles.
  if (spec.overrides) {
    for (const [ns, patch] of Object.entries(spec.overrides)) {
      namespaces[ns] = mergeOptions(namespaces[ns] ?? {}, patch);
    }
    // Mirror xai overrides onto spacexai alias when present.
    if (spec.overrides.xai && namespaces.spacexai && !spec.overrides.spacexai) {
      namespaces.spacexai = mergeOptions(
        namespaces.spacexai,
        spec.overrides.xai,
      );
    }
    // Mirror google overrides onto vertex/googleVertex for generateContent models.
    if (
      spec.overrides.google &&
      !spec.geminiInteractions &&
      namespaces.vertex &&
      !spec.overrides.vertex
    ) {
      const vertexSafe = Object.fromEntries(
        Object.entries(spec.overrides.google).filter(
          ([k]) =>
            k !== 'serviceTier' &&
            k !== 'sharedRequestType' &&
            k !== 'labels' &&
            k !== 'audioTimestamp' &&
            k !== 'streamFunctionCallArguments',
        ),
      );
      namespaces.vertex = mergeOptions(namespaces.vertex, vertexSafe);
      if (namespaces.googleVertex && !spec.overrides.googleVertex) {
        namespaces.googleVertex = mergeOptions(
          namespaces.googleVertex,
          vertexSafe,
        );
      }
    }
    // Mirror openai overrides onto azure for Azure OpenAI models (preserving azure precedence).
    if (
      spec.overrides.openai &&
      namespaces.azure &&
      !spec.azureDeepSeek &&
      !spec.azureMai &&
      !spec.overrides.azure
    ) {
      const azureSafe = Object.fromEntries(
        Object.entries(spec.overrides.openai).filter(
          ([k]) => k !== 'serviceTier',
        ),
      );
      namespaces.azure = mergeOptions(namespaces.azure, azureSafe);
    }
  }

  return {
    type: spec.type,
    providers: spec.providers,
    providerOptions: namespaces,
  };
}
