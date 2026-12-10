/**
 * Inworld STT model IDs in `{provider}/{model}` format.
 *
 * https://docs.inworld.ai/api-reference/sttAPI/speechtotext/transcribe
 */
export type InworldTranscriptionModelId =
  | 'inworld/inworld-stt-1'
  | (string & {});
