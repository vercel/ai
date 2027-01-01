import {
  createGateway,
  gateway,
  type GatewayEmbeddingModelId,
  type GatewayImageModelId,
  type GatewayModelId,
  type GatewayProviderOptions,
  type GatewaySpeechModelId,
  type GatewayTranscriptionModelId,
} from '@ai-sdk/gateway';
import type { ProviderOptions } from '@ai-sdk/provider-utils';
import {
  ToolLoopAgent,
  experimental_decide,
  embed,
  generateImage,
  generateObject,
  streamObject,
  generateSpeech,
  experimental_streamTextLowMemory,
  generateText,
  streamText,
  transcribe,
} from 'ai';
import { it } from 'vitest';

const prompt = 'Hello';

// Catalog models are retired over time. While the catalog lists a model named
// here, the tests use it as named. Once it is removed, a stand-in typed with the
// options pinned here takes its place, so the assertions survive a retirement.
type StandIn<MODEL, OPTIONS> = Omit<MODEL, '~providerOptions'> & {
  readonly '~providerOptions'?: OPTIONS;
};
type Pinned<ID extends string, KNOWN, MODEL, OPTIONS> =
  ID extends Extract<KNOWN, `${string}/${string}`>
    ? MODEL
    : StandIn<MODEL, OPTIONS>;
type PinnedId<ID extends string, OPTIONS> =
  ID extends Extract<GatewayModelId, `${string}/${string}`>
    ? ID
    : StandIn<ReturnType<typeof gateway<ID>>, OPTIONS>;
const pin = <T>(value: unknown) => value as T;

type AstraOptions = {
  gateway?: { serviceTier?: 'flex' | 'priority' | 'fast'; order?: string[] };
  openai?: {
    reasoningEffort?: 'low' | 'medium' | 'high';
    store?: boolean;
    reasoningMode?: 'standard' | 'pro';
    promptCacheOptions?: { ttl?: string };
  };
  azure?: {
    store?: boolean;
    reasoningEffortUpdate?: 'low' | 'medium' | 'high';
  };
};
type OpusOptions = { anthropic?: { speed?: 'fast' | 'standard' } };

const gptOss = pin<
  PinnedId<
    'openai/gpt-oss-120b',
    {
      gateway?: { sort?: 'cost' | 'ttft' | 'tps'; order?: string[] };
      groq?: {
        reasoningEffort?: 'low' | 'medium' | 'high';
        parallelToolCalls?: boolean;
      };
    }
  >
>('openai/gpt-oss-120b');
const opus = pin<PinnedId<'anthropic/claude-opus-5.5', OpusOptions>>(
  'anthropic/claude-opus-5.5',
);
const astra =
  pin<PinnedId<'openai/gpt-6-astra', AstraOptions>>('openai/gpt-6-astra');
const astraModel = gateway('openai/gpt-6-astra');
const model =
  pin<
    Pinned<
      'openai/gpt-6-astra',
      GatewayModelId,
      typeof astraModel,
      AstraOptions
    >
  >(astraModel);
const opusModel = gateway('anthropic/claude-opus-5.5');

it('infers routing and upstream options from bare Gateway model IDs', () => {
  generateText({
    model: gptOss,
    prompt,
    providerOptions: {
      gateway: { sort: 'ttft', order: ['groq', 'cerebras'] },
      groq: { reasoningEffort: 'high' },
    },
  });
  generateText({
    model: gptOss,
    prompt,
    // @ts-expect-error sort requires a known routing metric
    providerOptions: { gateway: { sort: 'invalid' } },
  });
  streamText({
    model: gptOss,
    prompt,
    // @ts-expect-error Groq expects a boolean
    providerOptions: { groq: { parallelToolCalls: 'yes' } },
  });
  experimental_streamTextLowMemory({
    model: opus,
    prompt,
    // @ts-expect-error speed only accepts known literals
    providerOptions: { anthropic: { speed: 'slow' } },
  });
  generateObject({
    model: gptOss,
    output: 'no-schema',
    prompt,
    // @ts-expect-error invalid Gateway sort metric
    providerOptions: { gateway: { sort: 'invalid' } },
  });
  streamObject({
    model: gptOss,
    output: 'no-schema',
    prompt,
    // @ts-expect-error invalid Gateway sort metric
    providerOptions: { gateway: { sort: 'invalid' } },
  });
  const widened = { gateway: { sort: 'ttft' }, custom: { enabled: true } };
  generateText({
    model: gptOss,
    prompt,
    providerOptions: widened,
  });
  const dynamicId: string = 'openai/gpt-oss-120b';
  generateText({
    model: dynamicId,
    prompt,
    providerOptions: { gateway: { sort: 'custom' } },
  });
});

it('checks supported routing and upstream options together', () => {
  generateText({
    model,
    prompt,
    providerOptions: {
      gateway: { serviceTier: 'priority', order: ['openai', 'azure'] },
      openai: { reasoningEffort: 'high', store: false },
      azure: { reasoningEffortUpdate: 'low' },
    },
  });
  streamText({
    model,
    prompt,
    // @ts-expect-error invalid routing tier
    providerOptions: { gateway: { serviceTier: 'invalid' } },
  });
  const gpt54 = gateway.chat('openai/gpt-5.4');
  generateText({
    model:
      pin<
        Pinned<
          'openai/gpt-5.4',
          GatewayModelId,
          typeof gpt54,
          { openai?: { reasoningMode?: 'standard' | 'pro' } }
        >
      >(gpt54),
    prompt,
    // @ts-expect-error a supported option still rejects invalid enum values
    providerOptions: { openai: { reasoningMode: 'invalid' } },
  });
  const created = createGateway().languageModel('openai/gpt-6-astra');
  experimental_streamTextLowMemory({
    model:
      pin<
        Pinned<
          'openai/gpt-6-astra',
          GatewayModelId,
          typeof created,
          AstraOptions
        >
      >(created),
    prompt,
    // @ts-expect-error store expects a boolean
    providerOptions: { azure: { store: 'yes' } },
  });
  streamText({
    model:
      pin<
        Pinned<
          'anthropic/claude-opus-5.5',
          GatewayModelId,
          typeof opusModel,
          OpusOptions
        >
      >(opusModel),
    prompt,
    // @ts-expect-error speed only accepts known literals
    providerOptions: { anthropic: { speed: 'slow' } },
  });
  const gemini = gateway('google/gemini-2.5-flash');
  generateText({
    model:
      pin<
        Pinned<
          'google/gemini-2.5-flash',
          GatewayModelId,
          typeof gemini,
          { vertex?: { thinkingConfig?: { thinkingBudget?: number } } }
        >
      >(gemini),
    prompt,
    // @ts-expect-error nested thinkingBudget expects a number
    providerOptions: { vertex: { thinkingConfig: { thinkingBudget: 'high' } } },
  });
});

it('keeps widened, broad, custom and model-unsupported options compatible', () => {
  const widened = {
    gateway: { serviceTier: 'priority', futureOption: true },
    openai: { reasoningMode: 'standard', promptCacheOptions: { ttl: '12h' } },
    custom: { enabled: true },
  };
  const broad: ProviderOptions = widened;
  generateText({ model, prompt, providerOptions: widened });
  streamText({ model, prompt, providerOptions: broad });
  experimental_streamTextLowMemory({ model, prompt, providerOptions: widened });
  const invalid = { ...widened, openai: { ...widened.openai, store: 'yes' } };
  // @ts-expect-error widening one option does not weaken the others
  generateText({ model, prompt, providerOptions: invalid });
  const literal = { gateway: { serviceTier: 'invalid' } } as const;
  // @ts-expect-error preserved literals are still checked
  streamText({ model, prompt, providerOptions: literal });

  generateText({
    model: gateway('openai/gpt-4o'),
    prompt,
    providerOptions: {
      gateway: { serviceTier: 'flex', only: ['future-provider'] },
      openai: { reasoningEffort: 'high', textVerbosity: 'low', future: 42 },
      anthropic: { effort: 'high' },
    },
  });
  generateText({
    model: gateway('openai/gpt-5.4-batch'),
    prompt,
    providerOptions: {
      gateway: { serviceTier: 'flex', zeroDataRetention: true },
    },
  });
  const union = (true as boolean) ? model : opusModel;
  const options = {
    gateway: { order: ['openai', 'anthropic'] },
    openai: { store: false },
  } as const;
  generateText({ model: union, prompt, providerOptions: options });
  generateText({
    model: gateway('openai/gpt-5.4'),
    prompt,
    providerOptions: { openai: { reasoningMode: 'pro' } },
  });
  const dynamicId: string = 'custom/model';
  generateText({
    model: gateway(dynamicId),
    prompt,
    providerOptions: {
      gateway: { sort: 'cost' } satisfies GatewayProviderOptions,
      openai: { store: 'custom' },
    },
  });
  generateText({
    model: 'custom/model',
    prompt,
    providerOptions: {
      gateway: { sort: 'custom' },
      openai: { store: 'custom' },
    },
  });
});

it('checks options on non-language models', () => {
  experimental_decide({
    model: gateway.decision('typesafe-ai/jev'),
    state: prompt,
    questions: { ok: { type: 'boolean', prompt: 'OK?' } },
    providerOptions: {
      gateway: {
        models: [
          {
            model: 'openai/gpt-6-astra',
            when: { probabilityBetween: [0.4, 0.6] },
          },
          'typesafe-ai/jev-1.14.0',
        ],
      },
      typesafe: { longContext: true },
    },
  });
  const embedding = gateway.embedding('openai/text-embedding-3-small');
  embed({
    model:
      pin<
        Pinned<
          'openai/text-embedding-3-small',
          GatewayEmbeddingModelId,
          typeof embedding,
          { openai?: { dimensions?: number } }
        >
      >(embedding),
    value: prompt,
    // @ts-expect-error dimensions expects a number
    providerOptions: { openai: { dimensions: '512' } },
  });
  const image = gateway.image('openai/gpt-image-2');
  generateImage({
    model:
      pin<
        Pinned<
          'openai/gpt-image-2',
          GatewayImageModelId,
          typeof image,
          { openai?: { outputFormat?: 'png' | 'jpeg' | 'webp' | 'gif' } }
        >
      >(image),
    prompt,
    // @ts-expect-error invalid image format
    providerOptions: { openai: { outputFormat: 'bmp' } },
  });
  const speech = gateway.speech('openai/tts-1');
  generateSpeech({
    model:
      pin<
        Pinned<
          'openai/tts-1',
          GatewaySpeechModelId,
          typeof speech,
          { openai?: { speed?: number } }
        >
      >(speech),
    text: prompt,
    // @ts-expect-error speech speed expects a number
    providerOptions: { openai: { speed: 'fast' } },
  });
  const transcription = gateway.transcription('openai/whisper-1');
  transcribe({
    model:
      pin<
        Pinned<
          'openai/whisper-1',
          GatewayTranscriptionModelId,
          typeof transcription,
          { openai?: { temperature?: number } }
        >
      >(transcription),
    audio: new Uint8Array(),
    // @ts-expect-error temperature expects a number
    providerOptions: { openai: { temperature: 'warm' } },
  });
});

it('checks options on ToolLoopAgent', () => {
  new ToolLoopAgent({
    model: astra,
    providerOptions: {
      gateway: { serviceTier: 'priority' },
      openai: { reasoningEffort: 'high', store: false },
    },
  });
  new ToolLoopAgent({
    model: astra,
    // @ts-expect-error invalid routing tier
    providerOptions: { gateway: { serviceTier: 'invalid' } },
  });
  new ToolLoopAgent({
    model,
    // @ts-expect-error store expects a boolean
    providerOptions: { azure: { store: 'yes' } },
  });
});
