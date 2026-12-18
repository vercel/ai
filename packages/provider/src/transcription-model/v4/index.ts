import type { TranscriptionModelV4StreamOptions } from './transcription-model-v4-stream-options';
import type { TranscriptionModelV4StreamPart } from './transcription-model-v4-stream-part';
import type { TranscriptionModelV4StreamResult } from './transcription-model-v4-stream-result';

export type { TranscriptionModelV4 } from './transcription-model-v4';
export type {
  TranscriptionModelV4CallOptions,
  TranscriptionModelV4TimestampGranularity,
} from './transcription-model-v4-call-options';
export type { TranscriptionModelV4Result } from './transcription-model-v4-result';
export type { TranscriptionModelV4StreamOptions } from './transcription-model-v4-stream-options';
export type { TranscriptionModelV4StreamPart } from './transcription-model-v4-stream-part';
export type { TranscriptionModelV4StreamResult } from './transcription-model-v4-stream-result';

// deprecated exports

/**
 * @deprecated Use `TranscriptionModelV4StreamOptions` instead.
 */
export type Experimental_TranscriptionModelV4StreamOptions =
  TranscriptionModelV4StreamOptions;

/**
 * @deprecated Use `TranscriptionModelV4StreamPart` instead.
 */
export type Experimental_TranscriptionModelV4StreamPart =
  TranscriptionModelV4StreamPart;

/**
 * @deprecated Use `TranscriptionModelV4StreamResult` instead.
 */
export type Experimental_TranscriptionModelV4StreamResult =
  TranscriptionModelV4StreamResult;
