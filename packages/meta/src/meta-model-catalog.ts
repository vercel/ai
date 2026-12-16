import type {
  ModelEntry,
  ProviderOptionDefinition,
  ProviderOptionDefinitions,
} from '@ai-sdk/provider';
import type { MetaImageModelOptions } from './meta-image-model-options';
import type { MetaLanguageModelResponsesOptions } from './meta-responses-language-model-options';
import type { MetaVideoModelOptions } from './meta-video-model-options';

/** Options accepted under `providerOptions.meta`. */
export const metaProviderOptions = {
  language: {
    include: {
      description:
        'Additional output to include, such as encrypted reasoning for stored responses.',
    },
    instructions: {
      description: 'Developer-level instructions for the request.',
    },
    maxToolCalls: { description: 'Maximum number of built-in tool calls.' },
    metadata: { description: 'Metadata to store with the response.' },
    parallelToolCalls: {
      description: 'Allow multiple tool calls in a single turn.',
    },
    previousResponseId: {
      description: 'Previous response ID to continue from.',
    },
    promptCacheKey: {
      description: 'Groups similar requests to improve cache hit rates.',
    },
    promptCacheRetention: { description: 'Prompt cache retention policy.' },
    reasoningEffort: {
      description:
        'Reasoning effort. Reasoning cannot be disabled; `none` is sent as `minimal`.',
    },
    reasoningSummary: {
      description: 'Reasoning summary level. Defaults to `detailed`.',
    },
    safetyIdentifier: {
      description: 'Stable end-user identifier for abuse detection.',
    },
    store: {
      description:
        'Store the response for later retrieval. Defaults to `false`.',
    },
    strictJsonSchema: { description: 'Use strict JSON schema validation.' },
    systemMessageMode: { description: 'Role used for system messages.' },
  } satisfies Record<
    keyof MetaLanguageModelResponsesOptions,
    ProviderOptionDefinition
  >,
  image: {
    outputFormat: { description: 'File type of the generated images.' },
    reasoningStrength: {
      description: 'How much the image generator refines its output.',
    },
    moderation: { description: 'Moderation level.' },
    temperature: {
      description: 'Sampling temperature for the planning step.',
    },
    user: { description: 'End-user identifier for abuse detection.' },
    toolEnablement: {
      description: 'Tools the image generator may use before it renders.',
    },
  } satisfies Record<keyof MetaImageModelOptions, ProviderOptionDefinition>,
  video: {
    referenceImages: {
      description:
        'Up to 20 reference images (`fileId` or `imageUrl`), named `@Image1`, `@Image2`, ... in the prompt.',
    },
    referenceVideos: {
      description:
        'Up to 5 reference videos (`videoUrl`, `fileId`, or `videoId`), named `@Video1`, `@Video2`, ... in the prompt.',
    },
    referenceAudios: {
      description:
        'Up to 5 reference voice or music clips (`audioUrl` or `fileId`), named `@Audio1`, `@Audio2`, ... in the prompt.',
    },
    previousVideo: {
      description:
        'A clip to continue from its final frame (`videoUrl`, `fileId`, or `videoId`).',
    },
    ratio: {
      description:
        'Output aspect ratio (`16:9`, `9:16`, `4:3`, `3:4`, `1:1`, or `21:9`). Overrides `aspectRatio`.',
    },
    resolution: {
      description: 'Output resolution tier (`720p`). Overrides `resolution`.',
    },
    safetyIdentifier: {
      description:
        'Stable end-user identifier, up to 64 characters, for abuse detection.',
    },
    pollIntervalMs: {
      description:
        'Interval in milliseconds between job status polls in `doGenerate`. Defaults to `10000`.',
    },
    pollTimeoutMs: {
      description:
        'Maximum time in milliseconds to wait for job completion in `doGenerate`. Defaults to `600000`.',
    },
  } satisfies Record<keyof MetaVideoModelOptions, ProviderOptionDefinition>,
} as const satisfies ProviderOptionDefinitions;

// Reasoning cannot be disabled, so `none` is not an accepted effort.
const reasoningEfforts = ['minimal', 'low', 'medium', 'high', 'xhigh'] as const;
const reasoningEffortsWithMax = [...reasoningEfforts, 'max'] as const;

type MetaReasoningEfforts =
  | typeof reasoningEfforts
  | typeof reasoningEffortsWithMax;

const languageModelDefinitions = {
  'muse-wonder-1.0': { reasoningEfforts: reasoningEffortsWithMax },
  'muse-spark-1.3': { reasoningEfforts: reasoningEffortsWithMax },
  'muse-spark-1.3-contributor': { reasoningEfforts: reasoningEffortsWithMax },
  'muse-spark-1.2': { reasoningEfforts },
  'muse-spark-1.2-contributor': { reasoningEfforts },
  'muse-spark-1.1': { reasoningEfforts },
  'muse-ember-1.1': { reasoningEfforts: reasoningEffortsWithMax },
  'muse-ember-1.0': { reasoningEfforts: reasoningEffortsWithMax },
} as const satisfies Record<string, { reasoningEfforts: MetaReasoningEfforts }>;

function createLanguageModelEntry(efforts: MetaReasoningEfforts) {
  return {
    capabilities: {
      language: {
        // The API also reads audio and video, which the provider does not send.
        inputs: { image: true, audio: false },
        objectGeneration: true,
        tools: { usage: true, streaming: true },
        reasoning: { support: true, efforts },
        // Models are sent as reasoning models, which omits sampling settings.
        sampling: { temperature: false, topP: false, logprobs: false },
      },
    },
    providerOptions: {
      language: {
        instructions: true,
        maxToolCalls: true,
        metadata: true,
        parallelToolCalls: true,
        previousResponseId: true,
        promptCacheKey: true,
        promptCacheRetention: true,
        reasoningEffort: true,
        reasoningSummary: true,
        safetyIdentifier: true,
        store: true,
        strictJsonSchema: true,
        systemMessageMode: true,
      },
    },
  } as const satisfies ModelEntry;
}

const listedLanguageModelEntries = Object.fromEntries(
  Object.entries(languageModelDefinitions).map(([id, definition]) => [
    id,
    createLanguageModelEntry(definition.reasoningEfforts),
  ]),
);

// Unlisted IDs accept every effort, so new models work before they are listed.
const unlistedLanguageModelEntry = createLanguageModelEntry(
  reasoningEffortsWithMax,
);

export function getMetaLanguageModelEntry(modelId: string) {
  return Object.prototype.hasOwnProperty.call(
    listedLanguageModelEntries,
    modelId,
  )
    ? listedLanguageModelEntries[modelId]
    : unlistedLanguageModelEntry;
}

// These limits apply to custom IDs as well as catalog models.
const imageModelEntry = {
  capabilities: {
    image: {
      sizes: {
        description:
          'A `WxH` string that sets the aspect ratio. The output resolution is fixed.',
      },
      fileInput: true,
      maskInput: false,
      maxImagesPerCall: 10,
    },
  },
  providerOptions: {
    image: {
      outputFormat: true,
      reasoningStrength: true,
      moderation: { condition: 'Only on models that enable moderation.' },
      temperature: true,
      user: true,
      toolEnablement: true,
    },
  },
} as const satisfies ModelEntry;

const imageModelIds = ['muse-image-1.0'] as const;

export function getMetaImageModelEntry(_modelId: string) {
  return imageModelEntry;
}

const videoModelEntry = {
  capabilities: {
    video: {
      inputs: {
        text: true,
        image: true,
        firstFrame: true,
        lastFrame: false,
        referenceImage: true,
        referenceVideo: true,
      },
      generateAudio: false,
      aspectRatio: true,
      resolution: true,
      duration: true,
      fps: false,
      seed: false,
      maxVideosPerCall: 1,
    },
  },
  providerOptions: {
    video: {
      referenceImages: true,
      referenceVideos: true,
      referenceAudios: true,
      previousVideo: true,
      ratio: true,
      resolution: true,
      safetyIdentifier: true,
      pollIntervalMs: true,
      pollTimeoutMs: true,
    },
  },
} as const satisfies ModelEntry;

const videoModelIds = ['muse-video-2.0'] as const;

export function getMetaVideoModelEntry(_modelId: string) {
  return videoModelEntry;
}

export const metaModelCatalog: Readonly<Record<string, ModelEntry>> = {
  ...listedLanguageModelEntries,
  ...Object.fromEntries(imageModelIds.map(id => [id, imageModelEntry])),
  ...Object.fromEntries(videoModelIds.map(id => [id, videoModelEntry])),
};

/** Known model IDs, derived from the declarations used to build the catalog. */
export type MetaModelIds = {
  language: keyof typeof languageModelDefinitions;
  image: (typeof imageModelIds)[number];
  video: (typeof videoModelIds)[number];
};
