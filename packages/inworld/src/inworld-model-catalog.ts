import type {
  ModelEntry,
  ProviderOptionDefinition,
  ProviderOptionDefinitions,
} from '@ai-sdk/provider';
import type { InworldSpeechModelOptions } from './inworld-speech-model-options';
import type { InworldTranscriptionModelOptions } from './inworld-transcription-model-options';

export const inworldProviderOptions = {
  speech: {
    sampleRate: {
      description:
        'Synthesis sample rate in Hz (8000 to 48000). Mapped to `audioConfig.sampleRateHertz`.',
    },
    bitRate: {
      description:
        'Bitrate in bits per second for compressed audio formats (`MP3`, `OGG_OPUS`). Defaults to 128000 on the API. Mapped to `audioConfig.bitRate`.',
    },
    deliveryMode: {
      description:
        'Controls how varied the output is (`STABLE`, `BALANCED`, or `CREATIVE`). Only supported by `inworld-tts-2`; ignored on other models.',
    },
    temperature: {
      description:
        'Sampling temperature between 0 and 2 (default 1.0). Ignored on `inworld-tts-2` (use `deliveryMode` instead).',
    },
    timestampType: {
      description:
        'Controls timestamp alignment metadata returned with the audio (`WORD` or `CHARACTER`).',
    },
    applyTextNormalization: {
      description:
        'Controls automatic text normalization for numbers, dates, times, and abbreviations (`ON` or `OFF`).',
    },
    enhanceGeneration: {
      description:
        'Applies denoising to the synthesized audio to reduce background noise and artifacts.',
    },
    synthesisContext: {
      description:
        'Context from earlier requests in the session (`previousRequests`) and optional steering reasoning (`reasoning`, `reasoningContext` on `inworld-tts-2`).',
    },
    enableCustomPronunciation: {
      description:
        'Applies workspace custom pronunciations saved in the Inworld Portal. Requires `inworld-tts-2` and a matching `language`. Do not combine with `pronunciationDictionarySettings`.',
    },
    pronunciationDictionarySettings: {
      description:
        'Selects saved pronunciation dictionaries by resource name in priority order. Requires `inworld-tts-2` and an explicit `language`. Do not combine with `enableCustomPronunciation`.',
    },
    lipsyncConfig: {
      description:
        'Requests viseme timing for lip-sync in `timestampInfo.lipsyncAlignment`. Passing an empty object enables lip-sync with the default `OPENXR` viseme set.',
    },
  } satisfies Record<keyof InworldSpeechModelOptions, ProviderOptionDefinition>,
  transcription: {
    audioEncoding: {
      description:
        'Audio encoding sent in `transcribeConfig.audioEncoding` (`AUTO_DETECT`, `LINEAR16`, `MP3`, `OGG_OPUS`, `FLAC`, `MP4`, `MXF`, or `WEBM`). Defaults to `AUTO_DETECT`. The synchronous endpoint requires a container format (WAV, MP3, OGG, FLAC, M4A, or WebM).',
    },
    language: {
      description:
        'Language hint in ISO 639-1 or BCP-47 format (e.g. `en`, `en-US`). Biases recognition and constrains the output script for supported languages.',
    },
    sampleRate: {
      description:
        'Sample rate of the audio in Hz (`sampleRateHertz`). Optional for container formats where the sample rate is read from the file header.',
    },
    numberOfChannels: {
      description:
        'Number of audio channels. Optional for container formats where the channel count is read from the file header.',
    },
    prompts: {
      description:
        'Custom vocabulary terms (names, jargon, acronyms) that softly bias recognition (up to 100 prompts per request).',
    },
    includeWordTimestamps: {
      description:
        'Whether to include per-word timing information in the response. Defaults to `true` in this provider so that `result.segments` is populated; set to `false` to disable.',
    },
    voiceProfile: {
      description:
        'Voice profile detection settings (`enableVoiceProfile`, `topN`, `allowedLabels`). Mapped to `transcribeConfig.voiceProfileConfig`.',
    },
  } satisfies Record<
    keyof InworldTranscriptionModelOptions,
    ProviderOptionDefinition
  >,
} as const satisfies ProviderOptionDefinitions;

export const inworldSpeechModelIds = [
  'inworld-tts-2',
  'inworld-tts-2-flash',
] as const;

export const inworldTranscriptionModelIds = ['inworld/inworld-stt-1'] as const;

const speechDefinitions = {
  'inworld-tts-2': {
    deliveryMode: true,
    temperature: false,
    steering: true,
    reasoning: true,
    customPronunciation: true,
  },
  'inworld-tts-2-flash': {
    deliveryMode: false,
    temperature: true,
    steering: false,
    reasoning: false,
    customPronunciation: false,
  },
} as const;

export function getInworldSpeechModelEntry(modelId: string) {
  const definition =
    speechDefinitions[modelId as keyof typeof speechDefinitions];
  const speech = {
    instructions: false,
    deliveryMode: definition?.deliveryMode ?? 'unknown',
    temperature: definition?.temperature ?? 'unknown',
    steering: definition?.steering ?? 'unknown',
    reasoning: definition?.reasoning ?? 'unknown',
    customPronunciation: definition?.customPronunciation ?? 'unknown',
  } as const;
  return {
    capabilities: { speech },
    providerOptions: {
      speech: {
        ...Object.fromEntries(
          Object.keys(inworldProviderOptions.speech).map(
            key => [key, definition != null ? true : 'unknown'] as const,
          ),
        ),
        bitRate: {
          condition: 'Applies to compressed formats (MP3 and OGG_OPUS) only.',
        },
        deliveryMode: speech.deliveryMode,
        temperature: speech.temperature,
        synthesisContext:
          definition == null
            ? 'unknown'
            : speech.reasoning
              ? true
              : {
                  condition:
                    'previousRequests is supported; reasoning and reasoningContext require inworld-tts-2.',
                },
        enableCustomPronunciation: speech.customPronunciation,
        pronunciationDictionarySettings: speech.customPronunciation,
      },
    },
  } as const satisfies ModelEntry;
}

export function getInworldTranscriptionModelEntry(modelId: string) {
  const known = inworldTranscriptionModelIds.some(id => id === modelId);
  return {
    capabilities: {
      transcription: {
        transcription: true,
        streaming: false,
        duration: true,
        segments: {
          condition:
            'Returned when includeWordTimestamps is true (the default).',
        },
        language: false,
      },
    },
    providerOptions: {
      transcription: {
        ...Object.fromEntries(
          Object.keys(inworldProviderOptions.transcription).map(
            key => [key, known ? true : 'unknown'] as const,
          ),
        ),
        language: {
          condition:
            'A hint only; the model detects the spoken language and does not return a detected language code.',
        },
      },
    },
    requestConfig: { transcription: { includeWordTimestamps: true } },
  } as const satisfies ModelEntry<{
    transcription: { includeWordTimestamps: boolean };
  }>;
}

export const inworldModelCatalog: Record<
  string,
  ModelEntry<Record<string, unknown>>
> = {};
for (const id of inworldSpeechModelIds) {
  const entry: ModelEntry<Record<string, unknown>> =
    getInworldSpeechModelEntry(id);
  const previous = inworldModelCatalog[id];
  inworldModelCatalog[id] = {
    capabilities: { ...previous?.capabilities, ...entry.capabilities },
    providerOptions: { ...previous?.providerOptions, ...entry.providerOptions },
    requestConfig: { ...previous?.requestConfig, ...entry.requestConfig },
  };
}
for (const id of inworldTranscriptionModelIds) {
  const entry: ModelEntry<Record<string, unknown>> =
    getInworldTranscriptionModelEntry(id);
  const previous = inworldModelCatalog[id];
  inworldModelCatalog[id] = {
    capabilities: { ...previous?.capabilities, ...entry.capabilities },
    providerOptions: { ...previous?.providerOptions, ...entry.providerOptions },
    requestConfig: { ...previous?.requestConfig, ...entry.requestConfig },
  };
}

/** Known model IDs, derived from the declarations used to build the catalog. */
export type InworldModelIds = {
  speech: (typeof inworldSpeechModelIds)[number];
  transcription: (typeof inworldTranscriptionModelIds)[number];
};
