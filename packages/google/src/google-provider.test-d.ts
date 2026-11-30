import type {
  Experimental_BatchV4 as BatchV4,
  LanguageModelV4,
} from '@ai-sdk/provider';
import { expectTypeOf, it } from 'vitest';
import { google } from './google-provider';
import type {
  GoogleSpeechTranslationModel} from './index';
import {
  Experimental_GoogleSpeechTranslationModel,
  Experimental_GoogleTranslationModel
} from './index';
import type { GoogleModelId } from './google-language-model-options';
import type { GoogleImageModelId } from './google-image-settings';

it('types batch support on the provider', () => {
  expectTypeOf(google.experimental_batch()).toEqualTypeOf<
    BatchV4<{ text: GoogleModelId; image: GoogleImageModelId }>
  >();
  expectTypeOf(google('gemini-3.6-flash')).toEqualTypeOf<LanguageModelV4>();
  expectTypeOf(
    google.languageModel('gemini-3.6-flash'),
  ).toEqualTypeOf<LanguageModelV4>();
  expectTypeOf(
    google.chat('gemini-3.6-flash'),
  ).toEqualTypeOf<LanguageModelV4>();
  expectTypeOf(
    google.generativeAI('gemini-3.6-flash'),
  ).toEqualTypeOf<LanguageModelV4>();
  expectTypeOf(
    google.interactions('gemini-3.6-flash'),
  ).toEqualTypeOf<LanguageModelV4>();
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
