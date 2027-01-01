import {
  AIMessage,
  HumanMessage,
  ToolMessage,
  AIMessageChunk,
  type ContentBlock,
  type ToolCall,
  type BaseMessage,
  type BaseMessageChunk,
  type ToolCallChunk,
} from '@langchain/core/messages';
import {
  convertDataContentToBase64String,
  type UIMessageChunk,
  type ToolResultPart,
  type AssistantContent,
  type UserContent,
  type ProviderMetadata,
  type JSONValue,
} from 'ai';
import { isRecord, secureJsonParse } from '@ai-sdk/provider-utils';

import type {
  LangGraphEventState,
  LangGraphMessageSeen,
  ReasoningContentBlock,
  ThinkingContentBlock,
  GPT5ReasoningOutput,
  ImageGenerationOutput,
  NormalizedCitation,
} from './types';

/**
 * Parses a LangGraph event tuple into [namespace, type, data].
 * Handles both 2-element [type, data] and 3-element [namespace, type, data] formats.
 *
 * @param event - The raw LangGraph event array.
 * @returns A tuple of [namespace, type, data].
 */
export function parseLangGraphEvent(
  event: unknown[],
): [namespace: unknown | undefined, type: unknown, data: unknown] {
  return event.length === 3
    ? [event[0], event[1], event[2]]
    : [undefined, event[0], event[1]];
}

export function getLangGraphProviderMetadata(
  namespace: string[] | undefined,
): ProviderMetadata | undefined {
  return namespace === undefined
    ? undefined
    : {
        langchain: {
          namespace,
        },
      };
}

function addLangGraphNamespace(
  chunk: UIMessageChunk,
  namespace: string[] | undefined,
): UIMessageChunk {
  if (namespace === undefined) {
    return chunk;
  }

  switch (chunk.type) {
    case 'text-start':
    case 'text-delta':
    case 'text-end':
    case 'reasoning-start':
    case 'reasoning-delta':
    case 'reasoning-end':
    case 'custom':
    case 'tool-input-start':
    case 'tool-input-available':
    case 'tool-input-error':
    case 'tool-approval-response':
    case 'tool-output-available':
    case 'tool-output-error':
    case 'source-url':
    case 'source-document':
    case 'file':
    case 'reasoning-file': {
      return {
        ...chunk,
        providerMetadata: {
          ...chunk.providerMetadata,
          langchain: {
            ...chunk.providerMetadata?.langchain,
            namespace,
          },
        },
      };
    }
    default:
      return chunk;
  }
}

function createLangGraphNamespaceController(
  controller: ReadableStreamDefaultController<UIMessageChunk>,
  state: LangGraphEventState,
  eventNamespace: string[] | undefined,
): ReadableStreamDefaultController<UIMessageChunk> {
  return {
    get desiredSize() {
      return controller.desiredSize;
    },
    close: () => controller.close(),
    error: reason => controller.error(reason),
    enqueue: chunk => {
      if (chunk === undefined) {
        return;
      }

      let messageNamespace: string[] | undefined;
      switch (chunk.type) {
        case 'text-start':
        case 'text-delta':
        case 'text-end':
        case 'reasoning-start':
        case 'reasoning-delta':
        case 'reasoning-end':
          messageNamespace = state.messageNamespaces.get(chunk.id);
          break;
      }

      controller.enqueue(
        addLangGraphNamespace(chunk, messageNamespace ?? eventNamespace),
      );
    },
  };
}

/**
 * Converts a ToolResultPart to a LangChain ToolMessage
 * @param block - The ToolResultPart to convert.
 * @returns The converted ToolMessage.
 */
const MULTIMODAL_CONTENT_BLOCK_TYPES = new Set([
  'image',
  'image_url',
  'audio',
  'video',
  'file',
]);

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

/**
 * Checks whether a multimodal block actually carries media, either inline
 * (data), by reference (url, fileId, legacy id), or as plain text (text,
 * used by plain-text file blocks). Objects that merely share a type such as
 * { type: 'file', name: 'report.pdf', size: 42 } do not.
 */
function hasMediaPayload(block: Record<string, unknown>): boolean {
  const { data } = block;
  if (
    isNonEmptyString(data) ||
    data instanceof Uint8Array ||
    data instanceof ArrayBuffer
  ) {
    return true;
  }

  if (isNonEmptyString(block.url) || isNonEmptyString(block.fileId)) {
    return true;
  }

  // Legacy data content blocks reference uploaded files by id.
  if (block.source_type === 'id' && isNonEmptyString(block.id)) {
    return true;
  }

  // Plain-text file blocks. Other objects can carry a text field too
  // (e.g. search results), so only count it for source_type 'text'.
  if (block.source_type === 'text' && isNonEmptyString(block.text)) {
    return true;
  }

  // Legacy OpenAI-style image blocks: image_url is a URL or { url }.
  const imageUrl = block.image_url;
  if (
    isNonEmptyString(imageUrl) ||
    (isRecord(imageUrl) && isNonEmptyString(imageUrl.url))
  ) {
    return true;
  }

  // Provider-native blocks (e.g. Anthropic) nest the payload under source.
  const { source } = block;
  if (
    isRecord(source) &&
    (isNonEmptyString(source.data) ||
      isNonEmptyString(source.url) ||
      isNonEmptyString(source.file_id) ||
      isNonEmptyString(source.fileId))
  ) {
    return true;
  }

  return false;
}

function isMultimodalContentBlockArray(
  value: unknown,
): value is ContentBlock.Standard[] {
  if (!Array.isArray(value) || value.length === 0) {
    return false;
  }

  let hasMediaBlock = false;
  for (const item of value) {
    if (!isRecord(item) || typeof item.type !== 'string') {
      return false;
    }

    if (MULTIMODAL_CONTENT_BLOCK_TYPES.has(item.type)) {
      // A media-typed entry without media content is plain JSON data,
      // e.g. a file listing, so keep the whole array serialized.
      if (!hasMediaPayload(item)) {
        return false;
      }
      hasMediaBlock = true;
    }
  }

  return hasMediaBlock;
}

export function convertToolResultPart(block: ToolResultPart): ToolMessage {
  const content = (() => {
    if (block.output.type === 'text' || block.output.type === 'error-text') {
      return block.output.value;
    }

    if (block.output.type === 'json') {
      if (isMultimodalContentBlockArray(block.output.value)) {
        return block.output.value;
      }
      return JSON.stringify(block.output.value);
    }

    if (block.output.type === 'error-json') {
      return JSON.stringify(block.output.value);
    }

    if (block.output.type === 'content') {
      return block.output.value
        .map(outputBlock => {
          if (outputBlock.type === 'text') {
            return outputBlock.text;
          }
          return '';
        })
        .join('');
    }

    return '';
  })();

  return new ToolMessage({
    tool_call_id: block.toolCallId,
    content,
  });
}

/**
 * Converts AssistantContent to LangChain AIMessage
 * @param content - The AssistantContent to convert.
 * @returns The converted AIMessage.
 */
export function convertAssistantContent(content: AssistantContent): AIMessage {
  if (typeof content === 'string') {
    return new AIMessage({ content });
  }

  const textParts: string[] = [];
  const toolCalls: Array<{
    id: string;
    name: string;
    args: Record<string, unknown>;
  }> = [];

  for (const part of content) {
    if (part.type === 'text') {
      textParts.push(part.text);
    } else if (part.type === 'tool-call') {
      toolCalls.push({
        id: part.toolCallId,
        name: part.toolName,
        args: part.input as Record<string, unknown>,
      });
    }
  }

  return new AIMessage({
    content: textParts.join(''),
    tool_calls: toolCalls.length > 0 ? toolCalls : undefined,
  });
}

/**
 * Helper to generate a default filename from mediaType
 */
function getDefaultFilename(
  mediaType: string,
  prefix: string = 'file',
): string {
  const fileExtension = mediaType.split('/')[1] || 'bin';
  return `${prefix}.${fileExtension}`;
}

function convertImageToContentBlock(
  data: string | Uint8Array | URL | ArrayBuffer,
  mediaType: string = 'image/png',
): ContentBlock.Multimodal.Image {
  if (data instanceof URL) {
    if (data.protocol !== 'data:') {
      return { type: 'image', url: data.toString() };
    }

    data = data.toString();
  }

  if (typeof data === 'string') {
    if (data.startsWith('http://') || data.startsWith('https://')) {
      return { type: 'image', url: data };
    }

    if (data.startsWith('data:')) {
      const matches = data.match(/^data:([^;]+);base64,(.+)$/);
      if (matches) {
        return {
          type: 'image',
          data: matches[2],
          mimeType: matches[1],
        };
      }

      return { type: 'image', url: data };
    }

    return { type: 'image', data, mimeType: mediaType };
  }

  return {
    type: 'image',
    data: convertDataContentToBase64String(data),
    mimeType: mediaType,
  };
}

/**
 * Converts UserContent to LangChain HumanMessage
 * @param content - The UserContent to convert.
 * @returns The converted HumanMessage.
 */
export function convertUserContent(content: UserContent): HumanMessage {
  if (typeof content === 'string') {
    return new HumanMessage({ content });
  }

  const contentBlocks: ContentBlock.Standard[] = [];

  for (const part of content) {
    if (part.type === 'text') {
      contentBlocks.push({ type: 'text', text: part.text });
    } else if (part.type === 'image') {
      const imagePart = part;

      if (
        imagePart.image instanceof URL ||
        typeof imagePart.image === 'string' ||
        imagePart.image instanceof Uint8Array ||
        imagePart.image instanceof ArrayBuffer
      ) {
        contentBlocks.push(
          convertImageToContentBlock(imagePart.image, imagePart.mediaType),
        );
      }
    } else if (part.type === 'file') {
      const rawFilePart = part as {
        type: 'file';
        data:
          | string
          | Uint8Array
          | URL
          | ArrayBuffer
          | { type: 'data'; data: string | Uint8Array | ArrayBuffer }
          | { type: 'url'; url: URL }
          | { type: 'reference'; reference: Record<string, string> }
          | { type: 'text'; text: string };
        mediaType: string;
        filename?: string;
      };

      // Normalize tagged data shape into the legacy bare value this code expects.
      const normalizedData: string | Uint8Array | URL | ArrayBuffer = (() => {
        const data = rawFilePart.data;
        if (
          typeof data === 'object' &&
          data !== null &&
          !(data instanceof URL) &&
          !(data instanceof Uint8Array) &&
          !(data instanceof ArrayBuffer) &&
          'type' in data
        ) {
          switch (data.type) {
            case 'data':
              return data.data;
            case 'url':
              return data.url;
            case 'text':
              return data.text;
            default:
              return '';
          }
        }
        return data;
      })();

      const filePart = {
        type: 'file' as const,
        data: normalizedData,
        mediaType: rawFilePart.mediaType,
        filename: rawFilePart.filename,
      };

      const isImage = filePart.mediaType?.startsWith('image/');

      if (isImage) {
        contentBlocks.push(
          convertImageToContentBlock(filePart.data, filePart.mediaType),
        );
      } else {
        // Handle non-image files using LangChain's ContentBlock format
        const filename =
          filePart.filename || getDefaultFilename(filePart.mediaType, 'file');

        if (filePart.data instanceof URL) {
          contentBlocks.push({
            type: 'file',
            url: filePart.data.toString(),
            mimeType: filePart.mediaType,
            filename,
          });
        } else if (typeof filePart.data === 'string') {
          if (
            filePart.data.startsWith('http://') ||
            filePart.data.startsWith('https://')
          ) {
            contentBlocks.push({
              type: 'file',
              url: filePart.data,
              mimeType: filePart.mediaType,
              filename,
            });
          } else if (filePart.data.startsWith('data:')) {
            const matches = filePart.data.match(/^data:([^;]+);base64,(.+)$/);
            if (matches) {
              contentBlocks.push({
                type: 'file',
                data: matches[2],
                mimeType: matches[1],
                filename,
              });
            } else {
              contentBlocks.push({
                type: 'file',
                url: filePart.data,
                mimeType: filePart.mediaType,
                filename,
              });
            }
          } else {
            contentBlocks.push({
              type: 'file',
              data: filePart.data,
              mimeType: filePart.mediaType,
              filename,
            });
          }
        } else if (
          filePart.data instanceof Uint8Array ||
          filePart.data instanceof ArrayBuffer
        ) {
          const base64 = convertDataContentToBase64String(filePart.data);
          contentBlocks.push({
            type: 'file',
            data: base64,
            mimeType: filePart.mediaType,
            filename,
          });
        }
      }
    }
  }

  /**
   * If we only have text parts, join them as a simple string for efficiency
   */
  if (contentBlocks.every(block => block.type === 'text')) {
    return new HumanMessage({
      content: contentBlocks
        .map(block => (block as unknown as { text: string }).text)
        .join(''),
    });
  }

  return new HumanMessage({ contentBlocks });
}

/**
 * Helper to check if a content item is a ToolResultPart
 * @param item - The item to check.
 * @returns True if the item is a ToolResultPart, false otherwise.
 */
export function isToolResultPart(item: unknown): item is ToolResultPart {
  return (
    item != null &&
    typeof item === 'object' &&
    'type' in item &&
    (item as { type: string }).type === 'tool-result'
  );
}

/**
 * Processes a model stream chunk and emits UI message chunks.
 * @param chunk - The AIMessageChunk to process.
 * @param state - The state of the model stream.
 * @param controller - The controller to use to emit the UI message chunks.
 */
export function processModelChunk(
  chunk: AIMessageChunk,
  state: {
    started: boolean;
    messageId: string;
    reasoningStarted?: boolean;
    textStarted?: boolean;
    /** Track the ID used for reasoning-start to ensure reasoning-end uses the same ID */
    reasoningMessageId?: string | null;
    /** Track the ID used for text-start to ensure text-end uses the same ID */
    textMessageId?: string | null;
    /** Track whether reasoning has already been emitted for the current message */
    reasoningEmitted?: boolean;
    emittedImages?: Set<string>;
    emittedSourceIds?: Set<string>;
  },
  controller: ReadableStreamDefaultController<UIMessageChunk>,
): void {
  /**
   * Initialize emittedImages set if not present
   */
  if (!state.emittedImages) {
    state.emittedImages = new Set<string>();
  }

  if (!state.emittedSourceIds) {
    state.emittedSourceIds = new Set<string>();
  }

  /**
   * Get the message ID from the chunk if available
   */
  if (chunk.id) {
    state.messageId = chunk.id;
  }

  /**
   * Handle image generation outputs from additional_kwargs.tool_outputs
   */
  const chunkObj = chunk as unknown as Record<string, unknown>;
  const additionalKwargs = chunkObj.additional_kwargs as
    | Record<string, unknown>
    | undefined;
  const imageOutputs = extractImageOutputs(additionalKwargs);

  for (const imageOutput of imageOutputs) {
    /**
     * Only emit if we have image data and haven't emitted this image yet
     */
    if (imageOutput.result && !state.emittedImages.has(imageOutput.id)) {
      state.emittedImages.add(imageOutput.id);

      /**
       * Emit as a file part using proper AI SDK multimodal format
       */
      const mediaType = `image/${imageOutput.output_format || 'png'}`;
      controller.enqueue({
        type: 'file',
        mediaType,
        url: `data:${mediaType};base64,${imageOutput.result}`,
      });
      state.started = true;
    }
  }

  /**
   * Handle reasoning content from the streaming chunk.
   * Deltas append incrementally; a complete snapshot (e.g. OpenAI Responses
   * `response.completed` chunk) only fills in reasoning when none was streamed.
   */
  const reasoning = extractChunkReasoning(chunk);
  if (reasoning?.type === 'delta') {
    if (!state.reasoningStarted) {
      // Track the ID used for reasoning-start to ensure subsequent chunks use the same ID
      state.reasoningMessageId = state.messageId;
      controller.enqueue({ type: 'reasoning-start', id: state.messageId });
      state.reasoningStarted = true;
      state.started = true;
    }
    state.reasoningEmitted = true;
    controller.enqueue({
      type: 'reasoning-delta',
      delta: reasoning.text,
      id: state.reasoningMessageId ?? state.messageId,
    });
  } else if (reasoning?.type === 'complete' && !state.reasoningEmitted) {
    emitCompleteReasoning(controller, state.messageId, reasoning.text);
    state.reasoningEmitted = true;
    state.started = true;
  }

  /**
   * Extract text content from AIMessageChunk
   */
  const text =
    typeof chunk.content === 'string'
      ? chunk.content
      : Array.isArray(chunk.content)
        ? chunk.content
            .filter(
              (c): c is { type: 'text'; text: string } =>
                typeof c === 'object' &&
                c !== null &&
                'type' in c &&
                c.type === 'text',
            )
            .map(c => c.text)
            .join('')
        : '';

  if (text) {
    /**
     * If reasoning was streamed before text, close reasoning first
     */
    if (state.reasoningStarted && !state.textStarted) {
      controller.enqueue({
        type: 'reasoning-end',
        id: state.reasoningMessageId ?? state.messageId,
      });
      state.reasoningStarted = false;
    }

    if (!state.textStarted) {
      // Track the ID used for text-start to ensure subsequent chunks use the same ID
      state.textMessageId = state.messageId;
      controller.enqueue({ type: 'text-start', id: state.messageId });
      state.textStarted = true;
      state.started = true;
    }
    controller.enqueue({
      type: 'text-delta',
      delta: text,
      id: state.textMessageId ?? state.messageId,
    });
  }

  const citations = extractCitationsFromContentBlocks(chunk);
  if (citations.length > 0) {
    emitSourceChunks(
      citations,
      state.messageId,
      state.emittedSourceIds,
      controller,
    );
  }
}

/**
 * Checks if a message is a plain object (not a LangChain class instance).
 * LangChain class instances have a _getType method.
 *
 * @param msg - The message to check.
 * @returns True if the message is a plain object, false otherwise.
 */
export function isPlainMessageObject(msg: unknown): boolean {
  if (msg == null || typeof msg !== 'object') return false;
  /**
   * LangChain class instances have _getType method
   */
  return typeof (msg as { _getType?: unknown })._getType !== 'function';
}

/**
 * Extracts the actual message ID from a message.
 * Handles both class instances (msg.id) and serialized LangChain messages (msg.kwargs.id).
 *
 * @param msg - The message to extract the ID from.
 * @returns The message ID string, or undefined if not found.
 */
export function getMessageId(msg: unknown): string | undefined {
  if (msg == null || typeof msg !== 'object') return undefined;

  const msgObj = msg as Record<string, unknown>;

  /**
   * For class instances, id is directly on the object
   */
  if (typeof msgObj.id === 'string') {
    return msgObj.id;
  }

  /**
   * For serialized LangChain messages, id is in kwargs
   */
  if (
    msgObj.type === 'constructor' &&
    msgObj.kwargs &&
    typeof msgObj.kwargs === 'object'
  ) {
    const kwargs = msgObj.kwargs as Record<string, unknown>;
    if (typeof kwargs.id === 'string') {
      return kwargs.id;
    }
  }
}

/**
 * Checks if a message is an AIMessageChunk class instance, including instances
 * created by a different LangChain module build.
 */
function isAIMessageChunkInstance(msg: unknown): msg is AIMessageChunk {
  if (AIMessageChunk.isInstance(msg)) return true;
  if (msg == null || typeof msg !== 'object') return false;

  const message = msg as {
    _getType?: () => unknown;
    concat?: unknown;
  };

  return (
    typeof message._getType === 'function' &&
    typeof message.concat === 'function' &&
    message._getType() === 'ai'
  );
}

/**
 * Checks if a message is an AI message chunk (works for both class instances and plain objects).
 * For class instances, only AIMessageChunk is matched (not AIMessage).
 * For plain objects from RemoteGraph API, matches type === 'ai' (TypeScript langchain-core)
 * or type === 'AIMessageChunk' (Python langchain-core).
 * For serialized LangChain messages, matches type === 'constructor' with AIMessageChunk in id path.
 *
 * @param msg - The message to check.
 * @returns True if the message is an AI message chunk, false otherwise.
 */
export function isAIMessageChunk(
  msg: unknown,
): msg is AIMessageChunk & { type?: string; content?: string } {
  /**
   * Actual AIMessageChunk class instance
   */
  if (isAIMessageChunkInstance(msg)) return true;
  /**
   * Plain object from RemoteGraph API (not a LangChain class instance)
   */
  if (isPlainMessageObject(msg)) {
    const messageRecord = msg as Record<string, unknown>;
    /**
     * Direct type from RemoteGraph format. TypeScript langchain-core emits
     * type === 'ai'; Python langchain-core emits type === 'AIMessageChunk'.
     */
    if (
      'type' in messageRecord &&
      (messageRecord.type === 'ai' || messageRecord.type === 'AIMessageChunk')
    ) {
      return true;
    }
    /**
     * Serialized LangChain message format: { lc: 1, type: "constructor", id: ["...", "AIMessageChunk"], kwargs: {...} }
     */
    if (
      messageRecord.type === 'constructor' &&
      Array.isArray(messageRecord.id) &&
      (messageRecord.id.includes('AIMessageChunk') ||
        messageRecord.id.includes('AIMessage'))
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Checks if a message is a Tool message (works for both class instances and plain objects).
 *
 * @param msg - The message to check.
 * @returns True if the message is a Tool message, false otherwise.
 */
export function isToolMessageType(
  msg: unknown,
): msg is ToolMessage & { type?: string; tool_call_id?: string } {
  if (ToolMessage.isInstance(msg)) return true;
  /**
   * Plain object from RemoteGraph API (not a LangChain class instance)
   */
  if (isPlainMessageObject(msg)) {
    const messageRecord = msg as Record<string, unknown>;
    /**
     * Direct type === 'tool' (RemoteGraph format)
     */
    if ('type' in messageRecord && messageRecord.type === 'tool') return true;
    /**
     * Serialized LangChain message format
     */
    if (
      messageRecord.type === 'constructor' &&
      Array.isArray(messageRecord.id) &&
      messageRecord.id.includes('ToolMessage')
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Gets text content from a message (works for both class instances and plain objects).
 *
 * @param msg - The message to get the text from.
 * @returns The text content of the message.
 */
export function getMessageText(msg: unknown): string {
  if (AIMessageChunk.isInstance(msg)) {
    return msg.text ?? '';
  }

  if (msg == null || typeof msg !== 'object') return '';

  const msgObj = msg as Record<string, unknown>;

  // For serialized LangChain messages, content is in kwargs
  const dataSource =
    msgObj.type === 'constructor' &&
    msgObj.kwargs &&
    typeof msgObj.kwargs === 'object'
      ? (msgObj.kwargs as Record<string, unknown>)
      : msgObj;

  if ('content' in dataSource) {
    const content = dataSource.content;
    /**
     * Handle string content
     */
    if (typeof content === 'string') {
      return content;
    }
    /**
     * Handle array of content blocks (e.g., [{ type: 'text', text: 'The', index: 0 }])
     */
    if (Array.isArray(content)) {
      return content
        .filter(
          (block): block is { type: 'text'; text: string } =>
            block != null &&
            typeof block === 'object' &&
            block.type === 'text' &&
            typeof block.text === 'string',
        )
        .map(block => block.text)
        .join('');
    }
    return '';
  }
  return '';
}

/**
 * Checks if an object is a reasoning content block
 *
 * @param obj - The object to check.
 * @returns True if the object is a reasoning content block, false otherwise.
 */
export function isReasoningContentBlock(
  obj: unknown,
): obj is ReasoningContentBlock {
  return (
    obj != null &&
    typeof obj === 'object' &&
    'type' in obj &&
    (obj as { type: string }).type === 'reasoning' &&
    'reasoning' in obj &&
    typeof (obj as { reasoning: unknown }).reasoning === 'string'
  );
}

/**
 * Checks if an object is a thinking content block (Anthropic-style)
 *
 * @param obj - The object to check.
 * @returns True if the object is a thinking content block, false otherwise.
 */
export function isThinkingContentBlock(
  obj: unknown,
): obj is ThinkingContentBlock {
  return (
    obj != null &&
    typeof obj === 'object' &&
    'type' in obj &&
    (obj as { type: string }).type === 'thinking' &&
    'thinking' in obj &&
    typeof (obj as { thinking: unknown }).thinking === 'string'
  );
}

/**
 * Checks if an object is a GPT-5 reasoning output block
 */
function isGPT5ReasoningOutput(obj: unknown): obj is GPT5ReasoningOutput {
  return (
    obj != null &&
    typeof obj === 'object' &&
    'type' in obj &&
    (obj as { type: string }).type === 'reasoning' &&
    'summary' in obj &&
    Array.isArray((obj as { summary: unknown }).summary)
  );
}

/**
 * Extracts the reasoning block ID from a message (GPT-5 format).
 * This ID is consistent across streaming and values events.
 * Handles both class instances and serialized LangChain message objects.
 *
 * @param msg - The message to extract the reasoning ID from.
 * @returns The reasoning block ID if found, undefined otherwise.
 */
export function extractReasoningId(msg: unknown): string | undefined {
  if (msg == null || typeof msg !== 'object') return undefined;

  // For serialized LangChain messages, the data is in kwargs
  const msgObj = msg as Record<string, unknown>;
  const kwargs =
    msgObj.kwargs && typeof msgObj.kwargs === 'object'
      ? (msgObj.kwargs as Record<string, unknown>)
      : msgObj;

  // Check additional_kwargs.reasoning.id (GPT-5 streaming format)
  const additionalKwargs = (
    kwargs as { additional_kwargs?: { reasoning?: { id?: string } } }
  ).additional_kwargs;
  if (additionalKwargs?.reasoning?.id) {
    return additionalKwargs.reasoning.id;
  }

  // Check response_metadata.output for reasoning block ID (GPT-5 final format)
  const responseMetadata = (
    kwargs as { response_metadata?: { output?: unknown[] } }
  ).response_metadata;
  if (responseMetadata && Array.isArray(responseMetadata.output)) {
    for (const item of responseMetadata.output) {
      if (isGPT5ReasoningOutput(item)) {
        return item.id;
      }
    }
  }
}

export type ChunkReasoning =
  | { type: 'delta'; text: string }
  | { type: 'complete'; text: string };

/**
 * Emits a self-contained reasoning lifecycle (`reasoning-start`, `reasoning-delta`,
 * `reasoning-end`) for a complete non-incremental reasoning snapshot.
 */
export function emitCompleteReasoning(
  controller: ReadableStreamDefaultController<UIMessageChunk>,
  id: string,
  text: string,
): void {
  controller.enqueue({ type: 'reasoning-start', id });
  controller.enqueue({ type: 'reasoning-delta', delta: text, id });
  controller.enqueue({ type: 'reasoning-end', id });
}

/**
 * Checks whether a message carries OpenAI Responses reasoning output in
 * `response_metadata.output`. On the terminal `response.completed` streaming
 * chunk, `@langchain/core` >=1.3 synthesizes `contentBlocks` reasoning directly
 * from `response_metadata.output` (a complete snapshot rather than a delta).
 *
 * Note: this intentionally returns `true` even when a reasoning item has an
 * empty `summary: []`, so its `contentBlocks` entry is treated as a complete
 * (empty) snapshot rather than falling through to delta extraction.
 */
function hasResponsesOutputReasoning(msg: unknown): boolean {
  if (msg == null || typeof msg !== 'object') return false;

  const msgObj = msg as Record<string, unknown>;
  const kwargs =
    msgObj.kwargs && typeof msgObj.kwargs === 'object'
      ? (msgObj.kwargs as Record<string, unknown>)
      : msgObj;

  const responseMetadata = (
    kwargs as { response_metadata?: { output?: unknown[] } }
  ).response_metadata;
  if (!responseMetadata || !Array.isArray(responseMetadata.output)) {
    return false;
  }
  return responseMetadata.output.some(isGPT5ReasoningOutput);
}

/**
 * Extracts reasoning from a streaming chunk and labels it as either an
 * incremental `delta` or a `complete` accumulated snapshot (e.g. OpenAI
 * Responses' terminal `response.completed` chunk).
 */
export function extractChunkReasoning(
  chunk: unknown,
): ChunkReasoning | undefined {
  if (hasResponsesOutputReasoning(chunk)) {
    const text = extractReasoningFromValuesMessage(chunk);
    return text ? { type: 'complete', text } : undefined;
  }

  const text = extractReasoningFromContentBlocks(chunk);
  return text ? { type: 'delta', text } : undefined;
}

/**
 * Extracts reasoning content from contentBlocks or additional_kwargs.reasoning.summary
 *
 * IMPORTANT: This function is designed for STREAMING chunks where content is delta-based.
 * It does NOT extract from response_metadata.output because that contains accumulated
 * content (not deltas) and would cause duplication during streaming.
 *
 * For non-streaming/values events, use extractReasoningFromValuesMessage instead.
 *
 * Handles both class instances and serialized LangChain message objects.
 *
 * @param msg - The message to extract reasoning from.
 * @returns The reasoning text if found, undefined otherwise.
 */
export function extractReasoningFromContentBlocks(
  msg: unknown,
): string | undefined {
  if (msg == null || typeof msg !== 'object') return undefined;

  // For serialized LangChain messages, the data is in kwargs
  const msgObj = msg as Record<string, unknown>;
  const kwargs =
    msgObj.kwargs && typeof msgObj.kwargs === 'object'
      ? (msgObj.kwargs as Record<string, unknown>)
      : msgObj;

  // Check contentBlocks (Anthropic-style) - highest priority
  const contentBlocks = kwargs.contentBlocks;
  if (Array.isArray(contentBlocks)) {
    const reasoningParts: string[] = [];
    for (const block of contentBlocks) {
      if (isReasoningContentBlock(block)) {
        reasoningParts.push(block.reasoning);
      } else if (isThinkingContentBlock(block)) {
        reasoningParts.push(block.thinking);
      }
    }
    if (reasoningParts.length > 0) {
      return reasoningParts.join('');
    }
  }

  // Check additional_kwargs.reasoning.summary (GPT-5 streaming format)
  // This contains DELTA content during streaming, not accumulated content
  // Format can be either { type: "summary_text", text: "..." } or just { text: "..." }
  const additionalKwargs = (
    kwargs as { additional_kwargs?: { reasoning?: { summary?: unknown[] } } }
  ).additional_kwargs;
  if (
    additionalKwargs?.reasoning &&
    Array.isArray(additionalKwargs.reasoning.summary)
  ) {
    const reasoningParts: string[] = [];
    for (const summaryItem of additionalKwargs.reasoning.summary) {
      if (
        typeof summaryItem === 'object' &&
        summaryItem !== null &&
        'text' in summaryItem &&
        typeof summaryItem.text === 'string'
      ) {
        reasoningParts.push((summaryItem as { text: string }).text);
      }
    }
    if (reasoningParts.length > 0) {
      return reasoningParts.join('');
    }
  }
}

/**
 * Extracts reasoning content from a values event message.
 * This checks response_metadata.output which contains the full accumulated reasoning.
 *
 * @param msg - The message to extract reasoning from.
 * @returns The reasoning text if found, undefined otherwise.
 */
export function extractReasoningFromValuesMessage(
  msg: unknown,
): string | undefined {
  if (msg == null || typeof msg !== 'object') return undefined;

  // For serialized LangChain messages, the data is in kwargs
  const msgObj = msg as Record<string, unknown>;
  const kwargs =
    msgObj.kwargs && typeof msgObj.kwargs === 'object'
      ? (msgObj.kwargs as Record<string, unknown>)
      : msgObj;

  // Check response_metadata.output (GPT-5 final style) - for values events
  const responseMetadata = (
    kwargs as { response_metadata?: { output?: unknown[] } }
  ).response_metadata;
  if (responseMetadata && Array.isArray(responseMetadata.output)) {
    const reasoningParts: string[] = [];
    for (const item of responseMetadata.output) {
      if (isGPT5ReasoningOutput(item)) {
        // Extract text from summary array - handles both { type: "summary_text", text } and { text } formats
        for (const summaryItem of item.summary) {
          if (typeof summaryItem === 'object' && summaryItem !== null) {
            const text = (summaryItem as { text?: string }).text;
            if (typeof text === 'string' && text) {
              reasoningParts.push(text);
            }
          }
        }
      }
    }
    if (reasoningParts.length > 0) {
      return reasoningParts.join('');
    }
  }

  // Also check additional_kwargs.reasoning.summary as fallback
  const additionalKwargs = (
    kwargs as { additional_kwargs?: { reasoning?: { summary?: unknown[] } } }
  ).additional_kwargs;
  if (
    additionalKwargs?.reasoning &&
    Array.isArray(additionalKwargs.reasoning.summary)
  ) {
    const reasoningParts: string[] = [];
    for (const summaryItem of additionalKwargs.reasoning.summary) {
      if (
        typeof summaryItem === 'object' &&
        summaryItem !== null &&
        'text' in summaryItem &&
        typeof summaryItem.text === 'string'
      ) {
        reasoningParts.push((summaryItem as { text: string }).text);
      }
    }
    if (reasoningParts.length > 0) {
      return reasoningParts.join('');
    }
  }
}

export function isCitationContentBlock(
  obj: unknown,
): obj is ContentBlock.Citation {
  return (
    obj != null &&
    typeof obj === 'object' &&
    'type' in obj &&
    obj.type === 'citation'
  );
}

/**
 * LangChain Core standardizes citations as `{ type: 'citation', ... }` entries in
 * the `annotations` array of a text content block. The text extractors elsewhere
 * in this file only read the `text` field, so without this the citations would be
 * dropped instead of surfaced as AI SDK source parts.
 *
 * Handles both class instances and serialized LangChain message objects.
 */
export function extractCitationsFromContentBlocks(
  msg: unknown,
): NormalizedCitation[] {
  if (msg == null || typeof msg !== 'object') return [];

  const msgObj = msg as Record<string, unknown>;
  const kwargs =
    msgObj.kwargs && typeof msgObj.kwargs === 'object'
      ? (msgObj.kwargs as Record<string, unknown>)
      : msgObj;

  // `contentBlocks` is the normalized view derived from `content`; reading both
  // would double-count annotations, so prefer it and only fall back to `content`.
  const contentBlocks = kwargs.contentBlocks;
  const content = kwargs.content;
  const blockSources: unknown[] = Array.isArray(contentBlocks)
    ? contentBlocks
    : Array.isArray(content)
      ? content
      : [];

  const citations: NormalizedCitation[] = [];

  for (const block of blockSources) {
    if (block == null || typeof block !== 'object') continue;

    const annotations = (block as { annotations?: unknown }).annotations;
    if (!Array.isArray(annotations)) continue;

    for (const annotation of annotations) {
      if (!isCitationContentBlock(annotation)) continue;

      citations.push({
        url: annotation.url,
        title: annotation.title,
        source: annotation.source,
        citedText: annotation.citedText,
        startIndex: annotation.startIndex,
        endIndex: annotation.endIndex,
      });
    }
  }

  return citations;
}

function buildSourceProviderMetadata(
  citation: NormalizedCitation,
): ProviderMetadata | undefined {
  const langchain: Record<string, JSONValue> = {};

  if (typeof citation.citedText === 'string') {
    langchain.citedText = citation.citedText;
  }
  if (typeof citation.startIndex === 'number') {
    langchain.startIndex = citation.startIndex;
  }
  if (typeof citation.endIndex === 'number') {
    langchain.endIndex = citation.endIndex;
  }
  if (typeof citation.source === 'string') {
    langchain.source = citation.source;
  }

  if (Object.keys(langchain).length === 0) {
    return undefined;
  }

  return { langchain };
}

/**
 * Emits AI SDK source chunks (`source-url` / `source-document`) for the given
 * citations.
 *
 * Citations with a `url` become `source-url` parts keyed by that url; the rest
 * become `source-document` parts. Citation metadata that the source parts cannot
 * represent natively (`citedText`, `startIndex`, `endIndex`, `source`) is preserved
 * under `providerMetadata.langchain`.
 *
 * `emittedSourceIds` dedupes across the LangGraph messages and values events, which
 * can each surface the same citation. URL-less citations are keyed by their content
 * rather than position, so a differing citation subset/order between those two events
 * does not cause an id collision.
 */
export function emitSourceChunks(
  citations: NormalizedCitation[],
  messageId: string,
  emittedSourceIds: Set<string>,
  controller: ReadableStreamDefaultController<UIMessageChunk>,
): void {
  for (const citation of citations) {
    if (citation.url) {
      if (emittedSourceIds.has(citation.url)) continue;
      emittedSourceIds.add(citation.url);

      const providerMetadata = buildSourceProviderMetadata(citation);
      controller.enqueue({
        type: 'source-url',
        sourceId: citation.url,
        url: citation.url,
        ...(citation.title ? { title: citation.title } : {}),
        ...(providerMetadata ? { providerMetadata } : {}),
      });
      continue;
    }

    // A citation with no url and no human-readable label carries no information a
    // UI could render, so skip it rather than emit a placeholder source.
    const title = citation.title ?? citation.source;
    if (!title) continue;

    const sourceId = `${messageId}:${title}:${citation.citedText ?? ''}:${citation.startIndex ?? ''}:${citation.endIndex ?? ''}`;
    if (emittedSourceIds.has(sourceId)) continue;
    emittedSourceIds.add(sourceId);

    const providerMetadata = buildSourceProviderMetadata(citation);
    controller.enqueue({
      type: 'source-document',
      sourceId,
      mediaType: 'text/plain',
      title,
      ...(providerMetadata ? { providerMetadata } : {}),
    });
  }
}

/**
 * Checks if an object is an image generation output
 *
 * @param obj - The object to check.
 * @returns True if the object is an image generation output, false otherwise.
 */
export function isImageGenerationOutput(
  obj: unknown,
): obj is ImageGenerationOutput {
  return (
    obj != null &&
    typeof obj === 'object' &&
    'type' in obj &&
    (obj as { type: string }).type === 'image_generation_call'
  );
}

/**
 * Extracts image generation outputs from `additional_kwargs`
 *
 * @param additionalKwargs - The additional kwargs to extract the image generation outputs from.
 * @returns The image generation outputs.
 */
export function extractImageOutputs(
  additionalKwargs: Record<string, unknown> | undefined,
): ImageGenerationOutput[] {
  if (!additionalKwargs) return [];

  const toolOutputs = additionalKwargs.tool_outputs;
  if (!Array.isArray(toolOutputs)) return [];

  return toolOutputs.filter(isImageGenerationOutput);
}

function formatToolError(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;

  try {
    const serialized = JSON.stringify(error);
    return serialized ?? String(error);
  } catch {
    return String(error);
  }
}

/**
 * Returns per-message bookkeeping, creating it on first use.
 * Map keys keep remote-controlled message IDs like "__proto__" from touching Object.prototype.
 */
function getOrCreateMessageSeen(
  messageSeen: LangGraphEventState['messageSeen'],
  msgId: string,
): LangGraphMessageSeen {
  let seen = messageSeen.get(msgId);
  if (!seen) {
    seen = {};
    messageSeen.set(msgId, seen);
  }
  return seen;
}

/**
 * Returns the per-index tool call metadata for a message, creating it on first use.
 * Later streamed chunks use this to recover tool call IDs/names from earlier chunks.
 */
function getOrCreateToolCallInfoByIndex(
  toolCallInfoByIndex: LangGraphEventState['toolCallInfoByIndex'],
  msgId: string,
): Map<number, { id: string; name: string }> {
  let toolCallInfo = toolCallInfoByIndex.get(msgId);
  if (!toolCallInfo) {
    toolCallInfo = new Map();
    toolCallInfoByIndex.set(msgId, toolCallInfo);
  }
  return toolCallInfo;
}

/**
 * Normalizes legacy tuples without a namespace and explicit empty root
 * namespaces to the same key.
 */
function getLangGraphNamespaceKey(namespace: string[] | undefined): string {
  return JSON.stringify(namespace ?? []);
}

function getOrCreateNamespaceSet(
  setsByNamespace: Map<string, Set<string>>,
  namespace: string,
): Set<string> {
  let values = setsByNamespace.get(namespace);
  if (!values) {
    values = new Set();
    setsByNamespace.set(namespace, values);
  }
  return values;
}

function hasEmittedToolCallInCurrentStep(
  state: LangGraphEventState,
  toolCallId: string,
  namespace: string,
): boolean {
  return !state.currentStepsByNamespace.has(namespace)
    ? state.emittedToolCalls.has(toolCallId)
    : state.emittedToolCallsInCurrentStepByNamespace
        .get(namespace)
        ?.has(toolCallId) === true;
}

function markToolCallEmitted(
  state: LangGraphEventState,
  toolCallId: string,
  namespace: string,
): void {
  state.emittedToolCalls.add(toolCallId);
  if (state.currentStepsByNamespace.has(namespace)) {
    getOrCreateNamespaceSet(
      state.emittedToolCallsInCurrentStepByNamespace,
      namespace,
    ).add(toolCallId);
  }
}

function markToolCallStarted(
  state: LangGraphEventState,
  toolCallId: string,
  namespace: string,
): void {
  markToolCallEmitted(state, toolCallId, namespace);
  getOrCreateNamespaceSet(state.unfinishedToolCallsByNamespace, namespace).add(
    toolCallId,
  );
}

function hasUnfinishedToolCall(
  state: LangGraphEventState,
  toolCallId: string,
  namespace: string,
): boolean {
  return (
    state.unfinishedToolCallsByNamespace.get(namespace)?.has(toolCallId) ===
    true
  );
}

function hasEmittedToolInputInCurrentStep(
  state: LangGraphEventState,
  toolCallId: string,
  namespace: string,
): boolean {
  return !state.currentStepsByNamespace.has(namespace)
    ? state.emittedToolInputs.has(toolCallId)
    : state.emittedToolInputsInCurrentStepByNamespace
        .get(namespace)
        ?.has(toolCallId) === true;
}

function markToolInputEmitted(
  state: LangGraphEventState,
  toolCallId: string,
  namespace: string,
): void {
  state.emittedToolInputs.add(toolCallId);
  if (state.currentStepsByNamespace.has(namespace)) {
    getOrCreateNamespaceSet(
      state.emittedToolInputsInCurrentStepByNamespace,
      namespace,
    ).add(toolCallId);
  }
}

function hasEmittedToolOutputInCurrentStep(
  state: LangGraphEventState,
  toolCallId: string,
  namespace: string,
): boolean {
  return !state.currentStepsByNamespace.has(namespace)
    ? state.emittedToolOutputCallIds.has(toolCallId)
    : state.emittedToolOutputsInCurrentStepByNamespace
        .get(namespace)
        ?.has(toolCallId) === true;
}

function markToolOutputEmitted(
  state: LangGraphEventState,
  toolCallId: string,
  namespace: string,
): void {
  state.emittedToolOutputCallIds.add(toolCallId);
  state.unfinishedToolCallsByNamespace.get(namespace)?.delete(toolCallId);
  if (state.currentStepsByNamespace.has(namespace)) {
    getOrCreateNamespaceSet(
      state.emittedToolOutputsInCurrentStepByNamespace,
      namespace,
    ).add(toolCallId);
  }
}

function findMessageCurrentStepNamespace(
  state: LangGraphEventState,
  messageId: string,
): string | undefined {
  for (const [
    namespace,
    messageIds,
  ] of state.messageIdsInCurrentStepByNamespace) {
    if (messageIds.has(messageId)) {
      return namespace;
    }
  }
}

/**
 * Ends and clears message state for an advancing namespace. Returns whether
 * another namespace still has active text or reasoning that would be
 * invalidated by a global finish-step chunk.
 */
function closeStepNamespaceMessages(
  state: LangGraphEventState,
  stepNamespace: string,
  controller: ReadableStreamDefaultController<UIMessageChunk>,
): boolean {
  let hasConcurrentMessageParts = false;

  for (const [id, seen] of state.messageSeen) {
    const messageNamespace = getLangGraphNamespaceKey(
      state.messageNamespaces.get(id),
    );

    if (messageNamespace !== stepNamespace) {
      if (seen.text || seen.reasoning) {
        hasConcurrentMessageParts = true;
      }
      continue;
    }

    if (seen.text) {
      controller.enqueue({ type: 'text-end', id });
    }
    if (seen.reasoning) {
      controller.enqueue({ type: 'reasoning-end', id });
    }
    state.messageSeen.delete(id);
    state.messageNamespaces.delete(id);
    state.messageConcat.delete(id);
    state.messageReasoningIds.delete(id);
  }

  return hasConcurrentMessageParts;
}

/**
 * Processes a LangGraph event and emits UI message chunks.
 *
 * @param event - The event to process.
 * @param state - The state of the LangGraph event.
 * @param controller - The controller to use to emit the UI message chunks.
 */
export function processLangGraphEvent(
  event: unknown[],
  state: LangGraphEventState,
  controller: ReadableStreamDefaultController<UIMessageChunk>,
): void {
  const {
    messageSeen,
    messageConcat,
    emittedToolCalls,
    emittedImages,
    streamedMessageIds,
    reasoningEmittedIds,
    messageReasoningIds,
    inputMessageIdsByNamespace,
    toolCallInfoByIndex,
    emittedToolCallsByKey,
  } = state;
  const [rawNamespace, type, data] = parseLangGraphEvent(event);
  const namespace =
    Array.isArray(rawNamespace) &&
    rawNamespace.every(segment => typeof segment === 'string')
      ? rawNamespace
      : undefined;
  const eventNamespace = getLangGraphNamespaceKey(namespace);
  controller = createLangGraphNamespaceController(controller, state, namespace);

  switch (type) {
    case 'custom': {
      /**
       * Extract custom event type from the data's 'type' field if present.
       * This allows users to emit custom events like:
       *   writer({ type: 'progress', value: 50 })  -> { type: 'data-progress', data: {...} }
       *   writer({ type: 'status', message: '...' }) -> { type: 'data-status', data: {...} }
       *   writer({ key: 'value' })                  -> { type: 'data-custom', data: {...} } (fallback)
       *
       * The 'id' field can be used to make parts persistent and updateable.
       * Parts with an 'id' are NOT transient (added to message.parts).
       * Parts without an 'id' are transient (only passed to onData callback).
       */
      let customTypeName = 'custom';
      let partId: string | undefined;

      if (data != null && typeof data === 'object' && !Array.isArray(data)) {
        const dataObj = data as Record<string, unknown>;
        if (typeof dataObj.type === 'string' && dataObj.type) {
          customTypeName = dataObj.type;
        }
        if (typeof dataObj.id === 'string' && dataObj.id) {
          partId = dataObj.id;
        }
      }

      controller.enqueue({
        type: `data-${customTypeName}`,
        id: partId,
        transient: partId == null,
        data,
      });
      break;
    }

    case 'messages': {
      const [rawMsg, metadata] = data as [
        BaseMessageChunk | BaseMessage | undefined,
        Record<string, unknown> | undefined,
      ];

      const msg = rawMsg;
      const msgId = getMessageId(msg);

      if (!msgId) return;

      streamedMessageIds.add(msgId);

      if (namespace !== undefined) {
        state.messageNamespaces.set(msgId, namespace);
      }

      /**
       * Each namespace has an independent LangGraph step counter. Advancing a
       * namespace starts a new reducer scope so provider-scoped tool call IDs
       * can be reused in that namespace. A finish-step chunk clears every
       * active UI text/reasoning part, so omit it when another namespace is
       * still active.
       */
      let startedUIReducerStep = false;
      const langgraphStep =
        typeof metadata?.langgraph_step === 'number'
          ? metadata.langgraph_step
          : null;
      if (langgraphStep !== null) {
        const currentStep =
          state.currentStepsByNamespace.get(eventNamespace) ?? null;
        if (currentStep === null) {
          if (state.currentStepsByNamespace.size === 0) {
            controller.enqueue({ type: 'start-step' });
            startedUIReducerStep = true;
          }
          state.currentStepsByNamespace.set(eventNamespace, langgraphStep);
          state.messageIdsInCurrentStepByNamespace.set(
            eventNamespace,
            new Set(),
          );
          state.emittedToolCallsInCurrentStepByNamespace.set(
            eventNamespace,
            new Set(),
          );
          state.emittedToolInputsInCurrentStepByNamespace.set(
            eventNamespace,
            new Set(),
          );
          state.emittedToolOutputsInCurrentStepByNamespace.set(
            eventNamespace,
            new Set(),
          );
        } else if (langgraphStep !== currentStep) {
          const hasConcurrentMessageParts = closeStepNamespaceMessages(
            state,
            eventNamespace,
            controller,
          );
          if (!hasConcurrentMessageParts) {
            controller.enqueue({ type: 'finish-step' });
          }

          /**
           * A concurrent namespace prevents finish-step because it would close
           * that namespace's active text/reasoning parts. Still emit start-step
           * so tool calls in the advancing namespace have a distinct reducer
           * scope while the concurrent message lifecycle remains active.
           */
          controller.enqueue({ type: 'start-step' });
          startedUIReducerStep = true;
          state.currentStepsByNamespace.set(eventNamespace, langgraphStep);
          state.messageIdsInCurrentStepByNamespace.set(
            eventNamespace,
            new Set(),
          );
          state.emittedToolCallsInCurrentStepByNamespace.set(
            eventNamespace,
            new Set(),
          );
          state.emittedToolInputsInCurrentStepByNamespace.set(
            eventNamespace,
            new Set(),
          );
          state.emittedToolOutputsInCurrentStepByNamespace.set(
            eventNamespace,
            new Set(),
          );
        }
      }
      if (state.currentStepsByNamespace.has(eventNamespace)) {
        getOrCreateNamespaceSet(
          state.messageIdsInCurrentStepByNamespace,
          eventNamespace,
        ).add(msgId);
      }

      /**
       * Accumulate message chunks for later reference
       * Note: Only works for actual class instances, not serialized messages
       */
      if (isAIMessageChunkInstance(msg)) {
        const existingMessage = messageConcat.get(msgId);
        if (existingMessage) {
          messageConcat.set(msgId, existingMessage.concat(msg));
        } else {
          messageConcat.set(msgId, msg);
        }
      }

      if (isAIMessageChunk(msg)) {
        const concatChunk = messageConcat.get(msgId);

        /**
         * Handle image generation outputs from additional_kwargs.tool_outputs
         * Handle both direct properties and serialized messages (kwargs)
         */
        const msgObj = msg as unknown as Record<string, unknown>;
        const dataSource =
          msgObj.type === 'constructor' &&
          msgObj.kwargs &&
          typeof msgObj.kwargs === 'object'
            ? (msgObj.kwargs as Record<string, unknown>)
            : msgObj;
        const additionalKwargs = dataSource.additional_kwargs as
          | Record<string, unknown>
          | undefined;
        const imageOutputs = extractImageOutputs(additionalKwargs);

        for (const imageOutput of imageOutputs) {
          /**
           * Only emit if we have image data and haven't emitted this image yet
           */
          if (imageOutput.result && !emittedImages.has(imageOutput.id)) {
            emittedImages.add(imageOutput.id);

            /**
             * Emit as a file part using proper AI SDK multimodal format
             */
            const mediaType = `image/${imageOutput.output_format || 'png'}`;
            controller.enqueue({
              type: 'file',
              mediaType,
              url: `data:${mediaType};base64,${imageOutput.result}`,
            });
          }
        }

        /**
         * Handle reasoning content from the streaming chunk.
         * Deltas append incrementally; a complete snapshot (e.g. OpenAI Responses
         * `response.completed` chunk) only fills in reasoning when none was streamed.
         * Track both `msgId` and any reasoning block ID (`rs_*`) only once text is
         * actually emitted, so dedup still holds if the aggregated `values` message
         * ends up with a different ID than the streamed chunks.
         */
        const chunkReasoningId = extractReasoningId(msg);
        if (chunkReasoningId) {
          if (!messageReasoningIds.has(msgId)) {
            messageReasoningIds.set(msgId, chunkReasoningId);
          }
          if (reasoningEmittedIds.has(msgId)) {
            reasoningEmittedIds.add(chunkReasoningId);
          }
        }

        const reasoning = extractChunkReasoning(msg);
        if (reasoning?.type === 'delta') {
          const seen = messageSeen.get(msgId);
          if (!seen?.reasoning) {
            controller.enqueue({ type: 'reasoning-start', id: msgId });
            getOrCreateMessageSeen(messageSeen, msgId).reasoning = true;
          }

          controller.enqueue({
            type: 'reasoning-delta',
            delta: reasoning.text,
            id: msgId,
          });
          reasoningEmittedIds.add(msgId);
          const reasoningId =
            messageReasoningIds.get(msgId) ?? chunkReasoningId;
          if (reasoningId) {
            reasoningEmittedIds.add(reasoningId);
          }
        } else if (
          reasoning?.type === 'complete' &&
          !reasoningEmittedIds.has(msgId) &&
          !(chunkReasoningId && reasoningEmittedIds.has(chunkReasoningId))
        ) {
          emitCompleteReasoning(controller, msgId, reasoning.text);
          reasoningEmittedIds.add(msgId);
          const reasoningId =
            messageReasoningIds.get(msgId) ?? chunkReasoningId;
          if (reasoningId) {
            reasoningEmittedIds.add(reasoningId);
          }
        }

        /**
         * Handle text content
         */
        const text = getMessageText(msg);
        if (text) {
          const seen = messageSeen.get(msgId);
          if (seen?.reasoning && !seen.text) {
            controller.enqueue({ type: 'reasoning-end', id: msgId });
            seen.reasoning = false;
          }

          if (!seen?.text) {
            controller.enqueue({ type: 'text-start', id: msgId });
            getOrCreateMessageSeen(messageSeen, msgId).text = true;
          }

          controller.enqueue({
            type: 'text-delta',
            delta: text,
            id: msgId,
          });
        }

        const citations = extractCitationsFromContentBlocks(msg);
        if (citations.length > 0) {
          emitSourceChunks(
            citations,
            msgId,
            state.emittedSourceIds,
            controller,
          );
        }

        /**
         * Handle tool call chunks for streaming tool calls
         * Access from dataSource to handle both direct and serialized messages
         *
         * Tool call chunks are streamed as follows:
         * 1. First chunk: has name, id, but often empty args
         * 2. Subsequent chunks: have args but NO id or name
         *
         * We store tool call info by index when we first see it, then look it up
         * for subsequent chunks that don't include the id.
         */
        const toolCallChunks = dataSource.tool_call_chunks as
          | ToolCallChunk[]
          | undefined;
        if (toolCallChunks?.length) {
          for (const toolCallChunk of toolCallChunks) {
            const toolCallIndex = toolCallChunk.index ?? 0;

            /**
             * If this chunk has an id, store it for future lookups by index
             */
            if (toolCallChunk.id) {
              getOrCreateToolCallInfoByIndex(toolCallInfoByIndex, msgId).set(
                toolCallIndex,
                {
                  id: toolCallChunk.id,
                  name:
                    toolCallChunk.name ||
                    concatChunk?.tool_call_chunks?.[toolCallIndex]?.name ||
                    'unknown',
                },
              );
            }

            /**
             * Get the tool call ID from the chunk, stored info, or accumulated chunks
             */
            const storedToolCallInfo = toolCallInfoByIndex
              .get(msgId)
              ?.get(toolCallIndex);
            const toolCallId =
              toolCallChunk.id ||
              storedToolCallInfo?.id ||
              concatChunk?.tool_call_chunks?.[toolCallIndex]?.id;

            /**
             * Skip if we don't have a proper tool call ID - we'll handle it in values
             */
            if (!toolCallId) {
              continue;
            }

            const toolName =
              toolCallChunk.name ||
              storedToolCallInfo?.name ||
              concatChunk?.tool_call_chunks?.[toolCallIndex]?.name ||
              'unknown';

            /**
             * Emit tool-input-start when we first see this tool call
             * (even if args is empty - the first chunk often has empty args)
             * Set dynamic: true to enable HITL approval requests
             */
            const seen = messageSeen.get(msgId);
            if (!seen?.tool?.has(toolCallId)) {
              const updatedSeen = getOrCreateMessageSeen(messageSeen, msgId);
              updatedSeen.tool ??= new Set();
              updatedSeen.tool.add(toolCallId);

              if (
                !hasEmittedToolCallInCurrentStep(
                  state,
                  toolCallId,
                  eventNamespace,
                )
              ) {
                markToolCallStarted(state, toolCallId, eventNamespace);
                controller.enqueue({
                  type: 'tool-input-start',
                  toolCallId: toolCallId,
                  toolName: toolName,
                  dynamic: true,
                });
              }
            }

            /**
             * Only emit tool-input-delta when args is non-empty
             */
            if (toolCallChunk.args) {
              controller.enqueue({
                type: 'tool-input-delta',
                toolCallId: toolCallId,
                inputTextDelta: toolCallChunk.args,
              });
            }
          }
        }
      } else if (isToolMessageType(msg)) {
        // Handle both direct properties and serialized messages (kwargs)
        const msgObj = msg as unknown as Record<string, unknown>;
        const dataSource =
          msgObj.type === 'constructor' &&
          msgObj.kwargs &&
          typeof msgObj.kwargs === 'object'
            ? (msgObj.kwargs as Record<string, unknown>)
            : msgObj;

        const toolCallId = dataSource.tool_call_id as string | undefined;
        const status = dataSource.status as string | undefined;

        if (toolCallId) {
          const wasEmittedInCurrentStep = hasEmittedToolCallInCurrentStep(
            state,
            toolCallId,
            eventNamespace,
          );
          const isDelayedOutputForPreviousLifecycle =
            !wasEmittedInCurrentStep &&
            hasUnfinishedToolCall(state, toolCallId, eventNamespace);

          if (
            !wasEmittedInCurrentStep &&
            !isDelayedOutputForPreviousLifecycle
          ) {
            /**
             * A newly observed namespace does not normally start another global
             * reducer step while another namespace is active. Reused provider
             * IDs need a distinct reducer scope, however, or the new output
             * overwrites the prior namespace's tool part.
             */
            if (
              !startedUIReducerStep &&
              state.currentStepsByNamespace.has(eventNamespace) &&
              emittedToolCalls.has(toolCallId)
            ) {
              controller.enqueue({ type: 'start-step' });
            }

            markToolCallStarted(state, toolCallId, eventNamespace);
            controller.enqueue({
              type: 'tool-input-start',
              toolCallId,
              toolName:
                typeof dataSource.name === 'string'
                  ? dataSource.name
                  : 'unknown',
              dynamic: true,
            });
          }

          state.emittedToolOutputMessageIds.add(msgId);
          markToolOutputEmitted(state, toolCallId, eventNamespace);
          if (status === 'error') {
            // Tool execution failed
            controller.enqueue({
              type: 'tool-output-error',
              toolCallId,
              errorText:
                typeof dataSource.content === 'string'
                  ? dataSource.content
                  : 'Tool execution failed',
            });
          } else {
            // Tool execution succeeded
            controller.enqueue({
              type: 'tool-output-available',
              toolCallId,
              output: dataSource.content,
            });
          }
        }
      }

      return;
    }

    case 'tools': {
      if (data == null || typeof data !== 'object' || Array.isArray(data)) {
        return;
      }

      const payload = data as {
        event?: unknown;
        name?: unknown;
        input?: unknown;
        data?: unknown;
        output?: unknown;
        error?: unknown;
        toolCallId?: unknown;
      };
      const toolCallId =
        typeof payload.toolCallId === 'string' ? payload.toolCallId : undefined;
      const toolName =
        typeof payload.name === 'string' ? payload.name : 'unknown';

      if (!toolCallId) return;

      const ensureToolInputLifecycle = ({
        allowPreviousStep,
      }: {
        allowPreviousStep: boolean;
      }) => {
        if (
          !hasEmittedToolCallInCurrentStep(state, toolCallId, eventNamespace)
        ) {
          if (
            allowPreviousStep &&
            hasUnfinishedToolCall(state, toolCallId, eventNamespace)
          ) {
            return;
          }

          markToolCallStarted(state, toolCallId, eventNamespace);
          controller.enqueue({
            type: 'tool-input-start',
            toolCallId,
            toolName,
            dynamic: true,
          });
        }

        if (
          !hasEmittedToolInputInCurrentStep(state, toolCallId, eventNamespace)
        ) {
          markToolInputEmitted(state, toolCallId, eventNamespace);
          controller.enqueue({
            type: 'tool-input-available',
            toolCallId,
            toolName,
            input: payload.input,
            dynamic: true,
          });
        }
      };

      switch (payload.event) {
        case 'on_tool_start': {
          const toolCallKey = `${toolName}:${JSON.stringify(payload.input)}`;
          emittedToolCallsByKey.set(toolCallKey, toolCallId);

          ensureToolInputLifecycle({ allowPreviousStep: false });
          break;
        }

        case 'on_tool_event': {
          ensureToolInputLifecycle({ allowPreviousStep: true });
          controller.enqueue({
            type: 'tool-output-available',
            toolCallId,
            output: payload.data,
            preliminary: true,
          });
          break;
        }

        case 'on_tool_end': {
          ensureToolInputLifecycle({ allowPreviousStep: true });
          markToolOutputEmitted(state, toolCallId, eventNamespace);
          controller.enqueue({
            type: 'tool-output-available',
            toolCallId,
            output: payload.output,
          });
          break;
        }

        case 'on_tool_error': {
          ensureToolInputLifecycle({ allowPreviousStep: true });
          markToolOutputEmitted(state, toolCallId, eventNamespace);
          controller.enqueue({
            type: 'tool-output-error',
            toolCallId,
            errorText: formatToolError(payload.error),
          });
          break;
        }
      }

      return;
    }

    case 'values': {
      /**
       * Finalize all pending message chunks
       */
      for (const [id, seen] of messageSeen) {
        const messageNamespace = getLangGraphNamespaceKey(
          state.messageNamespaces.get(id),
        );
        if (seen.text) controller.enqueue({ type: 'text-end', id });
        if (seen.tool) {
          for (const toolCallId of seen.tool) {
            const concatMsg = messageConcat.get(id);
            const toolCall = concatMsg?.tool_calls?.find(
              call => call.id === toolCallId,
            );

            if (toolCall) {
              markToolCallEmitted(state, toolCallId, messageNamespace);
              // Store mapping for HITL interrupt lookup
              const toolCallKey = `${toolCall.name}:${JSON.stringify(toolCall.args)}`;
              emittedToolCallsByKey.set(toolCallKey, toolCallId);
              if (
                !hasEmittedToolInputInCurrentStep(
                  state,
                  toolCallId,
                  messageNamespace,
                )
              ) {
                markToolInputEmitted(state, toolCallId, messageNamespace);
                controller.enqueue({
                  type: 'tool-input-available',
                  toolCallId,
                  toolName: toolCall.name,
                  input: toolCall.args,
                  dynamic: true,
                });
              }
            }
          }
        }

        if (seen.reasoning) {
          controller.enqueue({ type: 'reasoning-end', id });
        }

        messageSeen.delete(id);
        state.messageNamespaces.delete(id);
        messageConcat.delete(id);
        messageReasoningIds.delete(id);
      }

      /**
       * Record the first `values` snapshot for this namespace as its input /
       * checkpoint state before any node runs. Do this even when `messages` is
       * omitted (e.g. a custom Annotation state whose initial input has no
       * `messages` channel yet), ignoring payloads that only carry `__interrupt__`.
       */
      let inputMessageIds = inputMessageIdsByNamespace.get(eventNamespace);
      if (
        inputMessageIds === undefined &&
        data != null &&
        typeof data === 'object' &&
        !Array.isArray(data)
      ) {
        const dataRecord = data as Record<string, unknown>;
        const dataKeys = Object.keys(dataRecord);
        const isInterruptOnly =
          dataKeys.length > 0 && dataKeys.every(k => k === '__interrupt__');

        if (!isInterruptOnly) {
          inputMessageIds = new Set<string>();
          if (Array.isArray(dataRecord.messages)) {
            for (const msg of dataRecord.messages) {
              const id = getMessageId(msg);
              if (id) {
                inputMessageIds.add(id);
              }
            }
          }
          inputMessageIdsByNamespace.set(eventNamespace, inputMessageIds);
        }
      }

      /**
       * Also check for tool calls in the final state that weren't streamed
       * This handles cases where tool calls appear directly in values without being in messages events
       */
      if (data != null && typeof data === 'object' && 'messages' in data) {
        const messages = (data as { messages?: unknown[] }).messages;
        if (Array.isArray(messages)) {
          /**
           * First pass: Collect all tool call IDs that have been responded to by
           * ToolMessages. Calls followed by another non-tool message are historical,
           * while trailing ToolMessages can be the only evidence of a completed call
           * when the node is tagged with `nostream`.
           */
          const completedToolCallIds = new Set<string>();
          const trailingToolMessages = new Map<
            string,
            {
              data: Record<string, unknown>;
              outputId: string;
            }
          >();
          let trailingToolMessageStart = messages.length;
          while (
            trailingToolMessageStart > 0 &&
            isToolMessageType(messages[trailingToolMessageStart - 1])
          ) {
            trailingToolMessageStart--;
          }

          for (const [index, msg] of messages.entries()) {
            if (!msg || typeof msg !== 'object') continue;

            if (isToolMessageType(msg)) {
              // Handle both direct properties and serialized messages (kwargs)
              const msgObj = msg as unknown as Record<string, unknown>;
              const dataSource =
                msgObj.type === 'constructor' &&
                msgObj.kwargs &&
                typeof msgObj.kwargs === 'object'
                  ? (msgObj.kwargs as Record<string, unknown>)
                  : msgObj;

              const toolCallId = dataSource.tool_call_id as string | undefined;
              if (toolCallId) {
                completedToolCallIds.add(toolCallId);
                if (index >= trailingToolMessageStart) {
                  trailingToolMessages.set(toolCallId, {
                    data: dataSource,
                    outputId: getMessageId(msg) ?? `${toolCallId}:${index}`,
                  });
                }
              }
            }
          }

          /**
           * Second pass: Process messages and emit tool events for new tool calls,
           * including calls completed by trailing ToolMessages that were not streamed.
           */
          for (const msg of messages) {
            if (!msg || typeof msg !== 'object') continue;

            // Use getMessageId to handle both class instances and serialized messages
            const msgId = getMessageId(msg);
            if (!msgId) continue;

            /**
             * Check if this is an AI message with tool calls
             */
            let toolCalls: ToolCall[] | undefined;

            /**
             * For class instances
             */
            if (AIMessageChunk.isInstance(msg) || AIMessage.isInstance(msg)) {
              toolCalls = msg.tool_calls;
            } else if (isPlainMessageObject(msg)) {
              /**
               * For plain objects from RemoteGraph API or serialized LangChain messages
               */
              const messageRecord = msg as Record<string, unknown>;

              /**
               * Determine the data source (handle both direct and serialized formats)
               */
              const isSerializedFormat =
                messageRecord.type === 'constructor' &&
                Array.isArray(messageRecord.id) &&
                (messageRecord.id.includes('AIMessageChunk') ||
                  messageRecord.id.includes('AIMessage'));
              const dataSource = isSerializedFormat
                ? (messageRecord.kwargs as Record<string, unknown>)
                : messageRecord;

              if (
                messageRecord.type === 'ai' ||
                messageRecord.type === 'AIMessageChunk' ||
                isSerializedFormat
              ) {
                /**
                 * Try tool_calls first (normalized format)
                 */
                if (Array.isArray(dataSource?.tool_calls)) {
                  toolCalls = dataSource.tool_calls;
                } else if (
                  /**
                   * Fall back to additional_kwargs.tool_calls (OpenAI format)
                   */
                  dataSource?.additional_kwargs &&
                  typeof dataSource.additional_kwargs === 'object'
                ) {
                  const additionalKwargs =
                    dataSource.additional_kwargs as Record<string, unknown>;
                  if (Array.isArray(additionalKwargs.tool_calls)) {
                    /**
                     * Convert OpenAI format to normalized format
                     */
                    toolCalls = additionalKwargs.tool_calls.map((tc, idx) => {
                      const functionData = tc.function;
                      let args: unknown;
                      try {
                        args = functionData?.arguments
                          ? secureJsonParse(functionData.arguments)
                          : {};
                      } catch {
                        args = {};
                      }
                      return {
                        id: tc.id || `call_${idx}`,
                        name: functionData?.name || 'unknown',
                        args,
                      } as ToolCall;
                    });
                  }
                }
              }
            }

            if (toolCalls && toolCalls.length > 0) {
              for (const toolCall of toolCalls) {
                const messageNamespace = findMessageCurrentStepNamespace(
                  state,
                  msgId,
                );
                const lifecycleNamespace = messageNamespace ?? eventNamespace;
                const wasObservedInCurrentStep = messageNamespace !== undefined;
                const wasToolCallEmittedInCurrentStep = toolCall.id
                  ? hasEmittedToolCallInCurrentStep(
                      state,
                      toolCall.id,
                      lifecycleNamespace,
                    )
                  : false;
                const trailingToolMessageInfo = toolCall.id
                  ? trailingToolMessages.get(toolCall.id)
                  : undefined;
                const canRecoverCompletedToolCall =
                  wasObservedInCurrentStep || wasToolCallEmittedInCurrentStep;
                /**
                 * Emit tool calls recovered from a message in the current step,
                 * even when a prior step used the same provider-scoped ID.
                 * Otherwise, preserve stream-wide suppression for historical calls
                 * while recovering completed calls observed in the current step or
                 * an earlier values snapshot before their trailing ToolMessage arrived.
                 */
                if (
                  toolCall.id &&
                  !wasToolCallEmittedInCurrentStep &&
                  (wasObservedInCurrentStep ||
                    (!emittedToolCalls.has(toolCall.id) &&
                      !completedToolCallIds.has(toolCall.id)))
                ) {
                  markToolCallStarted(state, toolCall.id, lifecycleNamespace);
                  // Store mapping for HITL interrupt lookup
                  const toolCallKey = `${toolCall.name}:${JSON.stringify(toolCall.args)}`;
                  emittedToolCallsByKey.set(toolCallKey, toolCall.id);
                  /**
                   * Emit tool-input-start first to ensure proper lifecycle.
                   * Tool calls that weren't streamed (no tool_call_chunks) need
                   * the start event before tool-input-available.
                   */
                  controller.enqueue({
                    type: 'tool-input-start',
                    toolCallId: toolCall.id,
                    toolName: toolCall.name,
                    dynamic: true,
                  });
                  markToolInputEmitted(state, toolCall.id, lifecycleNamespace);
                  controller.enqueue({
                    type: 'tool-input-available',
                    toolCallId: toolCall.id,
                    toolName: toolCall.name,
                    input: toolCall.args,
                    dynamic: true,
                  });
                } else if (toolCall.id && emittedToolCalls.has(toolCall.id)) {
                  // Register key mapping for tool calls already emitted via messages mode
                  // so that __interrupt__ handling can match them by key
                  const toolCallKey = `${toolCall.name}:${JSON.stringify(toolCall.args)}`;
                  emittedToolCallsByKey.set(toolCallKey, toolCall.id);
                }

                if (
                  toolCall.id &&
                  trailingToolMessageInfo != null &&
                  !state.emittedToolOutputMessageIds.has(
                    trailingToolMessageInfo.outputId,
                  ) &&
                  !hasEmittedToolOutputInCurrentStep(
                    state,
                    toolCall.id,
                    lifecycleNamespace,
                  ) &&
                  canRecoverCompletedToolCall
                ) {
                  state.emittedToolOutputMessageIds.add(
                    trailingToolMessageInfo.outputId,
                  );
                  markToolOutputEmitted(state, toolCall.id, lifecycleNamespace);
                  const trailingToolMessage = trailingToolMessageInfo.data;
                  if (trailingToolMessage.status === 'error') {
                    controller.enqueue({
                      type: 'tool-output-error',
                      toolCallId: toolCall.id,
                      errorText:
                        typeof trailingToolMessage.content === 'string'
                          ? trailingToolMessage.content
                          : 'Tool execution failed',
                    });
                  } else {
                    controller.enqueue({
                      type: 'tool-output-available',
                      toolCallId: toolCall.id,
                      output: trailingToolMessage.content,
                    });
                  }
                }
              }
            }

            /**
             * Emit reasoning and citations only for messages produced during
             * this run (either observed streaming in `messages` or newly added
             * after the namespace's initial input snapshot).
             */
            const producedThisRun =
              streamedMessageIds.has(msgId) || !inputMessageIds?.has(msgId);
            const reasoningId = extractReasoningId(msg);

            if (
              producedThisRun &&
              !reasoningEmittedIds.has(msgId) &&
              !(reasoningId && reasoningEmittedIds.has(reasoningId))
            ) {
              const reasoning = extractReasoningFromValuesMessage(msg);
              if (reasoning) {
                emitCompleteReasoning(controller, msgId, reasoning);
                reasoningEmittedIds.add(msgId);
                if (reasoningId) {
                  reasoningEmittedIds.add(reasoningId);
                }
              }
            }

            if (producedThisRun) {
              const valuesCitations = extractCitationsFromContentBlocks(msg);
              if (valuesCitations.length > 0) {
                emitSourceChunks(
                  valuesCitations,
                  msgId,
                  state.emittedSourceIds,
                  controller,
                );
              }
            }
          }
        }
      }

      /**
       * Handle Human-in-the-Loop interrupts
       * When HITL middleware pauses execution, the interrupt data is in __interrupt__
       * Note: This is outside the 'messages' check because interrupt can come as a separate event
       */
      if (data != null && typeof data === 'object') {
        const interrupt = (data as Record<string, unknown>).__interrupt__;
        if (Array.isArray(interrupt) && interrupt.length > 0) {
          for (const interruptItem of interrupt) {
            const interruptValue = (interruptItem as { value?: unknown })
              ?.value as Record<string, unknown> | undefined;

            if (!interruptValue) continue;

            /**
             * Support both camelCase (JS SDK) and snake_case (Python SDK)
             */
            const actionRequests = (interruptValue.actionRequests ||
              interruptValue.action_requests) as
              | Array<{
                  name: string;
                  args?: Record<string, unknown>; // JS SDK uses 'args'
                  arguments?: Record<string, unknown>; // Python SDK uses 'arguments'
                  id?: string;
                }>
              | undefined;

            if (!Array.isArray(actionRequests)) continue;

            for (const actionRequest of actionRequests) {
              const toolName = actionRequest.name;
              /**
               * Support both 'args' (JS SDK) and 'arguments' (Python SDK)
               */
              const input = actionRequest.args || actionRequest.arguments;

              /**
               * Look up the original tool call ID using the name+args key
               * Fall back to action request ID or generate one if not found
               */
              const toolCallKey = `${toolName}:${JSON.stringify(input)}`;
              const toolCallId =
                emittedToolCallsByKey.get(toolCallKey) ||
                actionRequest.id ||
                `hitl-${toolName}-${Date.now()}`;

              /**
               * First emit tool-input-start then tool-input-available
               * so the UI knows what tool is being called with proper lifecycle
               */
              if (!emittedToolCalls.has(toolCallId)) {
                markToolCallStarted(state, toolCallId, eventNamespace);
                emittedToolCallsByKey.set(toolCallKey, toolCallId);
                controller.enqueue({
                  type: 'tool-input-start',
                  toolCallId,
                  toolName,
                  dynamic: true,
                });
                markToolInputEmitted(state, toolCallId, eventNamespace);
                controller.enqueue({
                  type: 'tool-input-available',
                  toolCallId,
                  toolName,
                  input,
                  dynamic: true,
                });
              }

              /**
               * Then emit tool-approval-request to mark it as awaiting approval
               */
              controller.enqueue({
                type: 'tool-approval-request',
                approvalId: toolCallId,
                toolCallId,
              });
            }
          }
        }
      }

      break;
    }
  }
}
