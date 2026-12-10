export type InworldSpeechAudioEncoding =
  | 'LINEAR16'
  | 'MP3'
  | 'OGG_OPUS'
  | 'ALAW'
  | 'MULAW'
  | 'FLAC'
  | 'PCM'
  | 'WAV';

export type InworldSpeechDeliveryMode = 'STABLE' | 'BALANCED' | 'CREATIVE';

export type InworldSpeechTimestampType = 'WORD' | 'CHARACTER';

export type InworldSpeechTextNormalization = 'ON' | 'OFF';

export type InworldSpeechAudioConfig = {
  audioEncoding: InworldSpeechAudioEncoding;
  bitRate?: number;
  sampleRateHertz?: number;
  speakingRate?: number;
};

export type InworldSpeechSynthesisContext = {
  previousRequests?: Array<{ text: string }>;
  reasoning?: 'REASONING_ON';
  reasoningContext?: string;
};

export type InworldSpeechPronunciationDictionarySettings = {
  dictionaries: Array<{ dictionary: string }>;
};

export type InworldSpeechLipsyncConfig = {
  visemeSet?: 'OPENXR';
};

/**
 * Request body for `POST /tts/v1/voice`.
 *
 * https://docs.inworld.ai/api-reference/ttsAPI/texttospeech/synthesize-speech
 */
export type InworldSpeechAPITypes = {
  text: string;
  voiceId: string;
  modelId: string;
  audioConfig: InworldSpeechAudioConfig;
  language?: string;
  deliveryMode?: InworldSpeechDeliveryMode;
  temperature?: number;
  timestampType?: InworldSpeechTimestampType;
  applyTextNormalization?: InworldSpeechTextNormalization;
  enhanceGeneration?: boolean;
  synthesisContext?: InworldSpeechSynthesisContext;
  enableCustomPronunciation?: boolean;
  pronunciationDictionarySettings?: InworldSpeechPronunciationDictionarySettings;
  lipsyncConfig?: InworldSpeechLipsyncConfig;
};
