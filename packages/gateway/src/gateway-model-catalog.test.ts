import { describe, expect, it } from 'vitest';
import {
  gatewayModelCatalog,
  gatewayModelDefinitions,
  gatewayProviderOptions,
  getGatewayModelEntry,
  type GatewayCatalogModelId,
  type GatewayModelRowSpec,
  type GatewayModelType,
} from './gateway-model-catalog';
import { gatewayModelCapabilities } from './index';

describe('gatewayModelCapabilities', () => {
  it('preserves the Gemini Helium aspect ratio restriction on Google', () => {
    const model = gatewayModelCapabilities('google/gemini-helium');
    expect(model?.endpoints.language?.providerOptions).toMatchObject({
      google: {
        imageConfig: {
          condition: expect.stringContaining('does not support aspectRatio'),
        },
      },
    });
  });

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
    const first = gatewayModelCapabilities('openai/gpt-5.4');
    expect(first).toBeDefined();
    const endpoint = first!.endpoints.language!;

    (endpoint.capabilities.providers as string[]).push('mutated-provider');
    if (endpoint.capabilities.tiers) {
      (endpoint.capabilities.tiers as Record<string, string>).openai = 'none';
    }
    const storeCap = endpoint.providerOptions.openai.store;
    expect(typeof storeCap).toBe('object');
    (storeCap as { condition: string }).condition = 'mutated';
    (endpoint.providerOptions.openai as Record<string, unknown>).extra = true;

    const second = gatewayModelCapabilities('openai/gpt-5.4');
    expect(second?.endpoints.language?.capabilities.providers).not.toContain(
      'mutated-provider',
    );
    expect(second?.endpoints.language?.capabilities.tiers?.openai).toBe(
      'flex+priority',
    );
    expect(second?.endpoints.language?.providerOptions.openai.store).toEqual({
      condition: expect.stringContaining('Forced to false'),
    });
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
        expect(entry?.providers.length).toBeGreaterThan(0);
        expect(entry?.providerOptions.gateway).toBeDefined();
      }
    }

    expect(Object.keys(gatewayModelCatalog).length).toBe(allIds.size);
    expect(allIds.size).toBe(544);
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

  describe('Anthropic Gateway rules', () => {
    it('maps multi-provider namespaces and Gateway restrictions on claude-opus-4.6 and claude-opus-4.8', () => {
      const entry = gatewayModelCatalog['anthropic/claude-opus-4.6'];
      expect(entry.providers).toEqual(
        expect.arrayContaining(['anthropic', 'bedrock', 'vertex']),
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

      const opus48 = gatewayModelCatalog['anthropic/claude-opus-4.8'];
      expect(opus48.providers).toContain('claudeaws');
      expect(opus48.providerOptions.claudeaws).toBeDefined();
      expect(opus48.providerOptions['anthropic-aws']).toBeDefined();
      // First-party-only options stay false on claudeaws, while Anthropic-operated options remain available.
      expect(opus48.providerOptions.claudeaws.speed).toBe(false);
      expect(opus48.providerOptions.claudeaws.inferenceGeo).toBe(false);
      expect(opus48.providerOptions.claudeaws.fallbacks).toBe(false);
      expect(opus48.providerOptions.claudeaws.container).toMatchObject({
        condition: expect.stringContaining('Claude on AWS'),
      });
      expect(opus48.providerOptions.claudeaws.mcpServers).toMatchObject({
        condition: expect.stringContaining('Claude on AWS'),
      });
    });

    it('strips server-side fallbacks on Claude 5 / 5.5 / Fable 5 models', () => {
      for (const id of [
        'anthropic/claude-fable-5',
        'anthropic/claude-opus-5',
        'anthropic/claude-opus-5.6',
        'anthropic/claude-sonnet-5.5',
        'anthropic/claude-sonnet-5.6',
        'anthropic/claude-haiku-5.5',
      ] satisfies GatewayCatalogModelId[]) {
        expect(
          gatewayModelCatalog[id].providerOptions.anthropic.fallbacks,
        ).toBe(false);
      }
    });

    it('propagates per-model Anthropic capability disables across merged namespaces', () => {
      const entry = gatewayModelCatalog['anthropic/claude-haiku-4.5'];
      expect(entry.providerOptions.anthropic.effort).toBe(false);
      expect(entry.providerOptions.bedrock.effort).toBe(false);
      expect(entry.providerOptions.vertex.effort).toBe(false);
      expect(entry.providerOptions.claudeaws.effort).toBe(false);
      expect(entry.providerOptions.anthropic.compaction).toBe(false);
    });

    it('scopes -batch variants to batch-capable providers and disables ZDR, mcpServers, and sync tiers', () => {
      const entry = gatewayModelCatalog['anthropic/claude-opus-4.6-batch'];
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
      const gpt54 = gatewayModelCatalog['openai/gpt-5.4'];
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

      const gpt41 = gatewayModelCatalog['openai/gpt-4.1'];
      expect(gpt41.providerOptions.openai.reasoningEffort).toBe(false);
      expect(gpt41.providerOptions.gateway.serviceTier).toMatchObject({
        condition: expect.stringContaining('priority'),
      });

      const gpt5Nano = gatewayModelCatalog['openai/gpt-5-nano'];
      expect(gpt5Nano.providerOptions.gateway.serviceTier).toMatchObject({
        condition: expect.stringContaining('flex'),
      });
    });

    it('distinguishes Bedrock Mantle (openai namespace) from Bedrock Converse (bedrock namespace)', () => {
      const mantleModel = gatewayModelCatalog['openai/gpt-5.6-sol'];
      expect(mantleModel.providers).toContain('bedrock');
      expect(mantleModel.providerOptions.openai).toBeDefined();
      expect(mantleModel.providerOptions.bedrock).toBeUndefined();
      expect(mantleModel.providerOptions.gateway.caching).toMatchObject({
        condition: expect.stringContaining('promptCacheBreakpoint'),
      });

      const converseModel = gatewayModelCatalog['openai/gpt-oss-120b'];
      expect(converseModel.providers).toContain('bedrock');
      expect(converseModel.providerOptions.bedrock).toBeDefined();
      expect(converseModel.providerOptions.amazonBedrock).toBeDefined();
    });
  });

  describe('Google & Vertex Gateway rules', () => {
    it('reconciles google/vertex namespaces, keeps Vertex-only keys out of google, and marks cachedContent as BYOK-only', () => {
      const pro = gatewayModelCatalog['google/gemini-2.5-pro'];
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

    it('uses google namespace only for Interactions API models even when served by Vertex', () => {
      const omni = gatewayModelCatalog['google/gemini-omni-flash-preview'];
      expect(omni.providers).toEqual(['vertex']);
      expect(omni.providerOptions.google).toBeDefined();
      expect(omni.providerOptions.google.thinkingLevel).toBeDefined();
      expect(omni.providerOptions.vertex).toBeUndefined();
      expect(omni.providerOptions.googleVertex).toBeUndefined();
    });

    it('maps Veo video models to vertex/googleVertex only (not google)', () => {
      const veo = gatewayModelCatalog['google/veo-3.1-generate-001'];
      expect(veo.providers).toEqual(['vertex']);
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
      expect(
        gatewayModelCatalog['spacexai/grok-4.6'].providerOptions.spacexai,
      ).toBeDefined();
      expect(
        gatewayModelCatalog['spacexai/grok-4.20-non-reasoning'].providerOptions
          .xai.reasoningEffort,
      ).toBe(false);
      expect(
        gatewayModelCatalog['spacexai/grok-imagine-image'].providerOptions
          .spacexai,
      ).toBeDefined();
      expect(
        gatewayModelCatalog['spacexai/grok-imagine-video'].providerOptions
          .spacexai,
      ).toBeDefined();
      expect(
        gatewayModelCatalog['spacexai/grok-imagine-video'].providerOptions.xai
          .output,
      ).toMatchObject({
        condition: expect.stringContaining('uploadUrl'),
      });
      expect(
        gatewayModelCatalog['spacexai/grok-tts'].providerOptions.xai,
      ).toBeDefined();
      expect(
        gatewayModelCatalog['spacexai/grok-tts'].providerOptions.spacexai,
      ).toBeUndefined();
      expect(
        gatewayModelCatalog['spacexai/grok-stt'].providerOptions.xai,
      ).toBeDefined();
      expect(
        gatewayModelCatalog['spacexai/grok-stt'].providerOptions.spacexai,
      ).toBeUndefined();
    });

    it('uses exact AI SDK runtime namespace keys for bfl, fish-audio, and typesafe decision models', () => {
      expect(
        gatewayModelCatalog['bfl/flux-2-pro'].providerOptions.blackForestLabs,
      ).toBeDefined();
      expect(
        gatewayModelCatalog['bfl/flux-2-pro'].providerOptions.bfl,
      ).toBeUndefined();

      expect(
        gatewayModelCatalog['fish-audio/s2-pro'].providerOptions.fishAudio,
      ).toBeDefined();
      expect(
        gatewayModelCatalog['fish-audio/s2-pro'].providerOptions['fish-audio'],
      ).toBeUndefined();

      for (const id of [
        'typesafe-ai/jev',
        'typesafe-ai/jev-1.16.0',
        'microsoft/decision-1.1',
        'modaic/mo',
        'nace-ai/drex-max-v1.2',
        'convaiinnovations/laya',
      ] satisfies GatewayCatalogModelId[]) {
        expect(gatewayModelCatalog[id].providerOptions.typesafe).toBeDefined();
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
      expect(
        gatewayModelCatalog['inworld/inworld-tts-2'].providerOptions.inworld,
      ).toEqual({
        ...shared,
        deliveryMode: true,
        temperature: false,
        synthesisContext: true,
        enableCustomPronunciation: true,
        pronunciationDictionarySettings: true,
      });
      expect(
        gatewayModelCatalog['inworld/inworld-tts-2-flash'].providerOptions
          .inworld,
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
        gatewayModelCatalog['inworld/inworld-stt-1'].providerOptions.inworld,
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

    it('reflects Azure MAI image 2.6 vs 2.7 background and webGrounding rules', () => {
      const mai26 = gatewayModelCatalog['microsoft/mai-image-2.6'];
      expect(mai26.providerOptions.azure.webGrounding).toBe(false);
      expect(mai26.providerOptions.azure.background).toBe(false);

      const mai27 = gatewayModelCatalog['microsoft/mai-image-2.7'];
      expect(mai27.providerOptions.azure.webGrounding).toBe(false);
      expect(mai27.providerOptions.azure.background).toMatchObject({
        condition: expect.stringContaining('openai.background'),
      });
      expect(mai27.providerOptions.openai.background).toBeDefined();
    });

    it('reflects AssemblyAI, ByteDance, HeyGen, Fireworks, Perplexity, and Realtime WS rules', () => {
      const stt = gatewayModelCatalog['assemblyai/stt-3.7'];
      expect(stt.providerOptions.assemblyai.autoChapters).toMatchObject({
        condition: expect.stringContaining('BYOK'),
      });
      expect(stt.providerOptions.assemblyai.webhookUrl).toMatchObject({
        condition: expect.stringContaining('BYOK'),
      });

      const seedance = gatewayModelCatalog['bytedance/seedance-2.0'];
      expect(seedance.providerOptions.bytedance.serviceTier).toMatchObject({
        condition: expect.stringContaining('flex'),
      });

      const heygen = gatewayModelCatalog['heygen/heygen-video-1'];
      expect(heygen.providerOptions.heygen.pollIntervalMillis).toBe(false);
      expect(heygen.providerOptions.heygen.pollTimeoutMillis).toBe(false);

      const fireworks = gatewayModelCatalog['fireworks/ember-1'];
      expect(fireworks.providerOptions.fireworks.parallelToolCalls).toBe(false);

      const sonar = gatewayModelCatalog['perplexity/sonar'];
      expect(sonar.providerOptions.perplexity.background).toBe(false);
      expect(sonar.providerOptions.perplexity.models).toBe(false);

      const live = gatewayModelCatalog['openai/gpt-live-1'];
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

      const live12 = gatewayModelCatalog['openai/gpt-live-1.2'];
      expect(live12.providers).toEqual(['openai']);
      expect(live12.providerOptions.openai).toEqual(
        live.providerOptions.openai,
      );

      const geminiLive = gatewayModelCatalog['google/gemini-3.8-live'];
      expect(geminiLive.providerOptions.google.thinkingConfig).toBe(false);
      expect(geminiLive.providerOptions.google.translationConfig).toBe(false);

      const geminiLiveThinking =
        gatewayModelCatalog['google/gemini-3.8-live-extended-thinking'];
      expect(geminiLiveThinking.providerOptions.google.thinkingConfig).toBe(
        true,
      );
    });

    it('keeps stealth model backends private', () => {
      const stealth = gatewayModelCatalog['stealth/glyph-cluster'];
      expect(stealth.providers).toEqual(['stealth']);
      expect(Object.keys(stealth.providerOptions).sort()).toEqual([
        'gateway',
        'stealth',
      ]);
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

    it('keeps internal capacity and vendor tier details out of condition strings', () => {
      const pro = gatewayModelCatalog['google/gemini-2.5-pro'];
      expect(pro.providerOptions.vertex.requestType).toMatchObject({
        condition: expect.not.stringContaining('Provisioned Throughput'),
      });

      const fireworks = gatewayModelCatalog['fireworks/ember-1'];
      expect(fireworks.providerOptions.fireworks.serviceTier).toMatchObject({
        condition: expect.not.stringContaining('Forced to priority'),
      });
    });

    it('disables dimensions on text-embedding-ada-002 and instructions on tts-1 / tts-1-hd', () => {
      const ada = gatewayModelCatalog['openai/text-embedding-ada-002'];
      expect(ada.providerOptions.openai.dimensions).toBe(false);
      expect(ada.providerOptions.azure.dimensions).toBe(false);
      expect(
        gatewayModelCatalog['openai/text-embedding-3-small'].providerOptions
          .openai.dimensions,
      ).toBe(true);

      for (const id of [
        'openai/tts-1',
        'openai/tts-1-hd',
      ] satisfies GatewayCatalogModelId[]) {
        expect(
          gatewayModelCatalog[id].providerOptions.openai.instructions,
        ).toBe(false);
        expect(gatewayModelCatalog[id].providerOptions.openai.speed).toBe(true);
      }
    });
  });
});
