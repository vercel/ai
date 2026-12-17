import type {
  SpeechTranslationStreamPart,
  StreamSpeechTranslationResult,
} from './stream-translate-result';
import { streamSpeechTranslation } from './stream-translate';
import { logWarnings } from '../logger/log-warnings';

export { streamSpeechTranslation } from './stream-translate';
export type {
  SpeechTranslationStreamPart,
  StreamSpeechTranslationResult,
} from './stream-translate-result';

// deprecated exports

/**
 * @deprecated Use `streamSpeechTranslation` instead.
 */
const experimental_streamTranslate: typeof streamSpeechTranslation =
  options => {
    logWarnings({
      warnings: [
        {
          type: 'deprecated',
          setting: 'experimental_streamTranslate',
          message: 'Use streamSpeechTranslation instead.',
        },
      ],
    });
    return streamSpeechTranslation(options);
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
