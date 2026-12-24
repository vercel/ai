import { describe, expect, it } from 'vitest';
import {
  gatewayModelCatalog,
  gatewayModelDefinitions,
  gatewayProviderOptions,
  getGatewayModelEntry,
  type GatewayModelRowSpec,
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

    const second = gatewayModelCapabilities(modelId!);
    expect(second?.endpoints.language?.capabilities.providers).not.toContain(
      'mutated-provider',
    );
    expect(second?.endpoints.language?.capabilities.tiers?.openai).toBe(
      originalTier,
    );
    expect(second?.endpoints.language?.providerOptions.openai.store).toEqual(
      originalStore,
    );
    expect(
      second?.endpoints.language?.providerOptions.openai,
    ).not.toHaveProperty('extra');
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
        expect(entry.providerOptions.gateway).not.toHaveProperty(key);
      }
    }
  });
});

// The rule tests below build entries from row specs pinned here instead of
// reading catalog rows, so a model that leaves the upstream model list (and
// therefore the generated catalog) does not break them.
describe('buildGatewayModelEntry', () => {
  describe('Anthropic Gateway rules', () => {
    const claudeRow = {
      providers: ['anthropic', 'bedrock', 'vertex'],
      reasoning: true,
      fast: true,
      autoCache: 'anthropic',
      bedrockAnthropic: true,
      vertexAnthropic: true,
    } as const satisfies GatewayModelRowSpec;

    it('maps multi-provider namespaces and Gateway restrictions on Bedrock, Vertex, and Claude on AWS', () => {
      const entry = buildGatewayModelEntry(
        'anthropic/claude-opus-4.6',
        'language',
        claudeRow,
      );
      expect(Object.keys(entry.providerOptions)).toEqual(
        expect.arrayContaining([
          'gateway',
          'anthropic',
          'bedrock',
          'googleVertex',
          'vertex',
        ]),
      );
      expect(entry.providerOptions.anthropic.thread).toBe(false);
      expect(entry.providerOptions.anthropic.speed).toMatchObject({
        condition: expect.stringContaining('First-party Anthropic only'),
      });
      expect(entry.providerOptions.anthropic.inferenceGeo).toMatchObject({
        condition: expect.stringContaining('First-party Anthropic only'),
      });
      expect(entry.providerOptions.anthropic.container).toMatchObject({
        condition: expect.stringContaining('unsupported on Bedrock and Vertex'),
      });
      expect(entry.providerOptions.anthropic.mcpServers).toMatchObject({
        condition: expect.stringContaining('unsupported on Bedrock and Vertex'),
      });

      // First-party / Anthropic-only options must NOT be enabled on Bedrock or Vertex.
      for (const ns of ['bedrock', 'vertex', 'googleVertex'] as const) {
        expect(entry.providerOptions[ns].speed).toBe(false);
        expect(entry.providerOptions[ns].inferenceGeo).toBe(false);
        expect(entry.providerOptions[ns].fallbacks).toBe(false);
        expect(entry.providerOptions[ns].serviceTier).toBe(false);
        expect(entry.providerOptions[ns].container).toBe(false);
        expect(entry.providerOptions[ns].mcpServers).toBe(false);
        expect(entry.providerOptions[ns].thread).toBe(false);
      }

      expect(entry.providerOptions.bedrock.reasoningConfig).toMatchObject({
        condition: expect.stringContaining('Translated'),
      });
      expect(entry.providerOptions.vertex.labels).toMatchObject({
        condition: expect.stringContaining('Vertex'),
      });

      const withClaudeAws = buildGatewayModelEntry(
        'anthropic/claude-opus-4.8',
        'language',
        {
          ...claudeRow,
          providers: ['anthropic', 'bedrock', 'claudeaws', 'vertex'],
        },
      );
      expect(withClaudeAws.providerOptions.claudeaws).toBeDefined();
      expect(withClaudeAws.providerOptions['anthropic-aws']).toBeDefined();
      // First-party-only options stay false on claudeaws, while Anthropic-operated options remain available.
      expect(withClaudeAws.providerOptions.claudeaws.speed).toBe(false);
      expect(withClaudeAws.providerOptions.claudeaws.inferenceGeo).toBe(false);
      expect(withClaudeAws.providerOptions.claudeaws.fallbacks).toBe(false);
      expect(withClaudeAws.providerOptions.claudeaws.container).toMatchObject({
        condition: expect.stringContaining('Claude on AWS'),
      });
      expect(withClaudeAws.providerOptions.claudeaws.mcpServers).toMatchObject({
        condition: expect.stringContaining('Claude on AWS'),
      });
    });

    it('strips server-side fallbacks on Claude 5 / 5.5 / Fable 5 models', () => {
      for (const id of [
        'anthropic/claude-fable-5',
        'anthropic/claude-opus-5',
        'anthropic/claude-opus-5.6',
        'anthropic/claude-sonnet-5.5',
        'anthropic/claude-haiku-5.5',
      ]) {
        expect(
          buildGatewayModelEntry(id, 'language', claudeRow).providerOptions
            .anthropic.fallbacks,
        ).toBe(false);
      }
    });

    it('propagates per-model Anthropic capability disables across merged namespaces', () => {
      const entry = buildGatewayModelEntry(
        'anthropic/claude-haiku-4.5',
        'language',
        {
          ...claudeRow,
          providers: ['anthropic', 'bedrock', 'claudeaws', 'vertex'],
          overrides: { anthropic: { effort: false, compaction: false } },
        },
      );
      expect(entry.providerOptions.anthropic.effort).toBe(false);
      expect(entry.providerOptions.bedrock.effort).toBe(false);
      expect(entry.providerOptions.vertex.effort).toBe(false);
      expect(entry.providerOptions.claudeaws.effort).toBe(false);
      expect(entry.providerOptions.anthropic.compaction).toBe(false);
    });

    it('scopes -batch variants to batch-capable providers and disables ZDR, mcpServers, and sync tiers', () => {
      const entry = buildGatewayModelEntry(
        'anthropic/claude-opus-4.6-batch',
        'language',
        {
          providers: ['anthropic'],
          variant: 'batch',
          reasoning: true,
          autoCache: 'anthropic',
        },
      );
      expect(entry.providers).toEqual(['anthropic']);
      expect(entry.providerOptions.bedrock).toBeUndefined();
      expect(entry.providerOptions.vertex).toBeUndefined();
      expect(entry.providerOptions.anthropic.mcpServers).toBe(false);
      expect(entry.providerOptions.gateway.zeroDataRetention).toBe(false);
      expect(entry.providerOptions.gateway.speed).toBe(false);
      expect(entry.providerOptions.gateway.serviceTier).toBe(false);
      expect(entry.providerOptions.gateway.idempotencyKey).toMatchObject({
        condition: expect.stringContaining('experimental_startBatch'),
      });
    });
  });

  describe('OpenAI & Azure & Bedrock Mantle Gateway rules', () => {
    it('enforces store: false, BYOK-only state options, and per-model service tiers', () => {
      const gpt54 = buildGatewayModelEntry('openai/gpt-5.4', 'language', {
        providers: ['azure', 'openai'],
        reasoning: true,
        fast: true,
        tiers: { openai: 'flex+priority' },
      });
      expect(gpt54.providerOptions.openai.store).toMatchObject({
        condition: expect.stringContaining('Forced to false'),
      });
      expect(gpt54.providerOptions.openai.conversation).toMatchObject({
        condition: expect.stringContaining('BYOK'),
      });
      expect(gpt54.providerOptions.openai.previousResponseId).toMatchObject({
        condition: expect.stringContaining('BYOK'),
      });
      expect(gpt54.providerOptions.openai.promptCacheKey).toMatchObject({
        condition: expect.stringContaining('64'),
      });
      expect(gpt54.providerOptions.gateway.serviceTier).toBe(true);

      const gpt41 = buildGatewayModelEntry('openai/gpt-4.1', 'language', {
        providers: ['azure', 'openai'],
        reasoning: false,
        fast: true,
        tiers: { openai: 'priority' },
      });
      expect(gpt41.providerOptions.openai.reasoningEffort).toBe(false);
      expect(gpt41.providerOptions.gateway.serviceTier).toMatchObject({
        condition: expect.stringContaining('priority'),
      });

      const gpt5Nano = buildGatewayModelEntry('openai/gpt-5-nano', 'language', {
        providers: ['azure', 'openai'],
        reasoning: true,
        tiers: { openai: 'flex' },
      });
      expect(gpt5Nano.providerOptions.gateway.serviceTier).toMatchObject({
        condition: expect.stringContaining('flex'),
      });
    });

    it('distinguishes Bedrock Mantle (openai namespace) from Bedrock Converse (bedrock namespace)', () => {
      const mantleModel = buildGatewayModelEntry(
        'openai/gpt-5.6-sol',
        'language',
        {
          providers: ['azure', 'bedrock', 'openai'],
          reasoning: true,
          fast: true,
          tiers: { openai: 'flex+priority' },
          autoCache: 'openai',
          bedrockMantle: true,
        },
      );
      expect(mantleModel.providerOptions.openai).toBeDefined();
      expect(mantleModel.providerOptions.bedrock).toBeUndefined();
      expect(mantleModel.providerOptions.gateway.caching).toMatchObject({
        condition: expect.stringContaining('promptCacheBreakpoint'),
      });

      const converseModel = buildGatewayModelEntry(
        'openai/gpt-oss-120b',
        'language',
        { providers: ['bedrock', 'groq'], reasoning: true },
      );
      expect(converseModel.providerOptions.bedrock).toBeDefined();
      expect(converseModel.providerOptions.amazonBedrock).toBeDefined();
    });
  });

  describe('Google & Vertex Gateway rules', () => {
    const geminiOnVertex = buildGatewayModelEntry(
      'google/gemini-2.5-pro',
      'language',
      {
        providers: ['vertex'],
        reasoning: true,
        tiers: { vertex: 'flex+priority' },
      },
    );

    it('reconciles google/vertex namespaces, keeps Vertex-only keys out of google, and marks cachedContent as BYOK-only', () => {
      const pro = geminiOnVertex;
      expect(pro.providerOptions.google.cachedContent).toMatchObject({
        condition: expect.stringContaining('BYOK'),
      });
      // Vertex-only options are false under `google` and enabled under `vertex`/`googleVertex`.
      expect(pro.providerOptions.google.audioTimestamp).toBe(false);
      expect(pro.providerOptions.google.labels).toBe(false);
      expect(pro.providerOptions.google.streamFunctionCallArguments).toBe(
        false,
      );
      expect(pro.providerOptions.google.sharedRequestType).toBe(false);
      expect(pro.providerOptions.google.requestType).toBe(false);

      expect(pro.providerOptions.vertex.audioTimestamp).toBe(true);
      expect(pro.providerOptions.vertex.labels).toMatchObject({
        condition: expect.stringContaining('Vertex'),
      });
      expect(pro.providerOptions.vertex.serviceTier).toBe(false);
      expect(pro.providerOptions.vertex.sharedRequestType).toMatchObject({
        condition: expect.stringContaining('flex and priority'),
      });
      expect(pro.providerOptions.googleVertex).toBeDefined();
    });

    it('keeps internal capacity details out of Vertex condition strings', () => {
      expect(geminiOnVertex.providerOptions.vertex.requestType).toMatchObject({
        condition: expect.not.stringContaining('Provisioned Throughput'),
      });
    });

    it('uses google namespace only for Interactions API models even when served by Vertex', () => {
      const omni = buildGatewayModelEntry(
        'google/gemini-omni-flash-preview',
        'language',
        { providers: ['vertex'], reasoning: true, geminiInteractions: true },
      );
      expect(omni.providerOptions.google).toBeDefined();
      expect(omni.providerOptions.google.thinkingLevel).toBeDefined();
      expect(omni.providerOptions.vertex).toBeUndefined();
      expect(omni.providerOptions.googleVertex).toBeUndefined();
    });

    it('maps Veo video models to vertex/googleVertex only (not google)', () => {
      const veo = buildGatewayModelEntry(
        'google/veo-3.1-generate-001',
        'video',
        { providers: ['vertex'] },
      );
      expect(veo.providerOptions.vertex).toBeDefined();
      expect(veo.providerOptions.googleVertex).toBeDefined();
      expect(veo.providerOptions.google).toBeUndefined();
      expect(veo.providerOptions.vertex.gcsOutputDirectory).toMatchObject({
        condition: expect.stringContaining('BYOK'),
      });
    });
  });

  describe('Non-obvious namespaces, aliases, and modality-specific rules', () => {
    it('maps spacexai alias on language/image/video but not speech/transcription', () => {
      const xai = { providers: ['xai'] } as const;
      expect(
        buildGatewayModelEntry('spacexai/grok-4.6', 'language', {
          ...xai,
          reasoning: true,
        }).providerOptions.spacexai,
      ).toBeDefined();
      expect(
        buildGatewayModelEntry('spacexai/grok-4.20-non-reasoning', 'language', {
          providers: ['vertex', 'xai'],
          reasoning: false,
          vertexXai: true,
          overrides: { xai: { reasoningEffort: false } },
        }).providerOptions.xai.reasoningEffort,
      ).toBe(false);
      expect(
        buildGatewayModelEntry('spacexai/grok-imagine-image', 'image', xai)
          .providerOptions.spacexai,
      ).toBeDefined();
      const video = buildGatewayModelEntry(
        'spacexai/grok-imagine-video',
        'video',
        xai,
      );
      expect(video.providerOptions.spacexai).toBeDefined();
      expect(video.providerOptions.xai.output).toMatchObject({
        condition: expect.stringContaining('uploadUrl'),
      });
      for (const type of ['speech', 'transcription'] as const) {
        const entry = buildGatewayModelEntry('spacexai/grok-audio', type, xai);
        expect(entry.providerOptions.xai).toBeDefined();
        expect(entry.providerOptions.spacexai).toBeUndefined();
      }
    });

    it('uses exact AI SDK runtime namespace keys for bfl and fish-audio models', () => {
      const bfl = buildGatewayModelEntry('bfl/flux-2-pro', 'image', {
        providers: ['bfl'],
      });
      expect(bfl.providerOptions.blackForestLabs).toBeDefined();
      expect(bfl.providerOptions.bfl).toBeUndefined();

      const fishAudio = buildGatewayModelEntry('fish-audio/s2-pro', 'speech', {
        providers: ['fish-audio'],
      });
      expect(fishAudio.providerOptions.fishAudio).toBeDefined();
      expect(fishAudio.providerOptions['fish-audio']).toBeUndefined();
    });

    it.each([
      { providers: ['typesafe-ai'] },
      { providers: ['modaic'] },
      { providers: ['nace-ai'] },
      { providers: ['boundless'] },
      { providers: ['digitalocean'] },
      { providers: ['azure'], azureTypesafe: true },
    ] satisfies GatewayModelRowSpec[])(
      'uses the typesafe namespace for decision models served by $providers',
      row => {
        expect(
          buildGatewayModelEntry('creator/decision', 'decision', row)
            .providerOptions.typesafe,
        ).toBeDefined();
      },
    );

    it('distinguishes Inworld TTS-2 and Flash speech options', () => {
      const shared = {
        sampleRate: true,
        bitRate: { condition: expect.stringContaining('MP3') },
        timestampType: true,
        applyTextNormalization: true,
        enhanceGeneration: true,
        lipsyncConfig: true,
      };
      expect(
        buildGatewayModelEntry('inworld/inworld-tts-2', 'speech', {
          providers: ['inworld'],
        }).providerOptions.inworld,
      ).toEqual({
        ...shared,
        deliveryMode: true,
        temperature: false,
        synthesisContext: true,
        enableCustomPronunciation: true,
        pronunciationDictionarySettings: true,
      });
      expect(
        buildGatewayModelEntry('inworld/inworld-tts-2-flash', 'speech', {
          providers: ['inworld'],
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
        }).providerOptions.inworld,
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
      expect(
        buildGatewayModelEntry('inworld/inworld-stt-1', 'transcription', {
          providers: ['inworld'],
        }).providerOptions.inworld,
      ).toEqual({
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
      const mai26 = buildGatewayModelEntry('microsoft/mai-image-2.6', 'image', {
        providers: ['azure'],
        azureMai: true,
        overrides: { azure: { background: false } },
      });
      expect(mai26.providerOptions.azure.webGrounding).toBe(false);
      expect(mai26.providerOptions.azure.background).toBe(false);

      const mai27 = buildGatewayModelEntry('microsoft/mai-image-2.7', 'image', {
        providers: ['azure'],
        azureMai: true,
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
      });
      expect(mai27.providerOptions.azure.webGrounding).toBe(false);
      expect(mai27.providerOptions.azure.background).toMatchObject({
        condition: expect.stringContaining('openai.background'),
      });
      expect(mai27.providerOptions.openai.background).toBeDefined();
    });

    it('reflects AssemblyAI, ByteDance, HeyGen, Fireworks, Perplexity, and Realtime WS rules', () => {
      const stt = buildGatewayModelEntry(
        'assemblyai/stt-3.7',
        'transcription',
        {
          providers: ['assemblyai'],
        },
      );
      expect(stt.providerOptions.assemblyai.autoChapters).toMatchObject({
        condition: expect.stringContaining('BYOK'),
      });
      expect(stt.providerOptions.assemblyai.webhookUrl).toMatchObject({
        condition: expect.stringContaining('BYOK'),
      });

      const seedance = buildGatewayModelEntry(
        'bytedance/seedance-2.0',
        'video',
        {
          providers: ['bytedance'],
        },
      );
      expect(seedance.providerOptions.bytedance.serviceTier).toMatchObject({
        condition: expect.stringContaining('flex'),
      });

      const heygen = buildGatewayModelEntry('heygen/heygen-video-1', 'video', {
        providers: ['heygen'],
      });
      expect(heygen.providerOptions.heygen.pollIntervalMillis).toBe(false);
      expect(heygen.providerOptions.heygen.pollTimeoutMillis).toBe(false);

      const fireworks = buildGatewayModelEntry(
        'fireworks/ember-1',
        'language',
        {
          providers: ['fireworks'],
          reasoning: true,
        },
      );
      expect(fireworks.providerOptions.fireworks.parallelToolCalls).toBe(false);
      expect(fireworks.providerOptions.fireworks.serviceTier).toMatchObject({
        condition: expect.not.stringContaining('Forced to priority'),
      });

      const sonar = buildGatewayModelEntry('perplexity/sonar', 'language', {
        providers: ['perplexity'],
        reasoning: true,
      });
      expect(sonar.providerOptions.perplexity.background).toBe(false);
      expect(sonar.providerOptions.perplexity.models).toBe(false);

      const live = buildGatewayModelEntry('openai/gpt-live-1', 'realtime', {
        providers: ['openai'],
        openaiLive: true,
      });
      expect(live.providerOptions.gateway.only).toBeUndefined();
      expect(live.providerOptions.gateway.inferenceRegion).toBe(true);
      expect(live.providerOptions.openai.store).toMatchObject({
        condition: expect.stringContaining('Forced to false'),
      });
      expect(live.providerOptions.openai.speechEagerness).toBe(true);
      // Every advertised OpenAI Live option is one Gateway's validator accepts.
      expect(
        Object.entries(live.providerOptions.openai)
          .filter(([, capability]) => capability !== false)
          .map(([name]) => name)
          .sort(),
      ).toEqual(['delegation', 'input', 'speechEagerness', 'store', 'voice']);

      const geminiLive = buildGatewayModelEntry(
        'google/gemini-3.8-live',
        'realtime',
        { providers: ['google'] },
      );
      expect(geminiLive.providerOptions.google.thinkingConfig).toBe(false);
      expect(geminiLive.providerOptions.google.translationConfig).toBe(false);

      const geminiLiveThinking = buildGatewayModelEntry(
        'google/gemini-3.8-live-extended-thinking',
        'realtime',
        { providers: ['google'], reasoning: true },
      );
      expect(geminiLiveThinking.providerOptions.google.thinkingConfig).toBe(
        true,
      );
    });

    it('keeps stealth model backends private', () => {
      const stealth = buildGatewayModelEntry(
        'stealth/glyph-cluster',
        'language',
        { providers: ['stealth'], reasoning: true },
      );
      expect(Object.keys(stealth.providerOptions).sort()).toEqual([
        'gateway',
        'stealth',
      ]);
    });

    it('applies per-model embedding and speech option disables, mirroring OpenAI disables onto Azure', () => {
      const ada = buildGatewayModelEntry(
        'openai/text-embedding-ada-002',
        'embedding',
        {
          providers: ['azure', 'openai'],
          overrides: { openai: { dimensions: false } },
        },
      );
      expect(ada.providerOptions.openai.dimensions).toBe(false);
      expect(ada.providerOptions.azure.dimensions).toBe(false);
      expect(
        buildGatewayModelEntry('openai/text-embedding-3-small', 'embedding', {
          providers: ['azure', 'openai'],
        }).providerOptions.openai.dimensions,
      ).toBe(true);

      const tts = buildGatewayModelEntry('openai/tts-1', 'speech', {
        providers: ['openai'],
        overrides: { openai: { instructions: false } },
      });
      expect(tts.providerOptions.openai.instructions).toBe(false);
      expect(tts.providerOptions.openai.speed).toBe(true);
    });
  });
});
