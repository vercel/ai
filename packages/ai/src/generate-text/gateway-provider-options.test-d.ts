import {
  createGateway,
  gateway,
  type GatewayProviderOptions,
} from '@ai-sdk/gateway';
import type { ProviderOptions } from '@ai-sdk/provider-utils';
import { it } from 'vitest';
import { ToolLoopAgent } from '../agent';
import { experimental_decide } from '../decide';
import { embed } from '../embed';
import { generateImage } from '../generate-image';
import { generateObject, streamObject } from '../generate-object';
import { generateSpeech } from '../generate-speech';
import {
  experimental_streamTextLowMemory,
  generateText,
  streamText,
} from '../generate-text';
import { transcribe } from '../transcribe';

const prompt = 'Hello';
const model = gateway('openai/gpt-6-astra');

it('infers routing and upstream options from bare Gateway model IDs', () => {
  generateText({
    model: 'openai/gpt-oss-120b',
    prompt,
    providerOptions: {
      gateway: { sort: 'ttft', order: ['groq', 'cerebras'] },
      groq: { reasoningEffort: 'high' },
    },
  });
  generateText({
    model: 'openai/gpt-oss-120b',
    prompt,
    // @ts-expect-error sort requires a known routing metric
    providerOptions: { gateway: { sort: 'invalid' } },
  });
  streamText({
    model: 'openai/gpt-oss-120b',
    prompt,
    // @ts-expect-error Groq expects a boolean
    providerOptions: { groq: { parallelToolCalls: 'yes' } },
  });
  experimental_streamTextLowMemory({
    model: 'anthropic/claude-opus-5.5',
    prompt,
    // @ts-expect-error speed only accepts known literals
    providerOptions: { anthropic: { speed: 'slow' } },
  });
  generateObject({
    model: 'openai/gpt-oss-120b',
    output: 'no-schema',
    prompt,
    // @ts-expect-error invalid Gateway sort metric
    providerOptions: { gateway: { sort: 'invalid' } },
  });
  streamObject({
    model: 'openai/gpt-oss-120b',
    output: 'no-schema',
    prompt,
    // @ts-expect-error invalid Gateway sort metric
    providerOptions: { gateway: { sort: 'invalid' } },
  });
  const widened = { gateway: { sort: 'ttft' }, custom: { enabled: true } };
  generateText({
    model: 'openai/gpt-oss-120b',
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
  generateText({
    model: gateway.chat('openai/gpt-5.4'),
    prompt,
    // @ts-expect-error a supported option still rejects invalid enum values
    providerOptions: { openai: { reasoningMode: 'invalid' } },
  });
  experimental_streamTextLowMemory({
    model: createGateway().languageModel('openai/gpt-6-astra'),
    prompt,
    // @ts-expect-error store expects a boolean
    providerOptions: { azure: { store: 'yes' } },
  });
  streamText({
    model: gateway('anthropic/claude-opus-5.5'),
    prompt,
    // @ts-expect-error speed only accepts known literals
    providerOptions: { anthropic: { speed: 'slow' } },
  });
  generateText({
    model: gateway('google/gemini-2.5-flash'),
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
  const union = (true as boolean)
    ? model
    : gateway('anthropic/claude-opus-5.5');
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
  embed({
    model: gateway.embedding('openai/text-embedding-3-small'),
    value: prompt,
    // @ts-expect-error dimensions expects a number
    providerOptions: { openai: { dimensions: '512' } },
  });
  generateImage({
    model: gateway.image('openai/gpt-image-2'),
    prompt,
    // @ts-expect-error invalid image format
    providerOptions: { openai: { outputFormat: 'bmp' } },
  });
  generateSpeech({
    model: gateway.speech('openai/tts-1'),
    text: prompt,
    // @ts-expect-error speech speed expects a number
    providerOptions: { openai: { speed: 'fast' } },
  });
  transcribe({
    model: gateway.transcription('openai/whisper-1'),
    audio: new Uint8Array(),
    // @ts-expect-error temperature expects a number
    providerOptions: { openai: { temperature: 'warm' } },
  });
});

it('checks options on ToolLoopAgent', () => {
  new ToolLoopAgent({
    model: 'openai/gpt-6-astra',
    providerOptions: {
      gateway: { serviceTier: 'priority' },
      openai: { reasoningEffort: 'high', store: false },
    },
  });
  new ToolLoopAgent({
    model: 'openai/gpt-6-astra',
    // @ts-expect-error invalid routing tier
    providerOptions: { gateway: { serviceTier: 'invalid' } },
  });
  new ToolLoopAgent({
    model,
    // @ts-expect-error store expects a boolean
    providerOptions: { azure: { store: 'yes' } },
  });
});
