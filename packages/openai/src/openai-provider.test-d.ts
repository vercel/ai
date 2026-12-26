import type {
  Experimental_BatchV4 as BatchV4,
  ImageModelV4,
  LanguageModelV4,
} from '@ai-sdk/provider';
import { expectTypeOf, it } from 'vitest';
import {
  Experimental_OpenAISpeechTranslationModel,
  Experimental_OpenAITranslationModel,
  openai,
  type OpenAILanguageModelResponsesOptions,
  type OpenAIResponsesFilePartOptions,
  type OpenAISpeechTranslationModel,
} from './index';
import type { OpenAIImageModelProviderOptions } from './openai-provider-options';
import type { OpenAIResponsesModelId } from './responses/openai-responses-language-model-options';

it('types batch support on the OpenAI provider', () => {
  expectTypeOf(openai.experimental_batch()).toMatchTypeOf<
    BatchV4<{ text: OpenAIResponsesModelId }>
  >();
  expectTypeOf(openai('gpt-5.6')).toExtend<LanguageModelV4>();
  expectTypeOf(openai.languageModel('gpt-5.6')).toExtend<LanguageModelV4>();
  expectTypeOf(openai.responses('gpt-5.6')).toExtend<LanguageModelV4>();
  expectTypeOf(openai.chat('gpt-5.6')).toExtend<LanguageModelV4>();
  expectTypeOf(
    openai.completion('gpt-3.5-turbo-instruct'),
  ).toExtend<LanguageModelV4>();
});

it('types GPT Image 2.5 models', () => {
  expectTypeOf(openai.image('gpt-image-2.5-flare')).toExtend<ImageModelV4>();
  expectTypeOf(
    openai.image('gpt-image-2.5-flare-2026-09-08'),
  ).toExtend<ImageModelV4>();
  expectTypeOf(openai.image('gpt-image-2.5-sunburst')).toExtend<ImageModelV4>();
  expectTypeOf(
    openai.image('gpt-image-2.5-sunburst-2026-09-08'),
  ).toExtend<ImageModelV4>();
});

it('suggests image formats and related options from the model catalog', () => {
  type KnownKeys<T> = keyof {
    [K in keyof T as string extends K ? never : K]: T[K];
  };
  type Flare = OpenAIImageModelProviderOptions<'gpt-image-2.6-flare'>;
  type Alias =
    OpenAIImageModelProviderOptions<'gpt-image-2.5-flare-2026-09-08'>;
  type DallE3 = OpenAIImageModelProviderOptions<'dall-e-3'>;
  type ExtraKeys = 'svg' | 'frameCount' | 'frameDurationMs' | 'complexity';

  expectTypeOf<Flare['outputFormat']>().toEqualTypeOf<
    'png' | 'jpeg' | 'webp' | 'gif' | 'svg' | undefined
  >();
  expectTypeOf<ExtraKeys>().toExtend<KnownKeys<Flare>>();
  expectTypeOf<Extract<ExtraKeys, KnownKeys<Alias>>>().toBeNever();
  expectTypeOf<Extract<ExtraKeys, KnownKeys<DallE3>>>().toBeNever();
  expectTypeOf<Alias['outputFormat']>().not.toEqualTypeOf<
    Flare['outputFormat']
  >();
  expectTypeOf<DallE3['outputFormat']>().not.toEqualTypeOf<
    Alias['outputFormat']
  >();
  expectTypeOf<
    OpenAIImageModelProviderOptions<'custom-image-model'>
  >().toEqualTypeOf<OpenAIImageModelProviderOptions>();
});

it('types the explicit compaction trigger option', () => {
  expectTypeOf<
    OpenAILanguageModelResponsesOptions['compactionTrigger']
  >().toEqualTypeOf<boolean | undefined>();
});

it('types audioFormat and promptCacheBreakpoint on OpenAIResponsesFilePartOptions', () => {
  const pcmWithBreakpoint = {
    audioFormat: { type: 'audio/pcm', sampleRate: 16000 },
    promptCacheBreakpoint: { mode: 'explicit', ttl: '30m' },
  } satisfies OpenAIResponsesFilePartOptions;

  expectTypeOf(pcmWithBreakpoint.promptCacheBreakpoint).toMatchTypeOf<
    OpenAIResponsesFilePartOptions['promptCacheBreakpoint']
  >();
});

it('keeps the deprecated speech translation model aliases usable as values and types', () => {
  expectTypeOf<Experimental_OpenAISpeechTranslationModel>().toEqualTypeOf<OpenAISpeechTranslationModel>();
  expectTypeOf<Experimental_OpenAITranslationModel>().toEqualTypeOf<OpenAISpeechTranslationModel>();
  expectTypeOf(Experimental_OpenAISpeechTranslationModel).toEqualTypeOf<
    typeof OpenAISpeechTranslationModel
  >();
  expectTypeOf(Experimental_OpenAITranslationModel).toEqualTypeOf<
    typeof OpenAISpeechTranslationModel
  >();
});
