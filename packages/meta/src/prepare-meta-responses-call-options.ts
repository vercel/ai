import type {
  JSONObject,
  LanguageModelV4CallOptions,
  LanguageModelV4Message,
  SharedV4ProviderOptions,
  SharedV4Warning,
} from '@ai-sdk/provider';
import { mapReasoningToProviderEffort } from '@ai-sdk/provider-utils';
import { getMetaLanguageModelEntry } from './meta-model-catalog';

/**
 * Fixed header of the encrypted reasoning that Meta models return. It
 * identifies Meta reasoning that was recorded under `providerOptions.openai`,
 * which is where it lived while Meta was used through `@ai-sdk/openai`.
 */
const META_ENCRYPTED_REASONING_PREFIX = 'Q-PaDg';

/**
 * Adapts call options to the parts of Meta's Responses API that differ from
 * the OpenAI Responses API, before they reach the OpenAI Responses model.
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

  // The OpenAI Responses model reads the request options from `meta` and
  // falls back to `openai`, so the defaults go into the one it will read.
  const namespace =
    options.providerOptions?.meta == null &&
    options.providerOptions?.openai != null
      ? 'openai'
      : 'meta';
  const requestOptions: JSONObject = {
    ...options.providerOptions?.[namespace],
  };

  let reasoning = options.reasoning;

  // Meta models are reasoning models, which the OpenAI Responses model cannot
  // tell from their IDs. Without this it would drop the reasoning options.
  requestOptions.forceReasoning ??= true;

  if (requestOptions.forceReasoning === true) {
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
      reasoning =
        mapReasoningToProviderEffort({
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
        }) ?? reasoning;
    }

    // Meta returns reasoning text only as a summary, and only on request.
    if (requestOptions.reasoningSummary === undefined) {
      requestOptions.reasoningSummary = 'detailed';
    }
  }

  // Meta recommends replaying encrypted reasoning without storing responses.
  // Server-managed history needs stored responses, so it keeps Meta's default.
  if (
    requestOptions.store === undefined &&
    requestOptions.previousResponseId == null
  ) {
    requestOptions.store = false;
  }

  const prompt = options.prompt.map(prepareMessage);

  // With stored responses, the OpenAI Responses model refers to earlier
  // assistant text and reasoning by item ID. Meta accepts item references but
  // does not resolve them, so their content would be lost without notice.
  if (
    requestOptions.store === true &&
    requestOptions.previousResponseId == null &&
    prompt.some(hasStoredAssistantItems)
  ) {
    warnings.push({
      type: 'other',
      message:
        'store: true sends earlier assistant text and reasoning as item references, which the Meta API does not resolve, so the model does not see them. ' +
        'Leave store at its default of false, or continue from the stored response with previousResponseId.',
    });
  }

  return {
    options: {
      ...options,
      reasoning,
      prompt,
      providerOptions: {
        ...options.providerOptions,
        [namespace]: requestOptions,
      },
    },
    warnings,
  };
}

function prepareMessage(
  message: LanguageModelV4Message,
): LanguageModelV4Message {
  if (message.role !== 'assistant') {
    return message;
  }

  const lastToolCallIndex = message.content.findLastIndex(
    part => part.type === 'tool-call',
  );
  const metaReasoningItemIds = getMetaReasoningItemIds(message);

  let changed = false;
  const content = message.content.map((part, index) => {
    if (part.type === 'reasoning') {
      const providerOptions = adoptOpenAIReasoningState({
        providerOptions: part.providerOptions,
        metaReasoningItemIds,
      });
      if (providerOptions == null) {
        return part;
      }
      changed = true;
      return { ...part, providerOptions };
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
        return {
          ...part,
          providerOptions: {
            ...part.providerOptions,
            meta: { ...part.providerOptions?.meta, phase },
          },
        };
      }
    }

    return part;
  });

  return changed ? { ...message, content } : message;
}

function hasStoredAssistantItems(message: LanguageModelV4Message): boolean {
  return (
    message.role === 'assistant' &&
    message.content.some(
      part =>
        (part.type === 'text' || part.type === 'reasoning') &&
        typeof part.providerOptions?.meta?.itemId === 'string',
    )
  );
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
 * Returns the IDs of the reasoning items under `providerOptions.openai` that
 * Meta encrypted. A streamed reasoning item with several summary parts has one
 * reasoning part per summary, and only the last one carries the encrypted
 * content.
 */
function getMetaReasoningItemIds(
  message: LanguageModelV4Message & { role: 'assistant' },
): Set<string> {
  const itemIds = new Set<string>();

  for (const part of message.content) {
    const openaiOptions = part.providerOptions?.openai;

    if (
      part.type === 'reasoning' &&
      part.providerOptions?.meta == null &&
      typeof openaiOptions?.itemId === 'string' &&
      isMetaEncryptedReasoning(openaiOptions.reasoningEncryptedContent)
    ) {
      itemIds.add(openaiOptions.itemId);
    }
  }

  return itemIds;
}

/**
 * Moves Meta reasoning that was recorded under `providerOptions.openai` to
 * `providerOptions.meta`, so that existing conversations keep their reasoning.
 * Reasoning from other providers is left as is and is not sent to Meta.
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
