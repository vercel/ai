import type { InworldModelIds } from './inworld-model-catalog';

/**
 * Inworld STT model IDs in `{provider}/{model}` format.
 *
 * https://docs.inworld.ai/api-reference/sttAPI/speechtotext/transcribe
 */
export type InworldTranscriptionModelId =
  | InworldModelIds['transcription']
  | (string & {});
