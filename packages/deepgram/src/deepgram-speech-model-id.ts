import { InvalidArgumentError, type SharedV4Warning } from '@ai-sdk/provider';
import {
  deepgramSpeechModelIds,
  getDeepgramSpeechModelEntry,
} from './deepgram-model-catalog';
import { sanitizeWarningText } from './deepgram-warning-text';

/**
 * Flux TTS voices (`flux-<voice>-<language>`) are served only by `/v2/speak`;
 * Aura voices only by `/v1/speak`.
 */
export function isDeepgramFluxSpeechModelId(modelId: string): boolean {
  return getDeepgramSpeechModelEntry(modelId).requestConfig.speech.flux;
}

type DeepgramSpeechVoiceFamily = (typeof deepgramSpeechModelIds)[number];

/**
 * English voices used when no voice is set. Aura-2: the first featured voice,
 * https://developers.deepgram.com/docs/tts-models. Aura-1: the default of
 * Deepgram's API. Flux: the default of Deepgram's CLI.
 */
const defaultVoices: Record<DeepgramSpeechVoiceFamily, string> = {
  aura: 'asteria',
  'aura-2': 'thalia',
  flux: 'alexis',
};

/**
 * The voice family that a voice or model ID starts with. `aura-2-` IDs also
 * start with `aura-`, so the longest family wins.
 */
function getVoiceFamily(id: string): DeepgramSpeechVoiceFamily | undefined {
  return deepgramSpeechModelIds
    .filter(family => id === family || id.startsWith(`${family}-`))
    .sort((a, b) => b.length - a.length)[0];
}

/**
 * Deepgram embeds voice and language in the model ID
 * (`<family>-<voice>-<language>`, e.g. `aura-2-thalia-en`). Bare family IDs
 * compose the upstream model ID from the voice and language call options;
 * full voice IDs pass through.
 *
 * The voice can be a bare name (`thalia`) or Deepgram's full name for a voice
 * of the same family (`aura-2-thalia-en`), which is used as is.
 */
export function composeDeepgramSpeechModelId({
  modelId,
  voice,
  language,
  warnings,
}: {
  modelId: string;
  voice: string | undefined;
  language: string | undefined;
  warnings: SharedV4Warning[];
}): string {
  const family = deepgramSpeechModelIds.find(id => id === modelId);
  if (family == null) {
    return modelId;
  }

  const requestedLanguage = language === 'auto' ? undefined : language;
  let voiceName = voice?.trim();
  if (!voiceName) {
    voiceName = defaultVoices[family];
    if (requestedLanguage && requestedLanguage !== 'en') {
      throw new Error(
        `Deepgram speech model "${modelId}" requires a \`voice\` to be set for language "${sanitizeWarningText(requestedLanguage)}": the default voice "${voiceName}" is English. Set \`voice\` to a voice that speaks this language.`,
      );
    }
  }

  // Voice names have no hyphens, so what follows the name is its language.
  const [name, ...languageParts] = voiceName.startsWith(`${family}-`)
    ? voiceName.slice(family.length + 1).split('-')
    : [voiceName];
  const voiceLanguage = languageParts.join('-');
  const upstreamLanguage = voiceLanguage || requestedLanguage || 'en';
  const upstreamModelId = `${family}-${name}-${upstreamLanguage}`;

  // A voice must not change the model: `aura` with `aura-2-thalia-en`, or with
  // `2-thalia`, which composes to an Aura-2 ID.
  const voiceFamily = getVoiceFamily(voiceName) ?? family;
  const otherFamily = [voiceFamily, getVoiceFamily(upstreamModelId)].find(
    candidate => candidate !== family,
  );
  if (otherFamily != null) {
    throw new InvalidArgumentError({
      argument: 'voice',
      message: `Deepgram voice "${sanitizeWarningText(voiceName)}" belongs to "${otherFamily}" and cannot be used with speech model "${modelId}". Use a "${modelId}" voice, or the speech model "${otherFamily}".`,
    });
  }

  if (language === 'auto') {
    warnings.push({
      type: 'compatibility',
      feature: 'language',
      details: `Deepgram TTS models do not support automatic language detection. Language "${sanitizeWarningText(upstreamLanguage)}" was used instead.`,
    });
  } else if (requestedLanguage && requestedLanguage !== upstreamLanguage) {
    warnings.push({
      type: 'unsupported',
      feature: 'language',
      details: `Deepgram voice "${sanitizeWarningText(voiceName)}" includes its language. Language parameter "${sanitizeWarningText(requestedLanguage)}" was ignored.`,
    });
  }
  return upstreamModelId;
}

/**
 * Full voice model IDs embed the voice in the model ID, so a voice call
 * option cannot compose.
 */
export function getIgnoredVoiceWarning({
  modelId,
  upstreamModelId,
  voice,
}: {
  modelId: string;
  upstreamModelId: string;
  voice: string | undefined;
}): SharedV4Warning | undefined {
  return upstreamModelId === modelId && voice && voice !== modelId
    ? {
        type: 'unsupported',
        feature: 'voice',
        details: `Deepgram TTS models embed the voice in the model ID. The voice parameter "${sanitizeWarningText(voice)}" was ignored. Use the model ID to select a voice (e.g., "aura-2-helena-en").`,
      }
    : undefined;
}

/**
 * Full voice model IDs are already language-specific; the language was
 * consumed when composing from a voice family ID.
 */
export function getIgnoredLanguageWarning({
  modelId,
  upstreamModelId,
  language,
}: {
  modelId: string;
  upstreamModelId: string;
  language: string | undefined;
}): SharedV4Warning | undefined {
  return upstreamModelId === modelId && language
    ? {
        type: 'unsupported',
        feature: 'language',
        details: `Deepgram TTS models are language-specific via the model ID. Language parameter "${sanitizeWarningText(language)}" was ignored. Select a model with the appropriate language suffix (e.g., "-en" for English).`,
      }
    : undefined;
}
