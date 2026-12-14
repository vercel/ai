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
  type OpenAIImageModelEditOptions,
  type OpenAIImageModelGenerationOptions,
  type OpenAILanguageModelResponsesOptions,
  type OpenAIResponsesFilePartOptions,
  type OpenAIResponsesSystemMessageOptions,
  type OpenAIResponsesToolResultOptions,
  type OpenAISpeechTranslationModel,
} from './index';
import type { OpenAIResponsesModelId } from './responses/openai-responses-language-model-options';

it('types batch support on the OpenAI provider', () => {
  expectTypeOf(openai.experimental_batch()).toMatchTypeOf<
    BatchV4<{ text: OpenAIResponsesModelId }>
  >();
  expectTypeOf(openai('gpt-5.6')).toEqualTypeOf<LanguageModelV4>();
  expectTypeOf(
    openai.languageModel('gpt-5.6'),
  ).toEqualTypeOf<LanguageModelV4>();
  expectTypeOf(openai.responses('gpt-5.6')).toEqualTypeOf<LanguageModelV4>();
  expectTypeOf(openai.chat('gpt-5.6')).toEqualTypeOf<LanguageModelV4>();
  expectTypeOf(
    openai.completion('gpt-3.5-turbo-instruct'),
  ).toEqualTypeOf<LanguageModelV4>();
});

it('types GPT Image 2.5 models', () => {
  expectTypeOf(
    openai.image('gpt-image-2.5-flare'),
  ).toEqualTypeOf<ImageModelV4>();
  expectTypeOf(
    openai.image('gpt-image-2.5-flare-2026-09-08'),
  ).toEqualTypeOf<ImageModelV4>();
  expectTypeOf(
    openai.image('gpt-image-2.5-sunburst'),
  ).toEqualTypeOf<ImageModelV4>();
  expectTypeOf(
    openai.image('gpt-image-2.5-sunburst-2026-09-08'),
  ).toEqualTypeOf<ImageModelV4>();
});

it('restricts GIF output to image generation', () => {
  expectTypeOf<{
    outputFormat: 'gif';
  }>().toExtend<OpenAIImageModelGenerationOptions>();
  expectTypeOf<{
    outputFormat: 'gif';
  }>().not.toExtend<OpenAIImageModelEditOptions>();
});

it('checks Responses options on requests, messages and tool results', () => {
  expectTypeOf<{
    promptCacheOptions: { ttl: '24h' };
  }>().not.toExtend<OpenAILanguageModelResponsesOptions>();
  expectTypeOf<{
    textFormatUpdate: { type: 'json_object' };
  }>().not.toExtend<OpenAIResponsesSystemMessageOptions>();
  expectTypeOf<{
    additionalTools: [{ type: 'function'; name: 'missing_parameters' }];
  }>().not.toExtend<OpenAIResponsesToolResultOptions>();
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
