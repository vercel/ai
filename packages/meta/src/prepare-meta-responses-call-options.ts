import type {
  JSONObject,
  LanguageModelV4CallOptions,
  LanguageModelV4Message,
  SharedV4ProviderOptions,
  SharedV4Warning,
} from '@ai-sdk/provider';
import { mapReasoningToProviderEffort } from '@ai-sdk/provider-utils';
import { getMetaLanguageModelEntry } from './meta-model-catalog';
import {
  encodeMetaWebSearchCallItem,
  isMetaWebSearchToolResult,
} from './meta-web-search-extension';

/**
 * Fixed header of the encrypted reasoning that Meta models return. It
 * identifies Meta reasoning that was recorded under `providerOptions.openai`,
 * which is where it lived while Meta was used through `@ai-sdk/openai`.
 */
const META_ENCRYPTED_REASONING_PREFIX = 'Q-PaDg';

/**
 * Adapts call options to the parts of Meta's Responses API that differ from
 * the Open Responses defaults, before they reach the Open Responses model.
 */
export function prepareMetaResponsesCallOptions({
  modelId,
  options,
}: {
  modelId: string;
  options: LanguageModelV4CallOptions;
}): {
  options: LanguageModelV4CallOptions;
  warnings: SharedV4Warning[];
} {
  const warnings: SharedV4Warning[] = [];

  // Normalize `providerOptions.openai` fallback into `providerOptions.meta`
  // so existing callers migrating from `@ai-sdk/openai` continue to work.
  const sourceOptions =
    options.providerOptions?.meta ?? options.providerOptions?.openai;
  const requestOptions: JSONObject = {
    ...sourceOptions,
  };

  // Strip `null` on formerly-nullable options (preserving `reasoningSummary: null`,
  // which explicitly disables summaries) so `@ai-sdk/open-responses` `.optional()`
  // schemas accept them and defaults such as `systemMessageMode` apply consistently.
  for (const [key, value] of Object.entries(requestOptions)) {
    if (value === null && key !== 'reasoningSummary') {
      delete requestOptions[key];
    }
  }

  let reasoning = options.reasoning;

  if (requestOptions.reasoningEffort === 'none') {
    // Meta rejects `none`. Omitting the effort would use the model default
    // of `high` or `max`, so `minimal` is the closest that Meta accepts.
    requestOptions.reasoningEffort = 'minimal';
    warnings.push({
      type: 'compatibility',
      feature: 'reasoningEffort',
      details:
        'reasoningEffort "none" is not supported by Meta models. mapped to effort "minimal".',
    });
  } else if (requestOptions.reasoningEffort == null) {
    const mappedEffort = mapReasoningToProviderEffort({
      reasoning,
      effortMap: Object.fromEntries(
        getMetaLanguageModelEntry(
          modelId,
        ).capabilities.language.reasoning.efforts.map(effort => [
          effort,
          effort,
        ]),
      ),
      warnings,
    });
    if (mappedEffort != null) {
      requestOptions.reasoningEffort = mappedEffort;
      reasoning = undefined;
    }
  }

  // Meta returns reasoning text only as a summary, and only on request.
  if (requestOptions.reasoningSummary === undefined) {
    requestOptions.reasoningSummary = 'detailed';
  }

  // Default system messages to `developer` role items in `input`.
  if (requestOptions.systemMessageMode === undefined) {
    requestOptions.systemMessageMode = 'developer';
  }

  // Meta recommends replaying encrypted reasoning without storing responses.
  // Server-managed history needs stored responses, so it keeps Meta's default.
  if (
    requestOptions.store === undefined &&
    requestOptions.previousResponseId == null
  ) {
    requestOptions.store = false;
  }

  // Automatically request encrypted reasoning when `store: false` unless
  // continuing from `previousResponseId` (Meta rejects the combination).
  if (
    requestOptions.store === false &&
    requestOptions.previousResponseId == null
  ) {
    const existingInclude = Array.isArray(requestOptions.include)
      ? requestOptions.include.filter(
          (item): item is string => typeof item === 'string',
        )
      : [];
    if (!existingInclude.includes('reasoning.encrypted_content')) {
      requestOptions.include = [
        ...existingInclude,
        'reasoning.encrypted_content',
      ];
    }
  }

  const prompt = options.prompt.map(message =>
    prepareMessage(message, warnings),
  );

  return {
    options: {
      ...options,
      reasoning,
      prompt,
      providerOptions: {
        ...options.providerOptions,
        meta: requestOptions,
      },
    },
    warnings,
  };
}

function prepareMessage(
  message: LanguageModelV4Message,
  warnings: SharedV4Warning[],
): LanguageModelV4Message {
  if (message.role !== 'assistant') {
    return message;
  }

  const lastToolCallIndex = message.content.findLastIndex(
    part => part.type === 'tool-call',
  );
  const metaReasoningItemIds = getMetaReasoningItemIds(message);

  // Legacy web_search history (saved before migrating to Open Responses) has
  // provider-executed `tool-call` / `tool-result` pairs (under `web_search` or
  // a caller alias like `search`) without an `openResponsesExtension` replay
  // carrier. Attach the carrier so they replay as `web_search_call` items even
  // when `tools` is omitted on a follow-up request.
  const legacyWebSearchResultIds = new Set<string>();
  for (const part of message.content) {
    if (
      part.type === 'tool-result' &&
      part.providerOptions?.meta?.openResponsesExtension == null &&
      isMetaWebSearchToolResult(part)
    ) {
      legacyWebSearchResultIds.add(part.toolCallId);
    }
  }

  let changed = false;
  const content: typeof message.content = [];

  for (let index = 0; index < message.content.length; index++) {
    const part = message.content[index];

    if (
      part.type === 'tool-call' &&
      part.providerExecuted === true &&
      part.providerOptions?.meta?.openResponsesExtension == null &&
      legacyWebSearchResultIds.has(part.toolCallId)
    ) {
      changed = true;
      content.push({
        ...part,
        providerOptions: {
          ...part.providerOptions,
          meta: {
            ...part.providerOptions?.meta,
            openResponsesExtension: {
              id: 'meta.web_search',
              itemId: part.toolCallId,
            },
          },
        },
      });
      continue;
    }

    if (
      part.type === 'tool-result' &&
      part.providerOptions?.meta?.openResponsesExtension == null &&
      legacyWebSearchResultIds.has(part.toolCallId)
    ) {
      changed = true;
      content.push({
        ...part,
        providerOptions: {
          ...part.providerOptions,
          meta: {
            ...part.providerOptions?.meta,
            openResponsesExtension: {
              id: 'meta.web_search',
              itemId: part.toolCallId,
              item: encodeMetaWebSearchCallItem(part),
            },
          },
        },
      });
      continue;
    }

    if (part.type === 'reasoning') {
      const prepared = prepareReasoningPart({
        part,
        metaReasoningItemIds,
      });
      if (prepared == null) {
        changed = true;
        warnings.push({
          type: 'other',
          message:
            'Skipping reasoning part without Meta encrypted reasoning content.',
        });
        continue;
      }
      if (prepared !== part) {
        changed = true;
      }
      content.push(prepared);
      continue;
    }

    if (part.type === 'text' && part.providerOptions?.meta?.phase == null) {
      const phase =
        getOpenAIPhase(part.providerOptions) ??
        // Meta reads assistant text without a phase as a final answer, and a
        // model can end its turn after one line of narration when its earlier
        // narration looks final. Meta's own models mark text before a tool
        // call as commentary.
        (index < lastToolCallIndex ? 'commentary' : undefined);

      if (phase != null) {
        changed = true;
        content.push({
          ...part,
          providerOptions: {
            ...part.providerOptions,
            meta: { ...part.providerOptions?.meta, phase },
          },
        });
        continue;
      }
    }

    content.push(part);
  }

  return changed ? { ...message, content } : message;
}

/**
 * Returns the phase that was recorded under `providerOptions.openai`, which is
 * where it lived while Meta was used through `@ai-sdk/openai`. Options under
 * `meta` take its place as a whole.
 */
function getOpenAIPhase(
  providerOptions: SharedV4ProviderOptions | undefined,
): 'commentary' | 'final_answer' | undefined {
  const phase = providerOptions?.openai?.phase;

  return providerOptions?.meta == null &&
    (phase === 'commentary' || phase === 'final_answer')
    ? phase
    : undefined;
}

function isMetaEncryptedReasoning(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.startsWith(META_ENCRYPTED_REASONING_PREFIX)
  );
}

/**
 * Returns the IDs of reasoning items in this assistant message that carry
 * encrypted Meta reasoning (under either `providerOptions.meta` or
 * `providerOptions.openai`). A streamed reasoning item with several summary
 * parts has one reasoning part per summary, and only the last one carries the
 * encrypted content.
 */
function getMetaReasoningItemIds(
  message: LanguageModelV4Message & { role: 'assistant' },
): Set<string> {
  const itemIds = new Set<string>();

  for (const part of message.content) {
    if (part.type !== 'reasoning') {
      continue;
    }

    const metaOptions = part.providerOptions?.meta;
    if (metaOptions != null) {
      if (
        typeof metaOptions.itemId === 'string' &&
        typeof metaOptions.reasoningEncryptedContent === 'string'
      ) {
        itemIds.add(metaOptions.itemId);
      }
      continue;
    }

    const openaiOptions = part.providerOptions?.openai;
    if (
      typeof openaiOptions?.itemId === 'string' &&
      isMetaEncryptedReasoning(openaiOptions.reasoningEncryptedContent)
    ) {
      itemIds.add(openaiOptions.itemId);
    }
  }

  return itemIds;
}

function prepareReasoningPart({
  part,
  metaReasoningItemIds,
}: {
  part: Extract<
    (LanguageModelV4Message & { role: 'assistant' })['content'][number],
    { type: 'reasoning' }
  >;
  metaReasoningItemIds: Set<string>;
}): typeof part | undefined {
  const providerOptions =
    part.providerOptions?.meta != null
      ? part.providerOptions
      : adoptOpenAIReasoningState({
          providerOptions: part.providerOptions,
          metaReasoningItemIds,
        });

  const metaOptions = providerOptions?.meta;
  if (metaOptions == null) {
    return undefined;
  }

  const hasEncrypted =
    typeof metaOptions.reasoningEncryptedContent === 'string';
  const itemId =
    typeof metaOptions.itemId === 'string' ? metaOptions.itemId : undefined;
  if (!hasEncrypted && (itemId == null || !metaReasoningItemIds.has(itemId))) {
    return undefined;
  }

  // Meta reasoning items carry summary text and encrypted content, never raw
  // `reasoning_text` content. Ensure `reasoningSummary` and `reasoningContent: null`
  // are present so `convertToOpenResponsesInput` does not emit `reasoning_text`.
  const needsSummaryNormalization =
    !('reasoningContent' in metaOptions) ||
    (metaOptions.reasoningSummary == null && part.text.length > 0);

  if (!needsSummaryNormalization) {
    return providerOptions === part.providerOptions
      ? part
      : { ...part, providerOptions };
  }

  return {
    ...part,
    providerOptions: {
      ...providerOptions,
      meta: {
        ...metaOptions,
        reasoningContent: null,
        ...(metaOptions.reasoningSummary == null &&
          part.text.length > 0 && {
            reasoningSummary: [{ type: 'summary_text', text: part.text }],
          }),
      },
    },
  };
}

/**
 * Moves Meta reasoning that was recorded under `providerOptions.openai` to
 * `providerOptions.meta`, so that existing conversations keep their reasoning.
 * Reasoning from other providers is skipped.
 */
function adoptOpenAIReasoningState({
  providerOptions,
  metaReasoningItemIds,
}: {
  providerOptions: SharedV4ProviderOptions | undefined;
  metaReasoningItemIds: Set<string>;
}): SharedV4ProviderOptions | undefined {
  if (providerOptions?.meta != null) {
    return undefined;
  }

  const openaiOptions = providerOptions?.openai;
  const encryptedContent = openaiOptions?.reasoningEncryptedContent;
  const itemId =
    typeof openaiOptions?.itemId === 'string'
      ? openaiOptions.itemId
      : undefined;

  if (isMetaEncryptedReasoning(encryptedContent)) {
    return {
      ...providerOptions,
      meta: {
        reasoningEncryptedContent: encryptedContent,
        ...(itemId != null && { itemId }),
      },
    };
  }

  // an earlier summary part of a reasoning item that Meta encrypted:
  if (
    encryptedContent == null &&
    itemId != null &&
    metaReasoningItemIds.has(itemId)
  ) {
    return { ...providerOptions, meta: { itemId } };
  }

  return undefined;
}
