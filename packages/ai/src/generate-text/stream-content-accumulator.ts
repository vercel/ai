import type {
  LanguageModelV4Content,
  LanguageModelV4StreamPart,
} from '@ai-sdk/provider';
import type { ToolSet } from '@ai-sdk/provider-utils';
import type { Citation } from '../types/citation';
import type { ProviderMetadata } from '../types/provider-metadata';
import type { ContentPart } from './content-part';
import type { TextStreamPart } from './stream-text-result';

type TextContentPart = {
  type: 'text';
  text: string;
  citations?: Array<Citation>;
  providerMetadata?: ProviderMetadata;
};

type ReasoningContentPart = {
  type: 'reasoning';
  text: string;
  providerMetadata?: ProviderMetadata;
};

type TextOrReasoningStreamPart =
  | {
      type: 'text-start';
      id: string;
      providerMetadata?: ProviderMetadata;
    }
  | {
      type: 'text-delta';
      id: string;
      text: string;
      providerMetadata?: ProviderMetadata;
    }
  | {
      type: 'text-end';
      id: string;
      citations?: Array<Citation>;
      providerMetadata?: ProviderMetadata;
    }
  | {
      type: 'reasoning-start';
      id: string;
      providerMetadata?: ProviderMetadata;
    }
  | {
      type: 'reasoning-delta';
      id: string;
      text: string;
      providerMetadata?: ProviderMetadata;
    }
  | {
      type: 'reasoning-end';
      id: string;
      providerMetadata?: ProviderMetadata;
    };

function createTextAndReasoningTracker({
  collectContent,
  strictPartLifecycle,
  includeUndefinedProviderMetadata,
  pushPart,
}: {
  collectContent: boolean;
  strictPartLifecycle: boolean;
  includeUndefinedProviderMetadata: boolean;
  pushPart: (part: TextContentPart | ReasoningContentPart) => void;
}) {
  const activeTextParts = new Map<string, TextContentPart>();
  const activeReasoningParts = new Map<string, ReasoningContentPart>();

  const createTextPart = (
    providerMetadata: ProviderMetadata | undefined,
  ): TextContentPart =>
    includeUndefinedProviderMetadata
      ? { type: 'text', text: '', providerMetadata }
      : {
          type: 'text',
          text: '',
          ...(providerMetadata != null ? { providerMetadata } : {}),
        };

  const createReasoningPart = (
    providerMetadata: ProviderMetadata | undefined,
  ): ReasoningContentPart =>
    includeUndefinedProviderMetadata
      ? { type: 'reasoning', text: '', providerMetadata }
      : {
          type: 'reasoning',
          text: '',
          ...(providerMetadata != null ? { providerMetadata } : {}),
        };

  return {
    addPart(part: TextOrReasoningStreamPart): string | undefined {
      if (!collectContent && !strictPartLifecycle) {
        return undefined;
      }

      switch (part.type) {
        case 'text-start': {
          if (!strictPartLifecycle) {
            const existing = activeTextParts.get(part.id);
            if (existing != null) {
              if (part.providerMetadata != null) {
                existing.providerMetadata = part.providerMetadata;
              }
              return undefined;
            }
          }

          const textPart = createTextPart(part.providerMetadata);
          activeTextParts.set(part.id, textPart);
          if (collectContent) pushPart(textPart);
          return undefined;
        }

        case 'text-delta': {
          let textPart = activeTextParts.get(part.id);
          if (textPart == null) {
            if (strictPartLifecycle) {
              return `text part ${part.id} not found`;
            }
            textPart = createTextPart(part.providerMetadata);
            activeTextParts.set(part.id, textPart);
            if (collectContent) pushPart(textPart);
          }

          if (collectContent) textPart.text += part.text;
          if (part.providerMetadata != null) {
            textPart.providerMetadata = part.providerMetadata;
          }
          return undefined;
        }

        case 'text-end': {
          let textPart = activeTextParts.get(part.id);
          if (textPart == null) {
            if (strictPartLifecycle) {
              return `text part ${part.id} not found`;
            }
            textPart = createTextPart(part.providerMetadata);
            if (collectContent) pushPart(textPart);
          }

          if (part.providerMetadata != null) {
            textPart.providerMetadata = part.providerMetadata;
          }
          if (collectContent && part.citations != null) {
            textPart.citations = part.citations;
          }
          activeTextParts.delete(part.id);
          return undefined;
        }

        case 'reasoning-start': {
          if (!strictPartLifecycle) {
            const existing = activeReasoningParts.get(part.id);
            if (existing != null) {
              if (part.providerMetadata != null) {
                existing.providerMetadata = part.providerMetadata;
              }
              return undefined;
            }
          }

          const reasoningPart = createReasoningPart(part.providerMetadata);
          activeReasoningParts.set(part.id, reasoningPart);
          if (collectContent) pushPart(reasoningPart);
          return undefined;
        }

        case 'reasoning-delta': {
          let reasoningPart = activeReasoningParts.get(part.id);
          if (reasoningPart == null) {
            if (strictPartLifecycle) {
              return `reasoning part ${part.id} not found`;
            }
            reasoningPart = createReasoningPart(part.providerMetadata);
            activeReasoningParts.set(part.id, reasoningPart);
            if (collectContent) pushPart(reasoningPart);
          }

          if (collectContent) reasoningPart.text += part.text;
          if (part.providerMetadata != null) {
            reasoningPart.providerMetadata = part.providerMetadata;
          }
          return undefined;
        }

        case 'reasoning-end': {
          let reasoningPart = activeReasoningParts.get(part.id);
          if (reasoningPart == null) {
            if (strictPartLifecycle) {
              return `reasoning part ${part.id} not found`;
            }
            reasoningPart = createReasoningPart(part.providerMetadata);
            if (collectContent) pushPart(reasoningPart);
          }

          if (part.providerMetadata != null) {
            reasoningPart.providerMetadata = part.providerMetadata;
          }
          activeReasoningParts.delete(part.id);
          return undefined;
        }
      }
    },

    reset() {
      activeTextParts.clear();
      activeReasoningParts.clear();
    },
  };
}

/**
 * Accumulates normalized `ContentPart` entries from stream parts.
 *
 * Shared by `streamLanguageModelCall` (for `onLanguageModelCallEnd`) and
 * `streamText` (for step and result `content`) so text citations, metadata,
 * and content parts stay consistent across both stages.
 */
export function createStreamContentAccumulator<TOOLS extends ToolSet>({
  collectContent,
  strictPartLifecycle = false,
  includeUndefinedProviderMetadata = false,
  includePreliminaryToolResults = false,
}: {
  collectContent: boolean;
  /**
   * When true, `text-delta`/`text-end`/`reasoning-delta`/`reasoning-end`
   * without a prior `*-start` return an error string instead of upserting.
   */
  strictPartLifecycle?: boolean;
  /**
   * When true, `providerMetadata` is always included on text/reasoning parts
   * even when `undefined`. When false, nullish `providerMetadata` is omitted.
   */
  includeUndefinedProviderMetadata?: boolean;
  /**
   * When true, `tool-result` parts with `preliminary: true` are included.
   */
  includePreliminaryToolResults?: boolean;
}) {
  let content: Array<ContentPart<TOOLS>> = [];

  const textAndReasoning = createTextAndReasoningTracker({
    collectContent,
    strictPartLifecycle,
    includeUndefinedProviderMetadata,
    pushPart: part => {
      content.push(part);
    },
  });

  return {
    get content(): Array<ContentPart<TOOLS>> {
      return content;
    },

    addPart(part: TextStreamPart<TOOLS>): string | undefined {
      switch (part.type) {
        case 'text-start':
        case 'text-delta':
        case 'text-end':
        case 'reasoning-start':
        case 'reasoning-delta':
        case 'reasoning-end':
          return textAndReasoning.addPart(part);

        case 'custom':
        case 'source':
        case 'tool-call':
        case 'tool-approval-request':
        case 'tool-approval-response':
        case 'tool-error':
          if (collectContent) content.push(part);
          return undefined;

        case 'file':
        case 'reasoning-file':
          if (collectContent) {
            content.push({
              type: part.type,
              file: part.file,
              ...(part.providerMetadata != null
                ? { providerMetadata: part.providerMetadata }
                : {}),
            });
          }
          return undefined;

        case 'tool-result':
          if (
            collectContent &&
            (includePreliminaryToolResults || !part.preliminary)
          ) {
            content.push(part);
          }
          return undefined;

        default:
          return undefined;
      }
    },

    reset() {
      // Replace the array reference instead of mutating arrays already
      // delivered to callbacks or step results.
      content = [];
      textAndReasoning.reset();
    },
  };
}

/**
 * Accumulates raw `LanguageModelV4Content` entries from `LanguageModelV4StreamPart`
 * chunks using the same text/reasoning rules as `createStreamContentAccumulator`.
 */
export function createRawLanguageModelContentAccumulator({
  collectContent,
}: {
  collectContent: boolean;
}) {
  let content: Array<LanguageModelV4Content> = [];

  const textAndReasoning = createTextAndReasoningTracker({
    collectContent,
    strictPartLifecycle: false,
    includeUndefinedProviderMetadata: false,
    pushPart: part => {
      content.push(part);
    },
  });

  return {
    get content(): Array<LanguageModelV4Content> {
      return content;
    },

    addPart(chunk: LanguageModelV4StreamPart): void {
      if (!collectContent) return;

      switch (chunk.type) {
        case 'text-start':
        case 'text-end':
        case 'reasoning-start':
        case 'reasoning-end':
          textAndReasoning.addPart(chunk);
          break;

        case 'text-delta':
          textAndReasoning.addPart({
            type: 'text-delta',
            id: chunk.id,
            text: chunk.delta,
            providerMetadata: chunk.providerMetadata,
          });
          break;

        case 'reasoning-delta':
          textAndReasoning.addPart({
            type: 'reasoning-delta',
            id: chunk.id,
            text: chunk.delta,
            providerMetadata: chunk.providerMetadata,
          });
          break;

        case 'file':
        case 'reasoning-file':
        case 'tool-call':
        case 'tool-approval-request':
        case 'tool-result':
        case 'custom':
        case 'source':
          content.push(chunk);
          break;
      }
    },

    reset() {
      content = [];
      textAndReasoning.reset();
    },
  };
}
