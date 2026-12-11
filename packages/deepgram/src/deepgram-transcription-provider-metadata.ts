import {
  lazySchema,
  safeValidateTypes,
  zodSchema,
  type FlexibleSchema,
} from '@ai-sdk/provider-utils';
import { z } from 'zod/v4';
import { sanitizeWarningText } from './deepgram-warning-text';

/**
 * Usage that Deepgram reports for one audio intelligence feature
 * (`metadata.summary_info`, `topics_info`, `intents_info`, `sentiment_info`).
 * Counts are copied as Deepgram reports them; a count Deepgram does not report
 * as a non-negative integer is left out.
 */
export type DeepgramFeatureUsage = {
  modelUuid?: string;
  inputTokens?: number;
  outputTokens?: number;
};

/**
 * One word with the speaker Deepgram assigned to it (`diarize`).
 */
export type DeepgramSpeakerLabel = {
  channelIndex: number;
  text: string;
  startSecond: number;
  endSecond: number;
  speaker: number;
  speakerConfidence?: number;
};

/**
 * One entity Deepgram detected (`detect_entities`). `startWord` and `endWord`
 * index the channel's words. `rawValue` is the entity as spoken, before
 * formatting, when Deepgram returns it.
 */
export type DeepgramEntity = {
  channelIndex: number;
  label: string;
  value: string;
  rawValue?: string;
  confidence?: number;
  startWord: number;
  endWord: number;
};

/**
 * The `providerMetadata.deepgram` of a transcription result. Each key is
 * present only when Deepgram returned the matching feature.
 */
export type DeepgramTranscriptionProviderMetadata = {
  deepgram: {
    /**
     * `summarize: 'v2'`. `result` is Deepgram's status (`success` or
     * `failure`); either field may be missing.
     */
    summary?: { short?: string; result?: string };
    /** `topics: true`. */
    topics?: {
      segments: Array<{
        text: string;
        startWord: number;
        endWord: number;
        topics: Array<{ topic: string; confidenceScore: number }>;
      }>;
    };
    /** `intents: true`. */
    intents?: {
      segments: Array<{
        text: string;
        startWord: number;
        endWord: number;
        intents: Array<{ intent: string; confidenceScore: number }>;
      }>;
    };
    /**
     * `sentiment: true`. `segments` is empty both when Deepgram returned none
     * and when none was readable but the average was.
     */
    sentiments?: {
      segments: Array<{
        text: string;
        startWord: number;
        endWord: number;
        sentiment: string;
        sentimentScore: number;
      }>;
      average?: { sentiment: string; sentimentScore: number };
    };
    /**
     * `detectEntities: true`, for every channel. Empty when a channel returned
     * an empty list and no channel returned a readable entity, so a channel
     * whose entities were all unreadable is not told apart from one with none.
     */
    entities?: DeepgramEntity[];
    /**
     * `diarize: true`: every word that carries a speaker, for every channel.
     * Never empty: absent both when no word carries a speaker and when no such
     * word is readable.
     */
    speakerLabels?: DeepgramSpeakerLabel[];
    /** `utterances: true`. */
    utterances?: Array<{
      channelIndex: number;
      text: string;
      startSecond: number;
      endSecond: number;
      speaker?: number;
      confidence?: number;
    }>;
    /** Per-feature usage of the audio intelligence features. */
    usage?: {
      summary?: DeepgramFeatureUsage;
      topics?: DeepgramFeatureUsage;
      intents?: DeepgramFeatureUsage;
      sentiment?: DeepgramFeatureUsage;
    };
  };
};

type DeepgramMetadataContent =
  DeepgramTranscriptionProviderMetadata['deepgram'];

/**
 * The `providerMetadata.deepgram` of a live Nova `transcript-partial` or
 * `transcript-final` part. `speechFinal` is Deepgram's `speech_final` flag (an
 * utterance boundary). Final parts also carry the `speakerLabels` and
 * `entities` of their `Results` message, when Deepgram returned them.
 */
export type DeepgramStreamingTranscriptionProviderMetadata = {
  deepgram: Pick<DeepgramMetadataContent, 'entities' | 'speakerLabels'> & {
    speechFinal: boolean;
  };
};

// Built inside each `lazySchema`, like every other schema in this file.
const segmentFields = () => ({
  text: z.string(),
  start_word: z.number(),
  end_word: z.number(),
});

const summarySchema = lazySchema(() =>
  zodSchema(
    z.object({ short: z.string().nullish(), result: z.string().nullish() }),
  ),
);

// Each list item below is validated on its own (`parseItems`); a segment's
// inner list is checked item by item when the segment is read.
const topicSegmentSchema = lazySchema(() =>
  zodSchema(z.object({ ...segmentFields(), topics: z.array(z.unknown()) })),
);

const topicSchema = lazySchema(() =>
  zodSchema(z.object({ topic: z.string(), confidence_score: z.number() })),
);

const intentSegmentSchema = lazySchema(() =>
  zodSchema(z.object({ ...segmentFields(), intents: z.array(z.unknown()) })),
);

const intentSchema = lazySchema(() =>
  zodSchema(z.object({ intent: z.string(), confidence_score: z.number() })),
);

const sentimentSegmentSchema = lazySchema(() =>
  zodSchema(
    z.object({
      ...segmentFields(),
      sentiment: z.string(),
      sentiment_score: z.number(),
    }),
  ),
);

const sentimentAverageSchema = lazySchema(() =>
  zodSchema(z.object({ sentiment: z.string(), sentiment_score: z.number() })),
);

// `raw_value` is read apart from the schema, so a malformed one never drops
// the entity.
const entitySchema = lazySchema(() =>
  zodSchema(
    z.object({
      label: z.string(),
      value: z.string(),
      raw_value: z.unknown().optional(),
      confidence: z.number().nullish(),
      start_word: z.number(),
      end_word: z.number(),
    }),
  ),
);

const wordSchema = lazySchema(() =>
  zodSchema(
    z.object({
      word: z.string(),
      punctuated_word: z.string().nullish(),
      start: z.number(),
      end: z.number(),
      speaker: z.number().nullish(),
      speaker_confidence: z.number().nullish(),
    }),
  ),
);

const utteranceSchema = lazySchema(() =>
  zodSchema(
    z.object({
      transcript: z.string(),
      start: z.number(),
      end: z.number(),
      channel: z.number().nullish(),
      speaker: z.number().nullish(),
      confidence: z.number().nullish(),
    }),
  ),
);

async function parseBlock<T>(
  value: unknown,
  schema: FlexibleSchema<T>,
): Promise<T | undefined> {
  if (value == null) return undefined;
  const result = await safeValidateTypes({ value, schema });
  return result.success ? result.value : undefined;
}

/**
 * The well-formed items of a list, each validated on its own so that one
 * malformed item never drops the others. `undefined` when the value is not a
 * list, or when it has items and none is well formed; an empty list stays empty.
 */
async function parseItems<T>(
  value: unknown,
  schema: FlexibleSchema<T>,
): Promise<T[] | undefined> {
  if (!Array.isArray(value)) return undefined;
  const items: T[] = [];
  for (const item of value) {
    const result = await safeValidateTypes({ value: item, schema });
    if (result.success) items.push(result.value);
  }
  return value.length > 0 && items.length === 0 ? undefined : items;
}

/**
 * The segments of a topics, intents or sentiment block. A segment whose inner
 * list (`read` returns `undefined`) has no well-formed item is dropped with it.
 */
async function parseSegments<T, R>(
  block: unknown,
  schema: FlexibleSchema<T>,
  read: (segment: T) => Promise<R | undefined>,
): Promise<R[] | undefined> {
  if (!isRecord(block)) return undefined;
  const segments = await parseItems(block.segments, schema);
  if (segments == null) return undefined;
  const kept: R[] = [];
  for (const segment of segments) {
    const value = await read(segment);
    if (value != null) kept.push(value);
  }
  return segments.length > 0 && kept.length === 0 ? undefined : kept;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isTokenCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function parseFeatureUsage(value: unknown): DeepgramFeatureUsage | undefined {
  if (!isRecord(value)) return undefined;
  const usage: DeepgramFeatureUsage = {};
  if (typeof value.model_uuid === 'string') usage.modelUuid = value.model_uuid;
  if (isTokenCount(value.input_tokens)) usage.inputTokens = value.input_tokens;
  if (isTokenCount(value.output_tokens)) {
    usage.outputTokens = value.output_tokens;
  }
  return Object.keys(usage).length > 0 ? usage : undefined;
}

async function parseSpeakerLabels(
  words: unknown,
  channelIndex: number,
  text: (word: { word: string; punctuated_word?: string | null }) => string,
): Promise<DeepgramSpeakerLabel[] | undefined> {
  if (!Array.isArray(words)) return undefined;
  // Only a word with a speaker becomes a label, so the others (every word of
  // a response without diarization) are not validated.
  const parsed = await parseItems(
    words.filter(word => isRecord(word) && word.speaker != null),
    wordSchema,
  );
  if (parsed == null) return undefined;
  const labels = parsed.flatMap(word =>
    word.speaker == null
      ? []
      : [
          {
            channelIndex,
            text: text(word),
            startSecond: word.start,
            endSecond: word.end,
            speaker: word.speaker,
            ...(word.speaker_confidence != null && {
              speakerConfidence: word.speaker_confidence,
            }),
          },
        ],
  );
  return labels.length > 0 ? labels : undefined;
}

async function parseEntities(
  entities: unknown,
  channelIndex: number,
): Promise<DeepgramEntity[] | undefined> {
  const parsed = await parseItems(entities, entitySchema);
  return parsed?.map(entity => ({
    channelIndex,
    label: entity.label,
    value: entity.value,
    ...(typeof entity.raw_value === 'string' && { rawValue: entity.raw_value }),
    ...(entity.confidence != null && { confidence: entity.confidence }),
    startWord: entity.start_word,
    endWord: entity.end_word,
  }));
}

/**
 * A warning Deepgram reported in `metadata.warnings`, in the shape of the AI
 * SDK's `unsupported` and `other` warnings.
 */
export type DeepgramResponseWarning =
  | { type: 'unsupported'; feature: string; details?: string }
  | { type: 'other'; message: string };

function toOptionName(parameter: string): string {
  return parameter.replace(/_([a-z])/g, (_, letter: string) =>
    letter.toUpperCase(),
  );
}

/**
 * Deepgram reports features it accepted but did not run (for example an
 * unsupported language) in `metadata.warnings`. An `unsupported_*` entry that
 * names a parameter is kept even without a message, so a consumer learns the
 * feature did not run. Other entries without a string `message` are skipped.
 */
export function extractDeepgramResponseWarnings(
  rawResponse: unknown,
): DeepgramResponseWarning[] {
  if (!isRecord(rawResponse) || !isRecord(rawResponse.metadata)) return [];
  const warnings = rawResponse.metadata.warnings;
  if (!Array.isArray(warnings)) return [];
  return warnings.flatMap<DeepgramResponseWarning>(warning => {
    if (!isRecord(warning)) return [];
    const message =
      typeof warning.message === 'string'
        ? sanitizeWarningText(warning.message)
        : undefined;
    const parameter =
      typeof warning.parameter === 'string' && warning.parameter.trim() !== ''
        ? warning.parameter.trim()
        : undefined;
    if (
      parameter != null &&
      typeof warning.type === 'string' &&
      warning.type.startsWith('unsupported')
    ) {
      return [
        {
          type: 'unsupported',
          feature: `providerOptions.deepgram.${sanitizeWarningText(toOptionName(parameter))}`,
          ...(message != null && { details: message }),
        },
      ];
    }
    if (message == null) return [];
    return [
      {
        type: 'other',
        message:
          parameter != null
            ? `Deepgram ${sanitizeWarningText(parameter)}: ${message}`
            : `Deepgram: ${message}`,
      },
    ];
  });
}

/**
 * Builds `providerMetadata.deepgram` from a pre-recorded `/v1/listen`
 * response. Each feature block, and each item of a list, is validated on its
 * own: a missing, null or differently shaped one is left out and never fails
 * the transcription.
 * Returns `undefined` when Deepgram returned none of the features.
 */
export async function extractDeepgramTranscriptionProviderMetadata(
  rawResponse: unknown,
): Promise<DeepgramMetadataContent | undefined> {
  if (!isRecord(rawResponse)) return undefined;
  const results = isRecord(rawResponse.results) ? rawResponse.results : {};
  const metadata = isRecord(rawResponse.metadata) ? rawResponse.metadata : {};
  const content: DeepgramMetadataContent = {};

  // A failed summary can come back with only `result` (or with an explanation
  // in `short`); keep whatever is there.
  const summary = await parseBlock(results.summary, summarySchema);
  if (summary != null && (summary.short != null || summary.result != null)) {
    content.summary = {
      ...(summary.short != null && { short: summary.short }),
      ...(summary.result != null && { result: summary.result }),
    };
  }

  const topicSegments = await parseSegments(
    results.topics,
    topicSegmentSchema,
    async segment => {
      const topics = await parseItems(segment.topics, topicSchema);
      return topics == null
        ? undefined
        : {
            text: segment.text,
            startWord: segment.start_word,
            endWord: segment.end_word,
            topics: topics.map(topic => ({
              topic: topic.topic,
              confidenceScore: topic.confidence_score,
            })),
          };
    },
  );
  if (topicSegments != null) content.topics = { segments: topicSegments };

  const intentSegments = await parseSegments(
    results.intents,
    intentSegmentSchema,
    async segment => {
      const intents = await parseItems(segment.intents, intentSchema);
      return intents == null
        ? undefined
        : {
            text: segment.text,
            startWord: segment.start_word,
            endWord: segment.end_word,
            intents: intents.map(intent => ({
              intent: intent.intent,
              confidenceScore: intent.confidence_score,
            })),
          };
    },
  );
  if (intentSegments != null) content.intents = { segments: intentSegments };

  // A malformed average is left out on its own, and so are malformed segments.
  // A readable average is kept when no segment is, with an empty segment list.
  const sentimentSegments = await parseSegments(
    results.sentiments,
    sentimentSegmentSchema,
    async segment => ({
      text: segment.text,
      startWord: segment.start_word,
      endWord: segment.end_word,
      sentiment: segment.sentiment,
      sentimentScore: segment.sentiment_score,
    }),
  );
  const sentimentAverage = isRecord(results.sentiments)
    ? await parseBlock(results.sentiments.average, sentimentAverageSchema)
    : undefined;
  if (sentimentSegments != null || sentimentAverage != null) {
    content.sentiments = {
      segments: sentimentSegments ?? [],
      ...(sentimentAverage != null && {
        average: {
          sentiment: sentimentAverage.sentiment,
          sentimentScore: sentimentAverage.sentiment_score,
        },
      }),
    };
  }

  // Entities and speakers are per channel; the channel is kept on each entry.
  const channels = Array.isArray(results.channels) ? results.channels : [];
  const entities: DeepgramEntity[] = [];
  let entitiesReturned = false;
  const speakerLabels: DeepgramSpeakerLabel[] = [];
  for (const [channelIndex, channel] of channels.entries()) {
    const alternative =
      isRecord(channel) && Array.isArray(channel.alternatives)
        ? channel.alternatives[0]
        : undefined;
    if (!isRecord(alternative)) continue;
    const channelEntities = await parseEntities(
      alternative.entities,
      channelIndex,
    );
    if (channelEntities != null) {
      entitiesReturned = true;
      // One push per item: spreading a very long list overflows the call stack.
      for (const entity of channelEntities) entities.push(entity);
    }
    const labels = await parseSpeakerLabels(
      alternative.words,
      channelIndex,
      word => word.word,
    );
    for (const label of labels ?? []) speakerLabels.push(label);
  }
  if (entitiesReturned) content.entities = entities;
  if (speakerLabels.length > 0) content.speakerLabels = speakerLabels;

  const utterances = await parseItems(results.utterances, utteranceSchema);
  if (utterances != null) {
    content.utterances = utterances.map(utterance => ({
      channelIndex: utterance.channel ?? 0,
      text: utterance.transcript,
      startSecond: utterance.start,
      endSecond: utterance.end,
      ...(utterance.speaker != null && { speaker: utterance.speaker }),
      ...(utterance.confidence != null && {
        confidence: utterance.confidence,
      }),
    }));
  }

  const usage: NonNullable<DeepgramMetadataContent['usage']> = {};
  const summaryUsage = parseFeatureUsage(metadata.summary_info);
  if (summaryUsage != null) usage.summary = summaryUsage;
  const topicsUsage = parseFeatureUsage(metadata.topics_info);
  if (topicsUsage != null) usage.topics = topicsUsage;
  const intentsUsage = parseFeatureUsage(metadata.intents_info);
  if (intentsUsage != null) usage.intents = intentsUsage;
  const sentimentUsage = parseFeatureUsage(metadata.sentiment_info);
  if (sentimentUsage != null) usage.sentiment = sentimentUsage;
  if (Object.keys(usage).length > 0) content.usage = usage;

  return Object.keys(content).length > 0 ? content : undefined;
}

/**
 * The speaker labels and entities of one live `Results` message, for the
 * `providerMetadata.deepgram` of its transcript part. Fails open like the
 * pre-recorded parser.
 */
export async function extractDeepgramStreamingResultMetadata(
  rawResult: unknown,
  channelIndex: number,
): Promise<Pick<DeepgramMetadataContent, 'entities' | 'speakerLabels'>> {
  if (!isRecord(rawResult)) return {};
  const alternative =
    isRecord(rawResult.channel) && Array.isArray(rawResult.channel.alternatives)
      ? rawResult.channel.alternatives[0]
      : undefined;
  const words = isRecord(alternative) ? alternative.words : undefined;
  // Live results list entities on the message; accept the alternative too.
  const rawEntities =
    rawResult.entities ??
    (isRecord(alternative) ? alternative.entities : undefined);
  const speakerLabels = await parseSpeakerLabels(
    words,
    channelIndex,
    word => word.punctuated_word ?? word.word,
  );
  const entities = await parseEntities(rawEntities, channelIndex);
  return {
    ...(entities != null && { entities }),
    ...(speakerLabels != null && { speakerLabels }),
  };
}
