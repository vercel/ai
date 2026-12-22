/**
 * Fish Audio transcription model ID, sent to `POST /v1/asr` as the `model`
 * HTTP header, matching `/v1/tts`.
 *
 * https://docs.fish.audio/api-reference/endpoint/openapi-v1/speech-to-text
 */
export type FishAudioTranscriptionModelId = 'transcribe-1' | (string & {});
