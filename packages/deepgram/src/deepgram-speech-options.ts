import type { DeepgramModelIds } from './deepgram-model-catalog';
// Deepgram TTS voices are addressed by voice family; the upstream model ID
// is composed from the family, the `voice` option, and the `language`
// option (`<family>-<voice>-<language>`, e.g. 'aura-2' + 'thalia' + 'en' →
// 'aura-2-thalia-en', 'flux' + 'haley' + 'en' → 'flux-haley-en'). The `voice`
// option can also be the full name of a voice of the family. Voice lists: https://developers.deepgram.com/docs/tts-models (Aura) and
// https://developers.deepgram.com/docs/flux-tts/voices (Flux TTS).
export type DeepgramSpeechModelId = DeepgramModelIds['speech'] | (string & {});
