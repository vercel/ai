import { describe, expect, it } from 'vitest';
import {
  gatewayModelCatalog,
  gatewayModelDefinitions,
  gatewayProviderOptions,
  getGatewayModelEntry,
  type GatewayModelRowSpec,
  type GatewayModelSpec,
  type GatewayModelType,
} from './gateway-model-catalog';
import { buildGatewayModelEntry } from './gateway-model-catalog-options';
import { gatewayModelCapabilities } from './index';

describe('gatewayModelCapabilities', () => {
  it('exposes each model through its operation with public capabilities and resolved options', () => {
    const internalFields = [
      'overrides',
      'autoCache',
      'geminiInteractions',
      'bedrockMantle',
      'bedrockAnthropic',
      'vertexAnthropic',
      'vertexMaas',
      'vertexXai',
      'azureDeepSeek',
      'azureMai',
      'azureTypesafe',
      'openaiLive',
      'router',
    ] as const;

    for (const [modelId, entry] of Object.entries(gatewayModelCatalog)) {
      const models: Readonly<Record<string, GatewayModelRowSpec>> =
        gatewayModelDefinitions[entry.type];
      const row = models[modelId];
      const capabilities = {
        providers: [...row.providers],
        ...(row.variant !== undefined ? { variant: row.variant } : {}),
        ...(row.reasoning !== undefined ? { reasoning: row.reasoning } : {}),
        ...(row.fast !== undefined ? { fast: row.fast } : {}),
        ...(row.tiers !== undefined ? { tiers: { ...row.tiers } } : {}),
      };

      const result = gatewayModelCapabilities(modelId);
      expect(result).toEqual({
        provider: 'gateway',
        modelId,
        endpoints: {
          [entry.type]: {
            operation: entry.type,
            capabilities,
            providerOptions: entry.providerOptions,
          },
        },
      });

      const returnedCapabilities = result?.endpoints[entry.type]?.capabilities;
      for (const field of internalFields) {
        expect(returnedCapabilities).not.toHaveProperty(field);
      }
    }
  });

  it('returns isolated clones so caller mutations do not corrupt the catalog', () => {
    // Any language model with OpenAI service tiers and a conditional `store`
    // exercises every mutable shape, so the test does not depend on one model.
    const languageRows: Readonly<Record<string, GatewayModelRowSpec>> =
      gatewayModelDefinitions.language;
    const modelId = Object.keys(languageRows).find(
      id =>
        languageRows[id].tiers?.openai !== undefined &&
        typeof getGatewayModelEntry(id)?.providerOptions.openai?.store ===
          'object',
    );
    expect(modelId).toBeDefined();
    const first = gatewayModelCapabilities(modelId!);
    expect(first).toBeDefined();
    const endpoint = first!.endpoints.language!;
    const originalTier = endpoint.capabilities.tiers?.openai;
    const originalStore = structuredClone(
      endpoint.providerOptions.openai.store,
    );

    (endpoint.capabilities.providers as string[]).push('mutated-provider');
    (endpoint.capabilities.tiers as Record<string, string>).openai = 'mutated';
    (endpoint.providerOptions.openai.store as { condition: string }).condition =
      'mutated';
    (endpoint.providerOptions.openai as Record<string, unknown>).extra = true;

    const second = gatewayModelCapabilities(modelId!)?.endpoints.language;
    expect(second?.capabilities.providers).not.toContain('mutated-provider');
    expect(second?.capabilities.tiers?.openai).toBe(originalTier);
    expect(second?.providerOptions.openai.store).toEqual(originalStore);
    expect(second?.providerOptions.openai).not.toHaveProperty('extra');
  });

  it('returns undefined for unlisted IDs', () => {
    expect(gatewayModelCapabilities('unknown/model')).toBeUndefined();
    expect(gatewayModelCapabilities('constructor')).toBeUndefined();
  });
});

describe('gatewayModelCatalog', () => {
  it('covers every model ID declared in gatewayModelDefinitions with a 1:1 bijection', () => {
    const allIds = new Set<string>();
    for (const [type, models] of Object.entries(
      gatewayModelDefinitions,
    ) as Array<
      [GatewayModelType, Readonly<Record<string, GatewayModelRowSpec>>]
    >) {
      for (const id of Object.keys(models)) {
        allIds.add(id);
        const entry = getGatewayModelEntry(id);
        expect(entry, `missing catalog entry for ${id}`).toBeDefined();
        expect(entry?.type).toBe(type);
        // Routers pick a member model per request and advertise no options.
        if (models[id].router === true) {
          expect(entry?.providerOptions).toEqual({});
          continue;
        }
        expect(
          entry?.providers.length,
          `no providers for ${id}`,
        ).toBeGreaterThan(0);
        expect(entry?.providerOptions.gateway).toBeDefined();
      }
    }

    expect(allIds.size).toBeGreaterThan(0);
    expect(Object.keys(gatewayModelCatalog).length).toBe(allIds.size);
    for (const id of Object.keys(gatewayModelCatalog)) {
      expect(allIds.has(id), `extra catalog entry ${id}`).toBe(true);
    }
  });

  it('uses only valid ModelCapability values across every namespace and option', () => {
    for (const [id, entry] of Object.entries(gatewayModelCatalog)) {
      for (const [namespace, options] of Object.entries(
        entry.providerOptions,
      )) {
        for (const [option, capability] of Object.entries(options)) {
          const valid =
            typeof capability === 'boolean' ||
            capability === 'unknown' ||
            (typeof capability === 'object' &&
              capability !== null &&
              typeof capability.condition === 'string' &&
              capability.condition.length > 0);
          expect(
            valid,
            `invalid capability for ${id} -> ${namespace}.${option}`,
          ).toBe(true);
        }
      }
    }
  });

  it('declares gatewayProviderOptions for every modality', () => {
    for (const type of Object.keys(
      gatewayModelDefinitions,
    ) as GatewayModelType[]) {
      expect(gatewayProviderOptions[type]).toBeDefined();
      expect(Object.keys(gatewayProviderOptions[type]).length).toBeGreaterThan(
        0,
      );
    }
  });

  it('returns undefined for unlisted or prototype-inherited keys', () => {
    expect(getGatewayModelEntry('unknown/model')).toBeUndefined();
    expect(getGatewayModelEntry('toString')).toBeUndefined();
    expect(getGatewayModelEntry('constructor')).toBeUndefined();
  });

  it('omits undocumented, entitlement-gated, and removed gateway options', () => {
    const excludedOptions = [
      'hipaaCompliant',
      'transcripts',
      'optIn',
      'allowFallbackFromFree',
      'contextManagement',
      'cacheTtl',
      'cacheAnchorMessageIndex',
    ];

    for (const options of Object.values(gatewayProviderOptions)) {
      for (const key of excludedOptions) {
        expect(options).not.toHaveProperty(key);
      }
    }

    for (const entry of Object.values(gatewayModelCatalog)) {
      for (const key of excludedOptions) {
        expect(entry.providerOptions.gateway ?? {}).not.toHaveProperty(key);
      }
    }
  });
});

// The rule tests below check the catalog row of each model while it is listed,
// and fall back to the row pinned here once the model leaves the upstream model
// list (and therefore the generated catalog), so retiring a model cannot break
// them.
const claude = {
  type: 'language',
  providers: ['anthropic', 'bedrock', 'vertex'],
  reasoning: true,
  fast: true,
  autoCache: 'anthropic',
  bedrockAnthropic: true,
  vertexAnthropic: true,
} as const satisfies GatewayModelSpec;
const claudeWithAws = {
  ...claude,
  providers: ['anthropic', 'bedrock', 'claudeaws', 'vertex'],
} as const satisfies GatewayModelSpec;
const reasoningLanguage = { type: 'language', reasoning: true } as const;
const gpt = {
  ...reasoningLanguage,
  providers: ['azure', 'openai'],
  fast: true,
  tiers: { openai: 'flex+priority' },
} as const satisfies GatewayModelSpec;
const embedding = {
  type: 'embedding',
  providers: ['azure', 'openai'],
} as const;
const geminiLive = { type: 'realtime', providers: ['google'] } as const;
const xai = { providers: ['xai'] } as const;
const openaiLive = {
  type: 'realtime',
  providers: ['openai'],
  openaiLive: true,
} as const;
const openaiTts = {
  type: 'speech',
  providers: ['openai'],
  overrides: { openai: { instructions: false } },
} as const;
const typesafeDecision = {
  type: 'decision',
  providers: ['typesafe-ai'],
} as const;
const inworldSpeech = { type: 'speech', providers: ['inworld'] } as const;
const maiImage = {
  type: 'image',
  providers: ['azure'],
  azureMai: true,
} as const;

const fixtures = {
  'anthropic/claude-fable-5': claude,
  'anthropic/claude-opus-5': claudeWithAws,
  'anthropic/claude-opus-5.6': claudeWithAws,
  'anthropic/claude-sonnet-5.5': claudeWithAws,
  'anthropic/claude-sonnet-5.6': {
    ...claudeWithAws,
    overrides: { anthropic: { fallbacks: false } },
  },
  'anthropic/claude-haiku-5.5': claudeWithAws,
  'anthropic/claude-opus-4.6': claude,
  'anthropic/claude-opus-4.8': claudeWithAws,
  'anthropic/claude-haiku-4.5': {
    ...claudeWithAws,
    overrides: { anthropic: { effort: false, compaction: false } },
  },
  'anthropic/claude-opus-4.6-batch': {
    ...reasoningLanguage,
    providers: ['anthropic'],
    variant: 'batch',
    autoCache: 'anthropic',
  },
  'openai/gpt-5.4': gpt,
  'openai/gpt-4.1': { ...gpt, reasoning: false, tiers: { openai: 'priority' } },
  'openai/gpt-5-nano': { ...gpt, fast: false, tiers: { openai: 'flex' } },
  'openai/gpt-5.6-sol': {
    ...gpt,
    providers: ['azure', 'bedrock', 'openai'],
    autoCache: 'openai',
    bedrockMantle: true,
  },
  'openai/gpt-oss-120b': {
    ...reasoningLanguage,
    providers: ['bedrock', 'groq'],
  },
  'openai/gpt-live-1': openaiLive,
  'openai/gpt-live-1.2': openaiLive,
  'openai/text-embedding-ada-002': {
    ...embedding,
    overrides: { openai: { dimensions: false } },
  },
  'openai/text-embedding-3-small': embedding,
  'openai/tts-1': openaiTts,
  'openai/tts-1-hd': openaiTts,
  'google/gemini-2.5-pro': {
    ...reasoningLanguage,
    providers: ['vertex'],
    tiers: { vertex: 'flex+priority' },
  },
  'google/gemini-helium': {
    ...reasoningLanguage,
    providers: ['google', 'vertex'],
    overrides: {
      google: {
        imageConfig: {
          condition:
            'The Gemini API accepts imageSize, but does not support aspectRatio for this model. Image generation was not verified. 8K imageSize is rejected by Gateway.',
        },
      },
    },
  },
  'google/gemini-omni-flash-preview': {
    ...reasoningLanguage,
    providers: ['vertex'],
    geminiInteractions: true,
  },
  'google/veo-3.1-generate-001': { type: 'video', providers: ['vertex'] },
  'google/gemini-3.8-live': geminiLive,
  'google/gemini-3.8-live-extended-thinking': {
    ...geminiLive,
    reasoning: true,
  },
  'spacexai/grok-4.6': { ...reasoningLanguage, ...xai },
  'spacexai/grok-4.20-non-reasoning': {
    type: 'language',
    providers: ['vertex', 'xai'],
    reasoning: false,
    vertexXai: true,
    overrides: { xai: { reasoningEffort: false } },
  },
  'spacexai/grok-imagine-image': { type: 'image', ...xai },
  'spacexai/grok-imagine-video': { type: 'video', ...xai },
  'spacexai/grok-tts': { type: 'speech', ...xai },
  'spacexai/grok-stt': { type: 'transcription', ...xai },
  'bfl/flux-2-pro': { type: 'image', providers: ['bfl'] },
  'fish-audio/s2-pro': { type: 'speech', providers: ['fish-audio'] },
  'inworld/inworld-tts-2': inworldSpeech,
  'inworld/inworld-tts-2-flash': {
    ...inworldSpeech,
    overrides: {
      inworld: {
        deliveryMode: false,
        temperature: true,
        synthesisContext: {
          condition:
            'Flash supports only previousRequests. Use inworld-tts-2 for reasoning and reasoningContext.',
        },
        enableCustomPronunciation: false,
        pronunciationDictionarySettings: false,
      },
    },
  },
  'inworld/inworld-stt-1': { type: 'transcription', providers: ['inworld'] },
  'microsoft/mai-image-2.6': {
    ...maiImage,
    overrides: { azure: { background: false } },
  },
  'microsoft/mai-image-2.7': {
    ...maiImage,
    overrides: {
      azure: {
        background: {
          condition:
            'Also copied from providerOptions.openai.background when azure.background is unset.',
        },
      },
      openai: {
        background: {
          condition:
            'Copied to azure.background on MAI Image 2.7 when azure.background is unset.',
        },
      },
    },
  },
  'assemblyai/stt-3.7': { type: 'transcription', providers: ['assemblyai'] },
  'bytedance/seedance-2.0': { type: 'video', providers: ['bytedance'] },
  'heygen/heygen-video-1': { type: 'video', providers: ['heygen'] },
  'fireworks/ember-1': { ...reasoningLanguage, providers: ['fireworks'] },
  'perplexity/sonar': { ...reasoningLanguage, providers: ['perplexity'] },
  'stealth/glyph-cluster': { ...reasoningLanguage, providers: ['stealth'] },
  'typesafe-ai/jev': typesafeDecision,
  'typesafe-ai/jev-1.16.0': typesafeDecision,
  'microsoft/decision-1.1': {
    type: 'decision',
    providers: ['azure'],
    azureTypesafe: true,
  },
  'modaic/mo': { type: 'decision', providers: ['modaic'] },
  'nace-ai/drex-max-v1.2': { type: 'decision', providers: ['nace-ai'] },
  'convaiinnovations/laya': { type: 'decision', providers: ['boundless'] },
} as const satisfies Record<string, GatewayModelSpec>;

function entry(modelId: keyof typeof fixtures) {
  const { type, ...pinnedRow } = fixtures[modelId];
  const listedRows: Readonly<Record<string, GatewayModelRowSpec>> =
    gatewayModelDefinitions[type];
  return buildGatewayModelEntry(
    modelId,
    type,
    Object.hasOwn(listedRows, modelId) ? listedRows[modelId] : pinnedRow,
  );
}

describe('buildGatewayModelEntry', () => {
  describe('Anthropic Gateway rules', () => {
    it('maps multi-provider namespaces and Gateway restrictions on Bedrock, Vertex, and Claude on AWS', () => {
      const opusEntry = entry('anthropic/claude-opus-4.6');
      expect(opusEntry.providers).toEqual(
        expect.arrayContaining(['anthropic', 'bedrock', 'vertex']),
      );
      const opus = opusEntry.providerOptions;
      expect(Object.keys(opus)).toEqual(
        expect.arrayContaining([
          'gateway',
          'anthropic',
          'bedrock',
          'googleVertex',
          'vertex',
        ]),
      );
      expect(opus.anthropic.thread).toBe(false);
      for (const option of ['speed', 'inferenceGeo']) {
        expect(opus.anthropic[option]).toMatchObject({
          condition: expect.stringContaining('First-party Anthropic only'),
        });
      }
      for (const option of ['container', 'mcpServers']) {
        expect(opus.anthropic[option]).toMatchObject({
          condition: expect.stringContaining(
            'unsupported on Bedrock and Vertex',
          ),
        });
      }

      // First-party / Anthropic-only options must NOT be enabled on Bedrock or Vertex.
      for (const ns of ['bedrock', 'vertex', 'googleVertex'] as const) {
        for (const option of [
          'speed',
          'inferenceGeo',
          'fallbacks',
          'serviceTier',
          'container',
          'mcpServers',
          'thread',
        ]) {
          expect(opus[ns][option]).toBe(false);
        }
      }
      expect(opus.bedrock.reasoningConfig).toMatchObject({
        condition: expect.stringContaining('Translated'),
      });
      expect(opus.vertex.labels).toMatchObject({
        condition: expect.stringContaining('Vertex'),
      });

      const withAwsEntry = entry('anthropic/claude-opus-4.8');
      expect(withAwsEntry.providers).toContain('claudeaws');
      const withAws = withAwsEntry.providerOptions;
      expect(withAws.claudeaws).toBeDefined();
      expect(withAws['anthropic-aws']).toBeDefined();
      // First-party-only options stay false on claudeaws, while Anthropic-operated options remain available.
      for (const option of ['speed', 'inferenceGeo', 'fallbacks']) {
        expect(withAws.claudeaws[option]).toBe(false);
      }
      for (const option of ['container', 'mcpServers']) {
        expect(withAws.claudeaws[option]).toMatchObject({
          condition: expect.stringContaining('Claude on AWS'),
        });
      }
    });

    it('strips server-side fallbacks on Claude 5 / 5.5 / Fable 5 models', () => {
      for (const id of [
        'anthropic/claude-fable-5',
        'anthropic/claude-opus-5',
        'anthropic/claude-opus-5.6',
        'anthropic/claude-sonnet-5.5',
        'anthropic/claude-sonnet-5.6',
        'anthropic/claude-haiku-5.5',
      ] as const) {
        expect(entry(id).providerOptions.anthropic.fallbacks).toBe(false);
      }
    });

    it('propagates per-model Anthropic capability disables across merged namespaces', () => {
      const haiku = entry('anthropic/claude-haiku-4.5').providerOptions;
      for (const ns of ['anthropic', 'bedrock', 'vertex', 'claudeaws']) {
        expect(haiku[ns].effort).toBe(false);
      }
      expect(haiku.anthropic.compaction).toBe(false);
    });

    it('scopes -batch variants to batch-capable providers and disables ZDR, mcpServers, and sync tiers', () => {
      const batch = entry('anthropic/claude-opus-4.6-batch');
      expect(batch.providers).toEqual(['anthropic']);
      const { anthropic, bedrock, gateway, vertex } = batch.providerOptions;
      expect(bedrock).toBeUndefined();
      expect(vertex).toBeUndefined();
      expect(anthropic.mcpServers).toBe(false);
      expect(gateway.zeroDataRetention).toBe(false);
      expect(gateway.speed).toBe(false);
      expect(gateway.serviceTier).toBe(false);
      expect(gateway.idempotencyKey).toMatchObject({
        condition: expect.stringContaining('experimental_startBatch'),
      });
    });
  });

  describe('OpenAI & Azure & Bedrock Mantle Gateway rules', () => {
    it('enforces store: false, BYOK-only state options, and per-model service tiers', () => {
      const gpt54 = entry('openai/gpt-5.4').providerOptions;
      expect(gpt54.openai.store).toMatchObject({
        condition: expect.stringContaining('Forced to false'),
      });
      for (const option of ['conversation', 'previousResponseId']) {
        expect(gpt54.openai[option]).toMatchObject({
          condition: expect.stringContaining('BYOK'),
        });
      }
      expect(gpt54.openai.promptCacheKey).toMatchObject({
        condition: expect.stringContaining('64'),
      });
      expect(gpt54.gateway.serviceTier).toBe(true);

      const gpt41 = entry('openai/gpt-4.1').providerOptions;
      expect(gpt41.openai.reasoningEffort).toBe(false);
      expect(gpt41.gateway.serviceTier).toMatchObject({
        condition: expect.stringContaining('priority'),
      });
      expect(
        entry('openai/gpt-5-nano').providerOptions.gateway.serviceTier,
      ).toMatchObject({ condition: expect.stringContaining('flex') });
    });

    it('distinguishes Bedrock Mantle (openai namespace) from Bedrock Converse (bedrock namespace)', () => {
      const mantleEntry = entry('openai/gpt-5.6-sol');
      expect(mantleEntry.providers).toContain('bedrock');
      const mantle = mantleEntry.providerOptions;
      expect(mantle.openai).toBeDefined();
      expect(mantle.bedrock).toBeUndefined();
      expect(mantle.gateway.caching).toMatchObject({
        condition: expect.stringContaining('promptCacheBreakpoint'),
      });

      const converseEntry = entry('openai/gpt-oss-120b');
      expect(converseEntry.providers).toContain('bedrock');
      const converse = converseEntry.providerOptions;
      expect(converse.bedrock).toBeDefined();
      expect(converse.amazonBedrock).toBeDefined();
    });
  });

  describe('Google & Vertex Gateway rules', () => {
    it('reconciles google/vertex namespaces, keeps Vertex-only keys out of google, and marks cachedContent as BYOK-only', () => {
      const { google, googleVertex, vertex } = entry(
        'google/gemini-2.5-pro',
      ).providerOptions;
      expect(google.cachedContent).toMatchObject({
        condition: expect.stringContaining('BYOK'),
      });
      // Vertex-only options are false under `google` and enabled under `vertex`/`googleVertex`.
      for (const option of [
        'audioTimestamp',
        'labels',
        'streamFunctionCallArguments',
        'sharedRequestType',
        'requestType',
      ]) {
        expect(google[option]).toBe(false);
      }
      expect(vertex.audioTimestamp).toBe(true);
      expect(vertex.labels).toMatchObject({
        condition: expect.stringContaining('Vertex'),
      });
      expect(vertex.serviceTier).toBe(false);
      expect(vertex.sharedRequestType).toMatchObject({
        condition: expect.stringContaining('flex and priority'),
      });
      // Internal capacity details stay out of condition strings.
      expect(vertex.requestType).toMatchObject({
        condition: expect.not.stringContaining('Provisioned Throughput'),
      });
      expect(googleVertex).toBeDefined();
    });

    it('preserves the Gemini Helium aspect ratio restriction on Google', () => {
      expect(
        entry('google/gemini-helium').providerOptions.google.imageConfig,
      ).toMatchObject({
        condition: expect.stringContaining('does not support aspectRatio'),
      });
    });

    it('uses google namespace only for Interactions API models even when served by Vertex', () => {
      const omniEntry = entry('google/gemini-omni-flash-preview');
      expect(omniEntry.providers).toEqual(['vertex']);
      const omni = omniEntry.providerOptions;
      expect(omni.google.thinkingLevel).toBeDefined();
      expect(omni.vertex).toBeUndefined();
      expect(omni.googleVertex).toBeUndefined();
    });

    it('maps Veo video models to vertex/googleVertex only (not google)', () => {
      const veoEntry = entry('google/veo-3.1-generate-001');
      expect(veoEntry.providers).toEqual(['vertex']);
      const veo = veoEntry.providerOptions;
      expect(veo.googleVertex).toBeDefined();
      expect(veo.google).toBeUndefined();
      expect(veo.vertex.gcsOutputDirectory).toMatchObject({
        condition: expect.stringContaining('BYOK'),
      });
    });
  });

  describe('Non-obvious namespaces, aliases, and modality-specific rules', () => {
    it('maps spacexai alias on language/image/video but not speech/transcription', () => {
      for (const id of [
        'spacexai/grok-4.6',
        'spacexai/grok-imagine-image',
        'spacexai/grok-imagine-video',
      ] as const) {
        expect(entry(id).providerOptions.spacexai).toBeDefined();
      }
      expect(
        entry('spacexai/grok-4.20-non-reasoning').providerOptions.xai
          .reasoningEffort,
      ).toBe(false);
      expect(
        entry('spacexai/grok-imagine-video').providerOptions.xai.output,
      ).toMatchObject({ condition: expect.stringContaining('uploadUrl') });
      for (const id of ['spacexai/grok-tts', 'spacexai/grok-stt'] as const) {
        expect(entry(id).providerOptions.xai).toBeDefined();
        expect(entry(id).providerOptions.spacexai).toBeUndefined();
      }
    });

    it('uses exact AI SDK runtime namespace keys for bfl, fish-audio, and typesafe decision models', () => {
      const bfl = entry('bfl/flux-2-pro').providerOptions;
      expect(bfl.blackForestLabs).toBeDefined();
      expect(bfl.bfl).toBeUndefined();
      const fishAudio = entry('fish-audio/s2-pro').providerOptions;
      expect(fishAudio.fishAudio).toBeDefined();
      expect(fishAudio['fish-audio']).toBeUndefined();

      for (const id of [
        'typesafe-ai/jev',
        'typesafe-ai/jev-1.16.0',
        'microsoft/decision-1.1',
        'modaic/mo',
        'nace-ai/drex-max-v1.2',
        'convaiinnovations/laya',
      ] as const) {
        expect(entry(id).providerOptions.typesafe).toBeDefined();
      }
    });

    it('distinguishes Inworld TTS-2 and Flash speech options', () => {
      const shared = {
        sampleRate: true,
        bitRate: { condition: expect.stringContaining('MP3') },
        timestampType: true,
        applyTextNormalization: true,
        enhanceGeneration: true,
        lipsyncConfig: true,
      };
      expect(entry('inworld/inworld-tts-2').providerOptions.inworld).toEqual({
        ...shared,
        deliveryMode: true,
        temperature: false,
        synthesisContext: true,
        enableCustomPronunciation: true,
        pronunciationDictionarySettings: true,
      });
      expect(
        entry('inworld/inworld-tts-2-flash').providerOptions.inworld,
      ).toEqual({
        ...shared,
        deliveryMode: false,
        temperature: true,
        synthesisContext: {
          condition: expect.stringContaining('previousRequests'),
        },
        enableCustomPronunciation: false,
        pronunciationDictionarySettings: false,
      });
    });

    it('exposes Inworld transcription options with language as a hint', () => {
      expect(entry('inworld/inworld-stt-1').providerOptions.inworld).toEqual({
        audioEncoding: true,
        language: { condition: expect.stringContaining('hint') },
        sampleRate: true,
        numberOfChannels: true,
        prompts: true,
        includeWordTimestamps: true,
        voiceProfile: true,
      });
    });

    it('reflects Azure MAI image background and webGrounding rules', () => {
      const mai26 = entry('microsoft/mai-image-2.6').providerOptions;
      expect(mai26.azure.webGrounding).toBe(false);
      expect(mai26.azure.background).toBe(false);

      const mai27 = entry('microsoft/mai-image-2.7').providerOptions;
      expect(mai27.azure.webGrounding).toBe(false);
      expect(mai27.azure.background).toMatchObject({
        condition: expect.stringContaining('openai.background'),
      });
      expect(mai27.openai.background).toBeDefined();
    });

    it('reflects AssemblyAI, ByteDance, HeyGen, Fireworks, Perplexity, and Realtime WS rules', () => {
      const { assemblyai } = entry('assemblyai/stt-3.7').providerOptions;
      for (const option of ['autoChapters', 'webhookUrl']) {
        expect(assemblyai[option]).toMatchObject({
          condition: expect.stringContaining('BYOK'),
        });
      }
      expect(
        entry('bytedance/seedance-2.0').providerOptions.bytedance.serviceTier,
      ).toMatchObject({ condition: expect.stringContaining('flex') });

      const { heygen } = entry('heygen/heygen-video-1').providerOptions;
      expect(heygen.pollIntervalMillis).toBe(false);
      expect(heygen.pollTimeoutMillis).toBe(false);

      const { fireworks } = entry('fireworks/ember-1').providerOptions;
      expect(fireworks.parallelToolCalls).toBe(false);
      expect(fireworks.serviceTier).toMatchObject({
        condition: expect.not.stringContaining('Forced to priority'),
      });

      const { perplexity } = entry('perplexity/sonar').providerOptions;
      expect(perplexity.background).toBe(false);
      expect(perplexity.models).toBe(false);

      const live = entry('openai/gpt-live-1').providerOptions;
      expect(live.gateway.only).toBeUndefined();
      expect(live.gateway.inferenceRegion).toBe(true);
      expect(live.openai.store).toMatchObject({
        condition: expect.stringContaining('Forced to false'),
      });
      expect(live.openai.speechEagerness).toBe(true);
      // Every advertised OpenAI Live option is one Gateway's validator accepts.
      expect(
        Object.entries(live.openai)
          .filter(([, capability]) => capability !== false)
          .map(([name]) => name)
          .sort(),
      ).toEqual(['delegation', 'input', 'speechEagerness', 'store', 'voice']);

      const live12 = entry('openai/gpt-live-1.2');
      expect(live12.providers).toEqual(['openai']);
      expect(live12.providerOptions.openai).toEqual(live.openai);

      const { google: geminiLive } = entry(
        'google/gemini-3.8-live',
      ).providerOptions;
      expect(geminiLive.thinkingConfig).toBe(false);
      expect(geminiLive.translationConfig).toBe(false);
      expect(
        entry('google/gemini-3.8-live-extended-thinking').providerOptions.google
          .thinkingConfig,
      ).toBe(true);
    });

    it('advertises no providers or options for router models', () => {
      expect(
        buildGatewayModelEntry('vercel/auto', 'language', {
          providers: ['openai'],
          router: true,
        }),
      ).toEqual({ type: 'language', providers: [], providerOptions: {} });
    });

    it('keeps stealth model backends private', () => {
      const stealth = entry('stealth/glyph-cluster');
      expect(stealth.providers).toEqual(['stealth']);
      expect(Object.keys(stealth.providerOptions).sort()).toEqual([
        'gateway',
        'stealth',
      ]);
    });

    it('applies per-model embedding and speech option disables, mirroring OpenAI disables onto Azure', () => {
      const ada = entry('openai/text-embedding-ada-002').providerOptions;
      expect(ada.openai.dimensions).toBe(false);
      expect(ada.azure.dimensions).toBe(false);
      expect(
        entry('openai/text-embedding-3-small').providerOptions.openai
          .dimensions,
      ).toBe(true);

      for (const id of ['openai/tts-1', 'openai/tts-1-hd'] as const) {
        const { openai: tts } = entry(id).providerOptions;
        expect(tts.instructions).toBe(false);
        expect(tts.speed).toBe(true);
      }
    });
  });
});
