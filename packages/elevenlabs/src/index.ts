export {
  createElevenLabs,
  elevenLabs,
  /** @deprecated Use `elevenLabs` instead. */
  elevenLabs as elevenlabs,
} from './elevenlabs-provider';
export type {
  ElevenLabsProvider,
  ElevenLabsProviderSettings,
} from './elevenlabs-provider';
export type {
  ElevenLabsSpeechModelId,
  ElevenLabsSpeechVoiceId,
} from './elevenlabs-speech-options';
export type { ElevenLabsSpeechModelOptions } from './elevenlabs-speech-model-options';
export type { ElevenLabsTranscriptionModelOptions } from './elevenlabs-transcription-model-options';
export type {
  ElevenLabsRealtimeTranscriptionWord,
  ElevenLabsStreamingTranscriptionProviderMetadata,
} from './elevenlabs-transcription-provider-metadata';
export { VERSION } from './version';

export { elevenLabsModelCapabilities } from './elevenlabs-model-capabilities';
