import { isJSONObject, type JSONObject } from '@ai-sdk/provider';
import {
  convertInlineFileDataToUint8Array,
  convertUint8ArrayToBase64,
  detectMediaType,
  getTopLevelMediaType,
  isFullMediaType,
  isProviderReference,
  type FilePart,
  type UserModelMessage,
} from '@ai-sdk/provider-utils';
import { HarnessCapabilityUnsupportedError } from '../../../errors/harness-capability-unsupported-error';
import type {
  HarnessV2ToolSpec,
  HarnessV2TurnSettings,
} from '../../../v2/harness-v2-turn-settings';
import type {
  HarnessV2FileData,
  HarnessV2FilePart,
  HarnessV2Options,
  HarnessV2UserContentPart,
  HarnessV2UserMessage,
} from '../../../v2/harness-v2-user-message';
import type { HarnessAgentLogEvent } from './create-log';

/**
 * TODO: Remove alongside `normalizeLegacySubmissionEvent` once pre-migration
 * durable World logs are no longer in use.
 *
 * Legacy persisted user message shape read from pre-migration World logs.
 */
type LegacyUserMessageShape = HarnessV2UserMessage & {
  /**
   * Legacy consumer message role field.
   */
  readonly role?: unknown;

  /**
   * Legacy provider-namespaced options field.
   */
  readonly providerOptions?: unknown;

  /**
   * Legacy compaction summary flag.
   */
  readonly summary?: unknown;
};

/**
 * TODO: Remove alongside `normalizeLegacySubmissionEvent` once pre-migration
 * durable World logs are no longer in use.
 *
 * Legacy persisted tool specification shape read from pre-migration World logs.
 */
type LegacyToolSpecShape = HarnessV2ToolSpec & {
  /**
   * Legacy provider-namespaced tool options field.
   */
  readonly providerOptions?: HarnessV2Options;
};

/**
 * TODO: Remove alongside `normalizeLegacySubmissionEvent` once pre-migration
 * durable World logs are no longer in use.
 *
 * Legacy persisted submission event shape read from pre-migration World logs.
 */
type LegacyLogSubmissionEvent = {
  /**
   * Submission event discriminant.
   */
  readonly type: 'submission';

  /**
   * Stable event identity.
   */
  readonly id: string;

  /**
   * Legacy prompt or steer submission payload.
   */
  readonly data:
    | {
        /**
         * Prompt submission discriminant.
         */
        readonly type: 'prompt';

        /**
         * Legacy consumer user message.
         */
        readonly message: UserModelMessage;

        /**
         * Turn settings whose active tools may carry legacy `providerOptions`.
         */
        readonly settings: Omit<HarnessV2TurnSettings, 'activeTools'> & {
          /**
           * Host tools active for this turn.
           */
          readonly activeTools: ReadonlyArray<LegacyToolSpecShape>;
        };
      }
    | {
        /**
         * Steer submission discriminant.
         */
        readonly type: 'steer';

        /**
         * Legacy consumer user message.
         */
        readonly message: UserModelMessage;
      };
};

/**
 * Translates an AI SDK consumer `UserModelMessage` into a spec-owned
 * `HarnessV2UserMessage`, normalizing content parts to serializable `text` and
 * `file` parts and mapping `providerOptions` to `harnessOptions`.
 */
export function toHarnessV2UserMessage(options: {
  /**
   * Consumer user message to normalize.
   */
  message: UserModelMessage;

  /**
   * Optional harness ID attached to capability errors.
   */
  harnessId?: string;
}): HarnessV2UserMessage {
  const { message, harnessId } = options;
  const content =
    typeof message.content === 'string'
      ? message.content
      : message.content.map(part =>
          normalizeUserContentPart({ part, harnessId }),
        );
  const harnessOptions = cloneHarnessOptions({
    options: message.providerOptions,
  });
  const result: {
    content: HarnessV2UserMessage['content'];
    harnessOptions?: HarnessV2Options;
  } = { content };
  if (harnessOptions !== undefined) {
    result.harnessOptions = harnessOptions;
  }
  return result;
}

/**
 * Translates a spec-owned `HarnessV2UserMessage` back into an AI SDK consumer
 * `UserModelMessage` for outbound consumer stream parts.
 */
export function fromHarnessV2UserMessage(options: {
  /**
   * Spec user message to convert.
   */
  message: HarnessV2UserMessage;
}): UserModelMessage {
  const { message } = options;
  const content =
    typeof message.content === 'string'
      ? message.content
      : message.content.map(
          (part): Exclude<UserModelMessage['content'], string>[number] => {
            if (part.type === 'text') {
              return { type: 'text', text: part.text };
            }
            /*
             * TODO: Remove this legacy part fallback once
             * `normalizeLegacySubmissionEvent` is removed and pre-migration
             * durable World logs with unnormalized parts are no longer in use.
             */
            if (part.type !== 'file') {
              return part;
            }
            const rawData: FilePart['data'] | HarnessV2FileData = part.data;
            let data: FilePart['data'];
            if (
              rawData != null &&
              typeof rawData === 'object' &&
              'type' in rawData &&
              rawData.type === 'url'
            ) {
              data =
                typeof rawData.url === 'string'
                  ? { type: 'url', url: new URL(rawData.url) }
                  : { type: 'url', url: rawData.url };
            } else if (
              rawData != null &&
              typeof rawData === 'object' &&
              'type' in rawData &&
              rawData.type === 'data'
            ) {
              data = { type: 'data', data: rawData.data };
            } else {
              data = rawData;
            }
            const filePart: FilePart = {
              type: 'file',
              mediaType: part.mediaType,
              data,
            };
            if (part.filename !== undefined) {
              filePart.filename = part.filename;
            }
            return filePart;
          },
        );
  const result: UserModelMessage = {
    role: 'user',
    content,
  };
  if (message.harnessOptions !== undefined) {
    result.providerOptions = message.harnessOptions;
  }
  return result;
}

/**
 * TODO: Remove this read-time normalization once pre-migration durable World
 * logs containing legacy `UserModelMessage` submissions and
 * `HarnessV2ToolSpec.providerOptions` entries are no longer in use.
 *
 * Normalizes decoded `submission` log events written before `HarnessV2`
 * introduced `HarnessV2UserMessage` and `HarnessV2ToolSpec.harnessOptions`.
 */
export function normalizeLegacySubmissionEvent(options: {
  /**
   * Decoded agent log event.
   */
  event: HarnessAgentLogEvent | LegacyLogSubmissionEvent;
}): HarnessAgentLogEvent {
  const { event } = options;
  if (event.type !== 'submission') {
    return event;
  }
  const { data } = event;
  if (data.type !== 'prompt' && data.type !== 'steer') {
    return event as HarnessAgentLogEvent;
  }

  let nextMessage: HarnessV2UserMessage | undefined;
  if (isLegacyUserMessage({ message: data.message })) {
    const legacy = data.message as LegacyUserMessageShape;
    const existingHarnessOptions = cloneHarnessOptions({
      options: legacy.harnessOptions,
    });
    const consumerMessage: UserModelMessage = {
      role: 'user',
      content: legacy.content as UserModelMessage['content'],
    };
    if (
      existingHarnessOptions === undefined &&
      legacy.providerOptions !== undefined
    ) {
      consumerMessage.providerOptions =
        legacy.providerOptions as UserModelMessage['providerOptions'];
    }
    let converted: HarnessV2UserMessage;
    try {
      converted = toHarnessV2UserMessage({ message: consumerMessage });
    } catch (error) {
      if (!HarnessCapabilityUnsupportedError.isInstance(error)) {
        throw error;
      }
      const fallbackOptions =
        existingHarnessOptions ??
        cloneHarnessOptions({ options: legacy.providerOptions });
      const fallback: {
        content: HarnessV2UserMessage['content'];
        harnessOptions?: HarnessV2Options;
      } = {
        content: legacy.content,
      };
      if (fallbackOptions !== undefined) {
        fallback.harnessOptions = fallbackOptions;
      }
      converted = fallback;
    }
    nextMessage =
      existingHarnessOptions !== undefined
        ? { ...converted, harnessOptions: existingHarnessOptions }
        : converted;
  }

  if (data.type === 'steer') {
    if (nextMessage === undefined) return event as HarnessAgentLogEvent;
    return {
      ...event,
      data: {
        ...data,
        message: nextMessage,
      },
    };
  }

  let activeToolsChanged = false;
  const nextActiveTools: HarnessV2ToolSpec[] = data.settings.activeTools.map(
    spec => {
      const raw: LegacyToolSpecShape = spec;
      if (
        raw.harnessOptions === undefined &&
        raw.providerOptions !== undefined &&
        Object.hasOwn(raw, 'providerOptions')
      ) {
        activeToolsChanged = true;
        const { providerOptions, ...rest } = raw;
        const normalizedOptions = cloneHarnessOptions({
          options: providerOptions,
        });
        return normalizedOptions !== undefined
          ? { ...rest, harnessOptions: normalizedOptions }
          : rest;
      }
      return spec;
    },
  );

  if (nextMessage === undefined && !activeToolsChanged) {
    return event as HarnessAgentLogEvent;
  }

  return {
    ...event,
    data: {
      ...data,
      message: nextMessage ?? (data.message as HarnessV2UserMessage),
      settings: activeToolsChanged
        ? {
            ...data.settings,
            activeTools: nextActiveTools,
          }
        : data.settings,
    },
  };
}

/**
 * TODO: Remove alongside `normalizeLegacySubmissionEvent` once pre-migration
 * durable World logs are no longer in use.
 *
 * Returns whether a decoded submission message uses legacy `UserModelMessage`
 * fields or unnormalized content parts.
 */
function isLegacyUserMessage(options: { message: unknown }): boolean {
  const { message } = options;
  if (message == null || typeof message !== 'object') return false;
  if (
    Object.hasOwn(message, 'role') ||
    Object.hasOwn(message, 'providerOptions') ||
    Object.hasOwn(message, 'summary')
  ) {
    return true;
  }
  const content = (message as { content?: unknown }).content;
  if (!Array.isArray(content)) return false;
  return content.some(part => {
    if (part == null || typeof part !== 'object') return false;
    const typed = part as { type?: unknown; data?: unknown };
    if (typed.type === 'image') return true;
    if (typed.type !== 'file') return false;
    if (typed.data == null || typeof typed.data !== 'object') return true;
    const data = typed.data as {
      type?: unknown;
      data?: unknown;
      url?: unknown;
    };
    if (data.type === 'data') return typeof data.data !== 'string';
    if (data.type === 'url') return typeof data.url !== 'string';
    return true;
  });
}

/**
 * Normalizes a single consumer user message content part into a
 * `HarnessV2UserContentPart`.
 */
function normalizeUserContentPart(options: {
  part: Exclude<UserModelMessage['content'], string>[number];
  harnessId?: string;
}): HarnessV2UserContentPart {
  const { part, harnessId } = options;
  switch (part.type) {
    case 'text':
      return { type: 'text', text: part.text };
    case 'image':
      return normalizeFilePart({
        data: part.image,
        mediaType: part.mediaType ?? 'image',
        harnessId,
      });
    case 'file':
      return normalizeFilePart({
        data: part.data,
        mediaType: part.mediaType,
        filename: part.filename,
        harnessId,
      });
    default:
      throw unsupportedUserContent({
        description: `content parts of type '${String((part as { type?: unknown }).type)}'`,
        harnessId,
      });
  }
}

/**
 * Normalizes an image or file part into a `HarnessV2FilePart`.
 */
function normalizeFilePart(options: {
  data: FilePart['data'];
  mediaType: string;
  filename?: string;
  harnessId?: string;
}): HarnessV2FilePart {
  const { data, mediaType, filename, harnessId } = options;
  const normalized = normalizeFileData({ data, harnessId });
  if (normalized.type === 'url') {
    const filePart: {
      type: 'file';
      data: HarnessV2FileData;
      mediaType: string;
      filename?: string;
    } = {
      type: 'file',
      data: { type: 'url', url: normalized.url },
      mediaType,
    };
    if (filename !== undefined) {
      filePart.filename = filename;
    }
    return filePart;
  }
  const topLevelType = getTopLevelMediaType(mediaType);
  const resolvedMediaType = isFullMediaType(mediaType)
    ? mediaType
    : (normalized.mediaType ??
      (topLevelType === 'image' || topLevelType === 'audio'
        ? detectMediaType({ data: normalized.data, topLevelType })
        : undefined) ??
      mediaType);
  const filePart: {
    type: 'file';
    data: HarnessV2FileData;
    mediaType: string;
    filename?: string;
  } = {
    type: 'file',
    data: { type: 'data', data: normalized.data },
    mediaType: resolvedMediaType,
  };
  if (filename !== undefined) {
    filePart.filename = filename;
  }
  return filePart;
}

/**
 * Normalizes consumer file data (bytes, base64, URL, or tagged `FileData`)
 * into a serializable `HarnessV2FileData` payload.
 */
function normalizeFileData(options: {
  data: FilePart['data'];
  harnessId?: string;
}):
  | (Extract<HarnessV2FileData, { type: 'data' }> & { mediaType?: string })
  | Extract<HarnessV2FileData, { type: 'url' }> {
  const { data, harnessId } = options;
  if (data instanceof URL) {
    return normalizeUrlData({ url: data, harnessId });
  }
  if (typeof data === 'string') {
    let url: URL | undefined;
    try {
      url = new URL(data);
    } catch {
      return { type: 'data', data };
    }
    return normalizeUrlData({ url, harnessId });
  }
  if (data instanceof Uint8Array || data instanceof ArrayBuffer) {
    return {
      type: 'data',
      data: convertUint8ArrayToBase64(
        convertInlineFileDataToUint8Array({ type: 'data', data }),
      ),
    };
  }
  if (isProviderReference(data)) {
    throw unsupportedUserContent({
      description: 'provider references',
      harnessId,
    });
  }
  switch (data.type) {
    case 'data':
      return typeof data.data === 'string'
        ? { type: 'data', data: data.data }
        : normalizeFileData({ data: data.data, harnessId });
    case 'url':
      return normalizeUrlData({ url: data.url, harnessId });
    case 'reference':
      throw unsupportedUserContent({
        description: 'provider references',
        harnessId,
      });
    case 'text':
      throw unsupportedUserContent({
        description: 'inline text file data',
        harnessId,
      });
  }
}

/**
 * Normalizes an HTTP(S) or base64 `data:` URL into a `HarnessV2FileData`
 * payload, rejecting unsupported protocols and non-base64 data URLs.
 */
function normalizeUrlData(options: {
  url: URL;
  harnessId?: string;
}):
  | (Extract<HarnessV2FileData, { type: 'data' }> & { mediaType?: string })
  | Extract<HarnessV2FileData, { type: 'url' }> {
  const { url, harnessId } = options;
  if (url.protocol === 'http:' || url.protocol === 'https:') {
    return { type: 'url', url: url.href };
  }
  if (url.protocol !== 'data:') {
    throw unsupportedUserContent({
      description: `file URLs with protocol '${url.protocol}'`,
      harnessId,
    });
  }
  const [header, payload] = url.href.split(',', 2);
  if (!header?.endsWith(';base64') || payload == null) {
    throw unsupportedUserContent({
      description: 'data URLs that are not base64 encoded',
      harnessId,
    });
  }
  const mediaType = header.slice('data:'.length).split(';')[0];
  const result: { type: 'data'; data: string; mediaType?: string } = {
    type: 'data',
    data: payload,
  };
  if (mediaType) {
    result.mediaType = mediaType;
  }
  return result;
}

/**
 * Clones valid namespaced JSON objects from consumer `providerOptions` into a
 * prototype-free `HarnessV2Options` record.
 */
function cloneHarnessOptions(options: {
  options: unknown;
}): HarnessV2Options | undefined {
  const value = options.options;
  if (value == null || Array.isArray(value) || !isJSONObject(value)) {
    return undefined;
  }
  const definedEntries = Object.entries(value).filter(
    ([, entry]) => entry !== undefined,
  );
  if (definedEntries.length === 0) {
    return undefined;
  }
  const normalized = Object.create(null) as Record<string, JSONObject>;
  let hasEntries = false;
  for (const [namespace, entry] of definedEntries) {
    if (!Array.isArray(entry) && isJSONObject(entry)) {
      normalized[namespace] = structuredClone(entry);
      hasEntries = true;
    }
  }
  return hasEntries ? normalized : undefined;
}

/**
 * Constructs a `HarnessCapabilityUnsupportedError` for unsupported user message
 * content parts or file data shapes.
 */
function unsupportedUserContent(options: {
  description: string;
  harnessId?: string;
}): HarnessCapabilityUnsupportedError {
  const errorOptions: { harnessId?: string; message: string } = {
    message: `The harness layer does not support ${options.description} in user messages. Pass text parts and images as bytes, base64 strings, data URLs, or HTTP(S) URLs.`,
  };
  if (options.harnessId !== undefined) {
    errorOptions.harnessId = options.harnessId;
  }
  return new HarnessCapabilityUnsupportedError(errorOptions);
}
