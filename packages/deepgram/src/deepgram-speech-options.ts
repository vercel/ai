// Full voice model IDs (`<family>-<voice>-<language>`), or a voice family
// ('aura', 'aura-2') that composes the model ID from the `voice` and
// `language` options ('aura-2' + 'thalia' + 'en' → 'aura-2-thalia-en').
// Full voice list: https://developers.deepgram.com/docs/tts-models
export type DeepgramSpeechModelId =
  | 'aura'
  | 'aura-2'
  | 'aura-asteria-en'
  | 'aura-2-asteria-en'
  | 'aura-2-thalia-en'
  | 'aura-2-helena-en'
  | 'aura-2-orpheus-en'
  | 'aura-2-zeus-en'
  | 'aura-luna-en'
  | 'aura-stella-en'
  | (string & {});
