import type {
  ModelEntry,
  ProviderOptionDefinition,
  ProviderOptionDefinitions,
} from '@ai-sdk/provider';
import type { DeepgramSpeechModelOptions } from './deepgram-speech-model-options';
import type { DeepgramTranscriptionModelOptions } from './deepgram-transcription-model-options';

export const deepgramProviderOptions = {
  speech: {
    bitRate: {
      description:
        'Bitrate of the audio in bits per second. Can be a number or predefined enum value.',
    },
    container: {
      description: 'Container format for the output audio (mp3, wav, etc.).',
    },
    encoding: {
      description:
        'Encoding type for the audio output (linear16, mulaw, alaw, etc.).',
    },
    sampleRate: {
      description:
        'Sample rate for the output audio in Hz (8000, 16000, 24000, 44100, 48000).',
    },
    callback: {
      description:
        'URL to which Deepgram would deliver the audio asynchronously. Deepgram answers callback requests with a JSON acknowledgement instead of audio, so `generateSpeech` rejects this option.',
    },
    callbackMethod: {
      description:
        'HTTP method by which the callback request will be made (POST or PUT).',
    },
    expressivity: {
      description:
        'Flux TTS only (beta): delivery register from -2 (calm) to 2 (animated).',
    },
    mipOptOut: {
      description:
        'Opts out requests from the Deepgram Model Improvement Program.',
    },
    tag: {
      description:
        'Label your requests for the purpose of identification during usage reporting.',
    },
  } satisfies Record<
    keyof DeepgramSpeechModelOptions,
    ProviderOptionDefinition
  >,
  transcription: {
    language: {
      description:
        'Language to use for transcription. If not specified, Deepgram defaults to English. Use `detectLanguage: true` to enable automatic language detection.',
    },
    detectLanguage: {
      description:
        'Whether to enable automatic language detection. When true, Deepgram will detect the language of the audio.',
    },
    smartFormat: {
      description:
        'Whether to use smart formatting, which formats written-out numbers, dates, times, etc.',
    },
    punctuate: { description: 'Whether to add punctuation to the transcript.' },
    paragraphs: {
      description: 'Whether to format the transcript into paragraphs.',
    },
    summarize: {
      description:
        "Whether to generate a summary of the transcript. Use 'v2' for the latest version or false to disable.",
    },
    topics: { description: 'Whether to identify topics in the transcript.' },
    intents: { description: 'Whether to identify intents in the transcript.' },
    sentiment: {
      description: 'Whether to analyze sentiment in the transcript.',
    },
    detectEntities: {
      description:
        'Whether to detect and tag named entities in the transcript.',
    },
    redact: {
      description:
        'Specify terms or patterns to redact from the transcript. Can be a string or array of strings.',
    },
    replace: {
      description:
        'Find and replace terms in the transcript, as `find:replacement`.',
    },
    search: { description: 'Term or phrase to search for in the transcript.' },
    keyterm: {
      description:
        'Key terms to boost recognition of. Each list entry is sent as a separate `keyterm` parameter; a single string is one term.',
    },
    diarize: {
      description: 'Whether to identify different speakers in the audio.',
    },
    utterances: {
      description: 'Whether to segment the transcript into utterances.',
    },
    uttSplit: {
      description:
        'Minimum duration of silence (in seconds) to trigger a new utterance.',
    },
    fillerWords: {
      description:
        'Whether to include filler words (um, uh, etc.) in the transcript.',
    },
    mipOptOut: {
      description:
        'Opts out requests from the Deepgram Model Improvement Program.',
    },
    redactUsage: {
      description:
        "Store `[REDACTED]` in Deepgram's usage records in place of the user-supplied text parameters (such as `keyterm`, `replace` and `search`). Does not change the transcription or the response.",
    },
    streaming: {
      description:
        'Options for live transcription over the /v1/listen (Nova) and /v2/listen (Flux) WebSockets.',
    },
  } satisfies Record<
    keyof DeepgramTranscriptionModelOptions,
    ProviderOptionDefinition
  >,
} as const satisfies ProviderOptionDefinitions;

export const deepgramSpeechModelIds = ['aura', 'aura-2', 'flux'] as const;
export const deepgramTranscriptionModelIds = [
  'base',
  'base-general',
  'base-meeting',
  'base-phonecall',
  'base-finance',
  'base-conversationalai',
  'base-voicemail',
  'base-video',
  'enhanced',
  'enhanced-general',
  'enhanced-meeting',
  'enhanced-phonecall',
  'enhanced-finance',
  'flux-general-en',
  'flux-general-multi',
  'nova',
  'nova-general',
  'nova-phonecall',
  'nova-medical',
  'nova-2',
  'nova-2-general',
  'nova-2-meeting',
  'nova-2-phonecall',
  'nova-2-finance',
  'nova-2-conversationalai',
  'nova-2-voicemail',
  'nova-2-video',
  'nova-2-medical',
  'nova-2-drivethru',
  'nova-2-automotive',
  'nova-2-atc',
  'nova-3',
  'nova-3-general',
  'nova-3-medical',
] as const;

type DeepgramSpeechVoiceFamilyName = (typeof deepgramSpeechModelIds)[number];

/** English voices used when no voice is set, by voice family. */
const deepgramSpeechDefaultVoices: Record<
  DeepgramSpeechVoiceFamilyName,
  string
> = {
  // The default of Deepgram's API.
  aura: 'asteria',
  // The first featured voice, https://developers.deepgram.com/docs/tts-models.
  'aura-2': 'thalia',
  // The default of Deepgram's CLI.
  flux: 'alexis',
};

export function getDeepgramSpeechModelEntry(modelId: string) {
  // The listed IDs are voice families: the voice and language call options
  // select the upstream model.
  const name = deepgramSpeechModelIds.find(id => id === modelId);
  const voiceFamily =
    name == null
      ? undefined
      : { name, defaultVoice: deepgramSpeechDefaultVoices[name] };
  // Flux TTS voices (`flux-<voice>-<language>`) are served only by /v2/speak;
  // Aura voices only by /v1/speak.
  const flux = modelId === 'flux' || modelId.startsWith('flux-');
  return {
    capabilities: { speech: { instructions: false } },
    providerOptions: {
      speech: {
        ...Object.fromEntries(
          Object.keys(deepgramProviderOptions.speech).map(
            key => [key, voiceFamily ? true : 'unknown'] as const,
          ),
        ),
        callback: false,
        callbackMethod: false,
        expressivity: flux ? true : voiceFamily ? false : 'unknown',
      },
    },
    requestConfig: { speech: { voiceFamily, flux } },
  } as const satisfies ModelEntry<{
    speech: {
      voiceFamily:
        | { name: DeepgramSpeechVoiceFamilyName; defaultVoice: string }
        | undefined;
      flux: boolean;
    };
  }>;
}
export function getDeepgramTranscriptionModelEntry(modelId: string) {
  // Flux models are served only by the turn-based /v2/listen WebSocket; the
  // /v1/listen batch and live endpoints reject them.
  if (modelId.startsWith('flux')) {
    const multilingual = modelId.startsWith('flux-general-multi');
    return {
      capabilities: {
        transcription: {
          transcription: false,
          streaming: true,
          duration: {
            condition:
              'Computed from the audio that was sent; Flux reports no duration.',
          },
          segments: true,
          language: multilingual
            ? { condition: 'Returned when a language is detected.' }
            : true,
        },
      },
      providerOptions: {
        transcription: {
          ...Object.fromEntries(
            Object.keys(deepgramProviderOptions.transcription).map(
              key => [key, false] as const,
            ),
          ),
          language: multilingual
            ? { condition: 'Used as a single language hint.' }
            : false,
          redact: {
            condition: 'Number redaction only (numbers, aggressive_numbers).',
          },
          keyterm: true,
          mipOptOut: true,
          redactUsage: true,
          streaming: {
            condition:
              'Flux turn options only (eotThreshold, eagerEotThreshold, eotTimeoutMs, languageHints).',
          },
        },
      },
      requestConfig: { transcription: { flux: true } },
    } as const satisfies ModelEntry<{ transcription: { flux: boolean } }>;
  }

  const known = deepgramTranscriptionModelIds.some(id => id === modelId);
  return {
    capabilities: {
      transcription: {
        transcription: true,
        streaming: true,
        duration: true,
        segments: true,
        language: {
          condition:
            'Returned when automatic language detection is enabled and the API supplies detected_language.',
        },
      },
    },
    providerOptions: {
      transcription: {
        ...Object.fromEntries(
          Object.keys(deepgramProviderOptions.transcription).map(
            key => [key, known ? true : 'unknown'] as const,
          ),
        ),
        streaming: {
          condition:
            'Streaming transcription only; the Flux turn options are ignored.',
        },
        detectLanguage: { condition: 'Batch transcription only.' },
        paragraphs: { condition: 'Batch transcription only.' },
        summarize: { condition: 'Batch transcription only.' },
        topics: { condition: 'Batch transcription only.' },
        intents: { condition: 'Batch transcription only.' },
        sentiment: { condition: 'Batch transcription only.' },
        utterances: { condition: 'Batch transcription only.' },
        uttSplit: { condition: 'Batch transcription only.' },
        // Deepgram supports entity detection on streaming for Nova, Nova-2,
        // Nova-3 and Enhanced, not for Base models.
        ...(modelId.startsWith('base') && {
          detectEntities: { condition: 'Batch transcription only.' },
        }),
        // Deepgram offers keyterm prompting on Nova-3 models and Flux only.
        ...(known &&
          !modelId.startsWith('nova-3') && {
            keyterm: false,
          }),
      },
    },
    requestConfig: { transcription: { flux: false } },
  } as const satisfies ModelEntry<{ transcription: { flux: boolean } }>;
}

export const deepgramModelCatalog: Record<
  string,
  ModelEntry<Record<string, unknown>>
> = {};
for (const id of deepgramSpeechModelIds) {
  const entry: ModelEntry<Record<string, unknown>> =
    getDeepgramSpeechModelEntry(id);
  const previous = deepgramModelCatalog[id];
  deepgramModelCatalog[id] = {
    capabilities: { ...previous?.capabilities, ...entry.capabilities },
    providerOptions: { ...previous?.providerOptions, ...entry.providerOptions },
    requestConfig: { ...previous?.requestConfig, ...entry.requestConfig },
  };
}
for (const id of deepgramTranscriptionModelIds) {
  const entry: ModelEntry<Record<string, unknown>> =
    getDeepgramTranscriptionModelEntry(id);
  const previous = deepgramModelCatalog[id];
  deepgramModelCatalog[id] = {
    capabilities: { ...previous?.capabilities, ...entry.capabilities },
    providerOptions: { ...previous?.providerOptions, ...entry.providerOptions },
    requestConfig: { ...previous?.requestConfig, ...entry.requestConfig },
  };
}

/** Known model IDs, derived from the declarations used to build the catalog. */
export type DeepgramModelIds = {
  speech: (typeof deepgramSpeechModelIds)[number];
  transcription: (typeof deepgramTranscriptionModelIds)[number];
};
