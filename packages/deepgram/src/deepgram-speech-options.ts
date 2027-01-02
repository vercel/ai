// Full voice model IDs (`<family>-<voice>-<language>`), or a voice family
// ('aura', 'aura-2', 'flux') that composes the model ID from the `voice` and
// `language` options ('aura-2' + 'thalia' + 'en' → 'aura-2-thalia-en',
// 'flux' + 'haley' + 'en' → 'flux-haley-en'). The `voice`
// option can also be the full name of a voice of the family. Voice lists:
// https://developers.deepgram.com/docs/tts-models (Aura) and
// https://developers.deepgram.com/docs/flux-tts/voices (Flux TTS).
export type DeepgramSpeechModelId =
  | 'aura'
  | 'aura-2'
  | 'flux'
  | 'aura-asteria-en'
  | 'aura-2-asteria-en'
  | 'aura-2-thalia-en'
  | 'aura-2-helena-en'
  | 'aura-2-orpheus-en'
  | 'aura-2-zeus-en'
  | 'aura-luna-en'
  | 'aura-stella-en'
  | (string & {});
