import { google } from '@ai-sdk/google';
import {
  openai,
  type OpenAILanguageModelChatOptions,
  type OpenAILanguageModelResponsesOptions,
} from '@ai-sdk/openai';
import { xai } from '@ai-sdk/xai';
import type {
  InferModelProviderOptions,
  LanguageModelV4,
} from '@ai-sdk/provider';
import type { ProviderOptions } from '@ai-sdk/provider-utils';
import { describe, expectTypeOf, it } from 'vitest';
import { experimental_decide } from '../decide';
import { embed, embedMany } from '../embed';
import { experimental_extract } from '../extract';
import { generateImage } from '../generate-image';
import { generateSpeech } from '../generate-speech';
import {
  experimental_streamTextLowMemory,
  generateText,
  streamText,
} from '../generate-text';
import { experimental_generateVideo } from '../generate-video';
import { MockLanguageModelV4 } from '../test/mock-language-model-v4';
import { transcribe } from '../transcribe';
import type { LanguageModel } from '../types';

type KnownKeys<T> = keyof {
  [K in keyof T as string extends K ? never : K]: T[K];
};

describe('model-aware providerOptions', () => {
  const prompt = 'Hello';
  const astra = openai('gpt-6.2-astra');
  const gpt5 = openai('gpt-5');

  it('types openai responses options automatically in generateText and streamText', () => {
    generateText({
      model: astra,
      prompt,
      providerOptions: {
        openai: {
          reasoningEffort: 'high',
          reasoningEffortUpdate: 'medium',
          reasoningContext: 'all_turns',
          serviceTier: 'ultrafast',
          store: false,
        },
      },
    });

    streamText({
      model: astra,
      prompt,
      providerOptions: {
        openai: {
          reasoningEffort: 'xhigh',
          reasoningContext: 'current_turn',
          promptCacheOptions: { mode: 'explicit', ttl: '12h' },
        },
      },
    });

    type AstraKeys = KnownKeys<
      NonNullable<InferModelProviderOptions<typeof astra>['openai']>
    >;
    type Gpt4oKeys = KnownKeys<
      NonNullable<
        InferModelProviderOptions<ReturnType<typeof openai<'gpt-4o'>>>['openai']
      >
    >;
    expectTypeOf<'reasoningEffortUpdate'>().toExtend<AstraKeys>();
    expectTypeOf<'promptCacheRetention'>().not.toExtend<AstraKeys>();
    expectTypeOf<'reasoningEffort'>().not.toExtend<Gpt4oKeys>();
    expectTypeOf<'store'>().toExtend<Gpt4oKeys>();
  });

  it('catches invalid types and invalid enum values on supported options', () => {
    generateText({
      model: astra,
      prompt,
      providerOptions: {
        openai: {
          reasoningEffort: 'xhigh',
          // @ts-expect-error invalid serviceTier value should only error on this property
          serviceTier: 'bingo',
          reasoningContext: 'auto',
        },
      },
    });
    generateText({
      model: astra,
      prompt,
      // @ts-expect-error store expects boolean
      providerOptions: { openai: { store: 'yes' } },
    });
    generateText({
      model: astra,
      prompt,
      // @ts-expect-error invalid reasoningContext value
      providerOptions: { openai: { reasoningContext: 'invalid' } },
    });
    streamText({
      model: astra,
      prompt,
      // @ts-expect-error maxToolCalls expects number
      providerOptions: { openai: { maxToolCalls: 'five' } },
    });
    generateText({
      model: gpt5,
      prompt,
      // @ts-expect-error invalid even when the model suggests fewer values
      providerOptions: { openai: { reasoningContext: 'invalid' } },
    });
    streamText({
      model: openai.chat('gpt-4o'),
      prompt,
      // @ts-expect-error strictJsonSchema expects boolean
      providerOptions: { openai: { strictJsonSchema: 'true' } },
    });
    generateText({
      model: openai.completion('gpt-3.5-turbo-instruct'),
      prompt,
      // @ts-expect-error echo expects boolean
      providerOptions: { openai: { echo: 'yes' } },
    });
  });

  it('resolves dated snapshot model IDs and falls back cleanly for dynamic IDs', () => {
    generateText({
      model: openai('gpt-6.2-astra-2026-10-01'),
      prompt,
      // @ts-expect-error invalid reasoningContext value
      providerOptions: { openai: { reasoningContext: 'invalid' } },
    });

    const dynamicModelId: string = 'gpt-custom';
    generateText({
      model: openai(dynamicModelId),
      prompt,
      providerOptions: { openai: { reasoningEffort: 'high', store: false } },
    });
  });

  it('accepts widened enum strings from variables across text APIs', () => {
    const providerOptions = {
      openai: {
        reasoningContext: 'all_turns',
        store: false,
        futureOption: true,
      },
      gateway: { tags: ['provider-options'] },
    };
    expectTypeOf(
      providerOptions.openai.reasoningContext,
    ).toEqualTypeOf<string>();

    generateText({ model: gpt5, prompt, providerOptions });
    streamText({ model: gpt5, prompt, providerOptions });
    experimental_streamTextLowMemory({ model: gpt5, prompt, providerOptions });

    const dynamicId: string = 'gpt-custom';
    streamText({ model: openai(dynamicId), prompt, providerOptions });

    // Nested enum strings and string arrays in variables
    const nested = {
      openai: {
        promptCacheOptions: { mode: 'explicit', ttl: '12h', prewarm: true },
        include: ['reasoning.encrypted_content'],
      },
    };
    generateText({ model: astra, prompt, providerOptions: nested });
    streamText({ model: astra, prompt, providerOptions: nested });
    experimental_streamTextLowMemory({
      model: astra,
      prompt,
      providerOptions: nested,
    });

    // Inline and `as const` readonly arrays
    generateText({
      model: astra,
      prompt,
      providerOptions: { openai: { include: ['reasoning.encrypted_content'] } },
    });
    const constArray = {
      openai: {
        include: ['reasoning.encrypted_content'],
        allowedTools: { toolNames: ['weather'], mode: 'auto' },
      },
    } as const;
    generateText({ model: astra, prompt, providerOptions: constArray });
    streamText({ model: astra, prompt, providerOptions: constArray });
    experimental_streamTextLowMemory({
      model: astra,
      prompt,
      providerOptions: constArray,
    });

    // Union of valid widened provider-option bags (top-level and nested)
    const bagA = { openai: { reasoningContext: 'all_turns' } };
    const bagB = { openai: { serviceTier: 'priority' } };
    const selected = (true as boolean) ? bagA : bagB;
    generateText({ model: gpt5, prompt, providerOptions: selected });
    streamText({ model: gpt5, prompt, providerOptions: selected });
    experimental_streamTextLowMemory({
      model: gpt5,
      prompt,
      providerOptions: selected,
    });

    const nestedUnion = (true as boolean)
      ? { reasoningContext: 'all_turns' }
      : { serviceTier: 'priority' };
    generateText({
      model: gpt5,
      prompt,
      providerOptions: { openai: nestedUnion },
    });
  });

  it('checks known option types and preserved enum literals in variables', () => {
    const invalidType = { openai: { store: 'yes' } };
    const invalidLiteral = {
      openai: { reasoningContext: 'invalid' as const },
    };
    const mixed = { openai: { reasoningContext: 'all_turns', store: 'yes' } };
    const validLiteral = { openai: { reasoningContext: 'all_turns' as const } };
    const invalidNestedType = {
      openai: { promptCacheOptions: { prewarm: 'yes' } },
    };
    const invalidNestedLiteral = {
      openai: { promptCacheOptions: { mode: 'invalid' as const } },
    };
    const invalidArrayElement = { openai: { include: [123] } };
    const invalidConstArrayElement = {
      openai: { include: ['invalid'] },
    } as const;
    const mixedUnion = (true as boolean)
      ? { openai: { reasoningContext: 'all_turns' } }
      : { openai: { store: 'yes' } };

    generateText({ model: gpt5, prompt, providerOptions: validLiteral });
    // @ts-expect-error widening only applies to string-valued options
    generateText({ model: gpt5, prompt, providerOptions: invalidType });
    // @ts-expect-error a known invalid literal is still rejected
    streamText({ model: gpt5, prompt, providerOptions: invalidLiteral });
    const mixedOptions = { model: gpt5, prompt, providerOptions: mixed };
    // @ts-expect-error a widened enum does not disable checking of other options
    experimental_streamTextLowMemory(mixedOptions);
    // @ts-expect-error invalid nested boolean option is still rejected
    generateText({ model: astra, prompt, providerOptions: invalidNestedType });
    generateText({
      model: astra,
      prompt,
      // @ts-expect-error invalid nested enum literal is still rejected
      providerOptions: invalidNestedLiteral,
    });
    generateText({
      model: astra,
      prompt,
      // @ts-expect-error invalid array element type is still rejected
      providerOptions: invalidArrayElement,
    });
    generateText({
      model: astra,
      prompt,
      // @ts-expect-error invalid const array enum literal is still rejected
      providerOptions: invalidConstArrayElement,
    });
    // @ts-expect-error union containing an invalid bag is still rejected
    generateText({ model: gpt5, prompt, providerOptions: mixedUnion });
  });

  it('accepts broadly typed options, extension keys, and schema-valid values', () => {
    const providerOptions: ProviderOptions = {
      openai: { store: false, futureOption: 'enabled' },
    };
    generateText({ model: astra, prompt, providerOptions });
    streamText({ model: astra, prompt, providerOptions });

    generateText({
      model: openai('gpt-4o'),
      prompt,
      providerOptions: {
        openai: {
          reasoningContext: 'all_turns',
        } satisfies OpenAILanguageModelResponsesOptions,
      },
    });
    streamText({
      model: openai.chat('gpt-4o'),
      prompt,
      providerOptions: {
        openai: { store: false } satisfies OpenAILanguageModelChatOptions,
      },
    });

    // Passing unsupported model-specific keys or values does not break existing callers
    generateText({
      model: openai('gpt-4o'),
      prompt,
      providerOptions: {
        openai: { reasoningEffort: 'low', reasoningContext: 'all_turns' },
      },
    });
    generateText({
      model: gpt5,
      prompt,
      providerOptions: {
        openai: { reasoningContext: 'all_turns', serviceTier: 'ultrafast' },
      },
    });

    // Multi-provider providerOptions objects keep working
    generateText({
      model: astra,
      prompt,
      providerOptions: {
        openai: { store: false, futureOption: { enabled: true } },
        anthropic: { cacheControl: { type: 'ephemeral' } },
      },
    });

    // Union models keep working
    const unionModel = (true as boolean) ? astra : openai('gpt-4o');
    generateText({
      model: unionModel,
      prompt,
      providerOptions: { openai: { store: false, reasoningEffort: 'high' } },
    });

    // Plain LanguageModel / MockLanguageModelV4 still accept arbitrary ProviderOptions
    const plainModel: LanguageModel = new MockLanguageModelV4();
    generateText({
      model: plainModel,
      prompt,
      providerOptions: { custom: { foo: 'bar' } },
    });

    // Returned OpenAI models remain assignable to LanguageModelV4
    const model: LanguageModelV4 = astra;
    expectTypeOf(model).toEqualTypeOf<LanguageModelV4>();
  });

  it('types providerOptions for Google, xAI, and non-language model calls', () => {
    // Google language models hide Vertex-only options and check known option types
    const geminiFlash = google('gemini-2.5-flash');
    type GeminiFlashKeys = KnownKeys<
      NonNullable<InferModelProviderOptions<typeof geminiFlash>['google']>
    >;
    expectTypeOf<'thinkingConfig'>().toExtend<GeminiFlashKeys>();
    expectTypeOf<'labels'>().not.toExtend<GeminiFlashKeys>();
    expectTypeOf<'sharedRequestType'>().not.toExtend<GeminiFlashKeys>();

    generateText({
      model: geminiFlash,
      prompt,
      providerOptions: {
        google: {
          thinkingConfig: { includeThoughts: true, thinkingBudget: 1024 },
          serviceTier: 'flex',
        },
      },
    });
    generateText({
      model: geminiFlash,
      prompt,
      providerOptions: {
        google: {
          // @ts-expect-error structuredOutputs expects boolean
          structuredOutputs: 'yes',
        },
      },
    });

    // xAI language and image models narrow options per model
    const grok = xai('grok-4.7');
    type GrokKeys = KnownKeys<
      NonNullable<InferModelProviderOptions<typeof grok>['xai']>
    >;
    expectTypeOf<'reasoningEffort'>().toExtend<GrokKeys>();
    expectTypeOf<'reasoningSummary'>().not.toExtend<GrokKeys>();

    generateText({
      model: grok,
      prompt,
      providerOptions: { xai: { reasoningEffort: 'xhigh', store: false } },
    });
    generateText({
      model: grok,
      prompt,
      providerOptions: {
        xai: {
          // @ts-expect-error invalid reasoningEffort value
          reasoningEffort: 'ultra',
        },
      },
    });

    // Embeddings (model-aware dimensions hiding on text-embedding-ada-002)
    const ada = openai.embedding('text-embedding-ada-002');
    const emb3 = openai.embedding('text-embedding-3-small');
    type AdaKeys = KnownKeys<
      NonNullable<InferModelProviderOptions<typeof ada>['openai']>
    >;
    type Emb3Keys = KnownKeys<
      NonNullable<InferModelProviderOptions<typeof emb3>['openai']>
    >;
    expectTypeOf<'dimensions'>().not.toExtend<AdaKeys>();
    expectTypeOf<'dimensions'>().toExtend<Emb3Keys>();

    embed({
      model: emb3,
      value: 'hello',
      providerOptions: { openai: { dimensions: 512, user: 'u1' } },
    });
    embedMany({
      model: google.embedding('gemini-embedding-001'),
      values: ['a', 'b'],
      providerOptions: {
        google: {
          // @ts-expect-error outputDimensionality expects number
          outputDimensionality: '256',
        },
      },
    });

    // Image, speech, transcription, video, decision, extraction
    const gptImage26 = openai.image('gpt-image-2.6-flare');
    const gptImage1 = openai.image('gpt-image-1');
    type GptImage26Keys = KnownKeys<
      NonNullable<InferModelProviderOptions<typeof gptImage26>['openai']>
    >;
    type GptImage1Keys = KnownKeys<
      NonNullable<InferModelProviderOptions<typeof gptImage1>['openai']>
    >;
    expectTypeOf<'frameCount'>().toExtend<GptImage26Keys>();
    expectTypeOf<'frameDurationMs'>().toExtend<GptImage26Keys>();
    expectTypeOf<'frameCount'>().not.toExtend<GptImage1Keys>();
    expectTypeOf<'frameDurationMs'>().not.toExtend<GptImage1Keys>();

    generateImage({
      model: gptImage26,
      prompt: 'a red panda waving hello',
      providerOptions: {
        openai: {
          outputFormat: 'gif',
          frameCount: 9,
          frameDurationMs: 200,
          complexity: 'low',
        },
      },
    });
    generateImage({
      model: gptImage1,
      prompt: 'a cat',
      providerOptions: {
        openai: {
          // @ts-expect-error invalid outputFormat value
          outputFormat: 'bmp',
        },
      },
    });
    generateImage({
      model: xai.image('grok-imagine-image-2.0'),
      prompt: 'a cat',
      providerOptions: { xai: { resolution: '1.5k', quality: 'medium' } },
    });
    generateImage({
      model: gptImage1,
      prompt: 'a cat',
      providerOptions: {
        openai: {
          // @ts-expect-error quality expects string
          quality: 123,
        },
      },
    });
    generateSpeech({
      model: openai.speech('tts-1'),
      text: 'hi',
      providerOptions: {
        openai: {
          // @ts-expect-error speed expects number
          speed: 'fast',
        },
      },
    });
    transcribe({
      model: openai.transcription('whisper-1'),
      audio: new Uint8Array(),
      providerOptions: {
        openai: {
          // @ts-expect-error temperature expects number
          temperature: 'warm',
        },
      },
    });
    experimental_generateVideo({
      model: xai.video('grok-imagine-video'),
      prompt: 'waves',
      providerOptions: {
        xai: {
          // @ts-expect-error pollIntervalMs expects number
          pollIntervalMs: '1000',
        },
      },
    });
    experimental_decide({
      model: openai.decisionModel('gpt-6-luna'),
      state: 'text',
      questions: { ok: { type: 'boolean', prompt: 'ok?' } },
      providerOptions: { openai: { store: false } },
    });
    experimental_extract({
      model: google.extractionModel('gemini-2.5-flash'),
      state: 'text',
      fields: { name: { type: 'text', description: 'name' } },
      providerOptions: { google: { structuredOutputs: true } },
    });
  });
});
