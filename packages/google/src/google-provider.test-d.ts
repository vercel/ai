import type {
  Experimental_BatchV4 as BatchV4,
  Experimental_RealtimeModelV4 as RealtimeModelV4,
  LanguageModelV4,
} from '@ai-sdk/provider';
import { expectTypeOf, it } from 'vitest';
import { google } from './google-provider';
import {
  type Experimental_GoogleInteractionsRealtimeModel,
  type Experimental_GoogleRealtimeModel,
  Experimental_GoogleSpeechTranslationModel,
  Experimental_GoogleTranslationModel,
  type GoogleSpeechTranslationModel,
} from './index';
import type { GoogleModelId } from './google-language-model-options';
import type { GoogleImageModelId } from './google-image-settings';

it('types batch support on the provider', () => {
  expectTypeOf(google.experimental_batch()).toEqualTypeOf<
    BatchV4<{ text: GoogleModelId; image: GoogleImageModelId }>
  >();
  expectTypeOf(google('gemini-3.6-flash')).toExtend<LanguageModelV4>();
  expectTypeOf(
    google.languageModel('gemini-3.6-flash'),
  ).toExtend<LanguageModelV4>();
  expectTypeOf(google.chat('gemini-3.6-flash')).toExtend<LanguageModelV4>();
  expectTypeOf(
    google.generativeAI('gemini-3.6-flash'),
  ).toExtend<LanguageModelV4>();
  expectTypeOf(
    google.interactions('gemini-3.6-flash'),
  ).toExtend<LanguageModelV4>();
});

it('keeps the deprecated speech translation model aliases usable as values and types', () => {
  expectTypeOf<Experimental_GoogleSpeechTranslationModel>().toEqualTypeOf<GoogleSpeechTranslationModel>();
  expectTypeOf<Experimental_GoogleTranslationModel>().toEqualTypeOf<GoogleSpeechTranslationModel>();
  expectTypeOf(Experimental_GoogleSpeechTranslationModel).toEqualTypeOf<
    typeof GoogleSpeechTranslationModel
  >();
  expectTypeOf(Experimental_GoogleTranslationModel).toEqualTypeOf<
    typeof GoogleSpeechTranslationModel
  >();
});

it('types realtime models by API', () => {
  expectTypeOf(
    google.experimental_realtime('model'),
  ).toEqualTypeOf<Experimental_GoogleRealtimeModel>();
  expectTypeOf(
    google.experimental_realtime('model', { api: 'live' }),
  ).toEqualTypeOf<Experimental_GoogleRealtimeModel>();
  expectTypeOf(
    google.experimental_realtime('model', { api: 'interactions' }),
  ).toEqualTypeOf<Experimental_GoogleInteractionsRealtimeModel>();
  expectTypeOf(
    google.experimental_realtime('model', {
      api: 'interactions',
      conversation: 'continuous',
    }),
  ).toEqualTypeOf<Experimental_GoogleInteractionsRealtimeModel>();
  expectTypeOf(
    google.experimental_realtime('model', { api: 'interactions' }),
  ).toExtend<RealtimeModelV4>();

  // @ts-expect-error conversation requires the Interactions API
  google.experimental_realtime('model', { conversation: 'continuous' });
  const unknownConversation = {
    api: 'interactions',
    conversation: 'other',
  } as const;
  // @ts-expect-error unknown conversation
  google.experimental_realtime('model', unknownConversation);
  // @ts-expect-error unknown api
  google.experimental_realtime('model', { api: 'bidi' });
});
