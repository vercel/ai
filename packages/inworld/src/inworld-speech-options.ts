import type { InworldModelIds } from './inworld-model-catalog';

/**
 * Inworld TTS model IDs.
 *
 * `inworld-tts-2` is the flagship model with natural language steering,
 * delivery modes, reasoning, and custom pronunciations. `inworld-tts-2-flash`
 * is the fastest model for latency-critical workloads.
 *
 * https://docs.inworld.ai/tts/tts-models
 */
export type InworldSpeechModelId = InworldModelIds['speech'] | (string & {});

/**
 * An Inworld voice ID (for example, `'Ashley'` or `'Dennis'`).
 */
export type InworldSpeechVoiceId = string;
