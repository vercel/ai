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

  return {
    options: {
      ...options,
      reasoning,
      prompt: options.prompt.map(prepareMessage),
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

  let changed = false;
  const content = message.content.map((part, index) => {
    if (part.type === 'reasoning') {
      const providerOptions = adoptOpenAIReasoningState(part.providerOptions);
      if (providerOptions == null) {
        return part;
      }
      changed = true;
      return { ...part, providerOptions };
    }

    // Meta reads assistant text without a phase as a final answer, and a model
    // can end its turn after one line of narration when its earlier narration
    // looks final. Meta's own models mark text before a tool call as commentary.
    if (
      part.type === 'text' &&
      index < lastToolCallIndex &&
      part.providerOptions?.meta?.phase == null
    ) {
      changed = true;
      return {
        ...part,
        providerOptions: {
          ...part.providerOptions,
          meta: { ...part.providerOptions?.meta, phase: 'commentary' },
        },
      };
    }

    return part;
  });

  return changed ? { ...message, content } : message;
}

/**
 * Moves Meta reasoning that was recorded under `providerOptions.openai` to
 * `providerOptions.meta`, so that existing conversations keep their reasoning.
 * Reasoning from other providers is left as is and is not sent to Meta.
 */
function adoptOpenAIReasoningState(
  providerOptions: SharedV4ProviderOptions | undefined,
): SharedV4ProviderOptions | undefined {
  const openaiOptions = providerOptions?.openai;
  const encryptedContent = openaiOptions?.reasoningEncryptedContent;

  if (
    providerOptions?.meta != null ||
    typeof encryptedContent !== 'string' ||
    !encryptedContent.startsWith(META_ENCRYPTED_REASONING_PREFIX)
  ) {
    return undefined;
  }

  return {
    ...providerOptions,
    meta: {
      reasoningEncryptedContent: encryptedContent,
      ...(typeof openaiOptions?.itemId === 'string' && {
        itemId: openaiOptions.itemId,
      }),
    },
  };
}
