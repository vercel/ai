import type {
  Experimental_OpenResponsesBareExtension,
  Experimental_OpenResponsesExtensionContentPart,
  Experimental_OpenResponsesExtensionItem,
  Experimental_OpenResponsesExtensionStreamPart,
} from '@ai-sdk/open-responses';
import type {
  JSONObject,
  JSONValue,
  LanguageModelV4ToolResultPart,
} from '@ai-sdk/provider';
import {
  generateId as defaultGenerateId,
  isRecord,
  validateTypes,
} from '@ai-sdk/provider-utils';
import { metaWebSearchArgsSchema } from './meta-tools';

function decodeWebSearchAction(rawAction: unknown): {
  action?: JSONObject;
  sources?: JSONValue;
} {
  if (!isRecord(rawAction) || typeof rawAction.type !== 'string') {
    return {};
  }

  const sources = Array.isArray(rawAction.sources)
    ? (rawAction.sources as JSONValue)
    : undefined;

  switch (rawAction.type) {
    case 'search': {
      const action: JSONObject = { type: 'search' };
      if (typeof rawAction.query === 'string') {
        action.query = rawAction.query;
      }
      if (Array.isArray(rawAction.queries)) {
        action.queries = rawAction.queries as JSONValue;
      }
      return { action, ...(sources != null && { sources }) };
    }
    case 'open_page': {
      const action: JSONObject = { type: 'openPage' };
      if (rawAction.url !== undefined) {
        action.url = rawAction.url as JSONValue;
      }
      return { action, ...(sources != null && { sources }) };
    }
    case 'find_in_page': {
      const action: JSONObject = { type: 'findInPage' };
      if (rawAction.url !== undefined) {
        action.url = rawAction.url as JSONValue;
      }
      if (rawAction.pattern !== undefined) {
        action.pattern = rawAction.pattern as JSONValue;
      }
      return { action, ...(sources != null && { sources }) };
    }
    default:
      return sources != null ? { sources } : {};
  }
}

function encodeWebSearchAction(value: unknown): JSONObject | undefined {
  if (!isRecord(value)) {
    return undefined;
  }

  const rawAction = value.action;
  if (!isRecord(rawAction) || typeof rawAction.type !== 'string') {
    return undefined;
  }

  const sources = Array.isArray(value.sources)
    ? (value.sources as JSONValue)
    : undefined;

  switch (rawAction.type) {
    case 'search': {
      const action: JSONObject = { type: 'search' };
      if (typeof rawAction.query === 'string') {
        action.query = rawAction.query;
      }
      if (Array.isArray(rawAction.queries)) {
        action.queries = rawAction.queries as JSONValue;
      }
      if (sources != null) {
        action.sources = sources;
      }
      return action;
    }
    case 'openPage': {
      const action: JSONObject = { type: 'open_page' };
      if (rawAction.url !== undefined) {
        action.url = rawAction.url as JSONValue;
      }
      if (sources != null) {
        action.sources = sources;
      }
      return action;
    }
    case 'findInPage': {
      const action: JSONObject = { type: 'find_in_page' };
      if (rawAction.url !== undefined) {
        action.url = rawAction.url as JSONValue;
      }
      if (rawAction.pattern !== undefined) {
        action.pattern = rawAction.pattern as JSONValue;
      }
      if (sources != null) {
        action.sources = sources;
      }
      return action;
    }
    default:
      return undefined;
  }
}

export function isMetaWebSearchToolResult(
  part: LanguageModelV4ToolResultPart,
): boolean {
  return (
    part.toolName === 'web_search' ||
    (part.output.type === 'json' &&
      encodeWebSearchAction(part.output.value) != null)
  );
}

export function encodeMetaWebSearchCallItem(
  part: LanguageModelV4ToolResultPart,
): Experimental_OpenResponsesExtensionItem<string> {
  const action =
    part.output.type === 'json'
      ? encodeWebSearchAction(part.output.value)
      : undefined;

  return {
    type: 'web_search_call',
    id: part.toolCallId,
    status: 'completed',
    ...(action != null && { action }),
  };
}

/**
 * Open Responses extension for Meta's built-in `web_search` tool.
 */
export const metaWebSearchExtension: Experimental_OpenResponsesBareExtension = {
  id: 'meta.web_search',
  allowBareTypes: true,
  bareToolType: 'web_search',
  bareItemTypes: ['web_search_call'],
  bareEventTypes: [
    'response.web_search_call.in_progress',
    'response.web_search_call.searching',
    'response.web_search_call.completed',
  ],

  async encodeTool({ args }) {
    const validated = await validateTypes({
      value: args,
      schema: metaWebSearchArgsSchema,
    });

    const encoded: JSONObject = {};
    if (validated.searchContextSize != null) {
      encoded.search_context_size = validated.searchContextSize;
    }
    if (validated.userLocation != null) {
      encoded.user_location = validated.userLocation;
    }
    return encoded;
  },

  decodeItem({
    item,
    toolName,
    generateId,
  }): Experimental_OpenResponsesExtensionContentPart[] {
    const resolvedToolName = toolName ?? 'web_search';
    const nextId = generateId ?? defaultGenerateId;
    const { action, sources } = decodeWebSearchAction(item.action);
    const result: JSONObject = {
      ...(action != null && { action }),
      ...(sources != null && { sources }),
    };

    const parts: Experimental_OpenResponsesExtensionContentPart[] = [
      {
        type: 'tool-call',
        toolCallId: item.id,
        toolName: resolvedToolName,
        input: '{}',
        providerExecuted: true,
      },
      {
        type: 'tool-result',
        toolCallId: item.id,
        toolName: resolvedToolName,
        result,
      },
    ];

    if (Array.isArray(sources)) {
      for (const source of sources) {
        if (
          isRecord(source) &&
          source.type === 'url' &&
          typeof source.url === 'string'
        ) {
          parts.push({
            type: 'source',
            sourceType: 'url',
            id: nextId(),
            url: source.url,
          });
        }
      }
    }

    return parts;
  },

  decodeEvent({
    event,
    state,
    toolName,
  }): Experimental_OpenResponsesExtensionStreamPart[] {
    const itemId =
      typeof event.item_id === 'string' ? event.item_id : undefined;
    if (itemId == null) {
      return [];
    }

    const startedKey = 'meta.web_search.startedItemIds';
    let startedItemIds = state.get(startedKey) as Set<string> | undefined;
    if (startedItemIds == null) {
      startedItemIds = new Set<string>();
      state.set(startedKey, startedItemIds);
    }

    if (startedItemIds.has(itemId)) {
      return [];
    }

    startedItemIds.add(itemId);
    const resolvedToolName = toolName ?? 'web_search';

    return [
      {
        type: 'tool-input-start',
        id: itemId,
        toolName: resolvedToolName,
        providerExecuted: true,
      },
      {
        type: 'tool-input-end',
        id: itemId,
      },
    ];
  },

  encodeInputItem({ part }) {
    // Paired manual history contains a `tool-call` followed by a `tool-result`.
    // Skip the `tool-call` and emit the combined `web_search_call` item from
    // `tool-result`.
    if (part.type === 'tool-call') {
      return [];
    }

    return encodeMetaWebSearchCallItem(part);
  },
};
