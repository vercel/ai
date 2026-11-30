import type {
  SpeechTranslationStreamPart,
  StreamSpeechTranslationResult,
} from './stream-translate-result';
import { streamTranslateSpeech } from './stream-translate';
import { logWarnings } from '../logger/log-warnings';

export { streamTranslateSpeech } from './stream-translate';
export type {
  SpeechTranslationStreamPart,
  StreamSpeechTranslationResult,
} from './stream-translate-result';

// deprecated exports

/**
 * @deprecated Use `streamTranslateSpeech` instead.
 */
const experimental_streamTranslate: typeof streamTranslateSpeech = options => {
  logWarnings({
    warnings: [
      {
        type: 'deprecated',
        setting: 'experimental_streamTranslate',
        message: 'Use streamTranslateSpeech instead.',
      },
    ],
  });
  return streamTranslateSpeech(options);
};
export { experimental_streamTranslate };

/**
 * @deprecated Use `StreamSpeechTranslationResult` instead.
 */
export type Experimental_StreamTranslationResult =
  StreamSpeechTranslationResult;

/**
 * @deprecated Use `SpeechTranslationStreamPart` instead.
 */
export type Experimental_TranslationStreamPart = SpeechTranslationStreamPart;
