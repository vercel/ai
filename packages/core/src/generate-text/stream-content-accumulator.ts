import type {
  LanguageModelV4Citation,
  LanguageModelV4Content,
  LanguageModelV4Reasoning,
  LanguageModelV4StreamPart,
  LanguageModelV4Text,
} from '@ai-sdk/provider';
import type { ToolSet } from '@ai-sdk/provider-utils-core';
import type { ProviderMetadata } from '../types/provider-metadata';
import type { ContentPart } from './content-part';
import type { TextStreamPart } from './stream-text-result';

type BlockPart = LanguageModelV4Text | LanguageModelV4Reasoning;

function createBlockAccumulator({
  collectContent,
  strictPartLifecycle,
  includeUndefinedProviderMetadata,
  pushPart,
}: {
  collectContent: boolean;
  strictPartLifecycle: boolean;
  includeUndefinedProviderMetadata: boolean;
  pushPart: (part: BlockPart) => void;
}) {
  const active = {
    text: new Map<string, BlockPart>(),
    reasoning: new Map<string, BlockPart>(),
  };

  const createPart = (
    type: 'text' | 'reasoning',
    providerMetadata: ProviderMetadata | undefined,
  ): BlockPart =>
    includeUndefinedProviderMetadata
      ? { type, text: '', providerMetadata }
      : {
          type,
          text: '',
          ...(providerMetadata != null ? { providerMetadata } : {}),
        };

  return {
    update(
      type: 'text' | 'reasoning',
      phase: 'start' | 'delta' | 'end',
      part: {
        id: string;
        providerMetadata?: ProviderMetadata;
        citations?: Array<LanguageModelV4Citation>;
      },
      delta?: string,
    ): string | undefined {
      if (!collectContent && !strictPartLifecycle) return undefined;

      const map = active[type];
      if (phase === 'start') {
        if (!strictPartLifecycle) {
          const existing = map.get(part.id);
          if (existing != null) {
            if (part.providerMetadata != null) {
              existing.providerMetadata = part.providerMetadata;
            }
            return undefined;
          }
        }
        const entry = createPart(type, part.providerMetadata);
        map.set(part.id, entry);
        if (collectContent) pushPart(entry);
        return undefined;
      }

      let entry = map.get(part.id);
      if (entry == null) {
        if (strictPartLifecycle) return `${type} part ${part.id} not found`;
        entry = createPart(type, part.providerMetadata);
        if (phase === 'delta') map.set(part.id, entry);
        if (collectContent) pushPart(entry);
      }

      if (delta != null && collectContent) entry.text += delta;
      if (part.providerMetadata != null) {
        entry.providerMetadata = part.providerMetadata;
      }
      if (phase === 'end') {
        if (entry.type === 'text' && part.citations != null) {
          entry.citations = part.citations;
        }
        map.delete(part.id);
      }
      return undefined;
    },

    reset(): void {
      active.text.clear();
      active.reasoning.clear();
    },
  };
}

/**
 * Accumulates normalized `ContentPart` entries from stream parts.
 *
 * Shared by `streamLanguageModelCall` (for `onLanguageModelCallEnd`) and
 * `streamText` (for step and result `content`).
 */
export function createStreamContentAccumulator<TOOLS extends ToolSet>({
  collectContent,
  strictPartLifecycle = false,
  includeUndefinedProviderMetadata = false,
  includePreliminaryToolResults = false,
}: {
  collectContent: boolean;
  strictPartLifecycle?: boolean;
  includeUndefinedProviderMetadata?: boolean;
  includePreliminaryToolResults?: boolean;
}) {
  let content: Array<ContentPart<TOOLS>> = [];
  const blocks = createBlockAccumulator({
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
          return blocks.update('text', 'start', part);
        case 'text-delta':
          return blocks.update('text', 'delta', part, part.text);
        case 'text-end':
          return blocks.update('text', 'end', part);
        case 'reasoning-start':
          return blocks.update('reasoning', 'start', part);
        case 'reasoning-delta':
          return blocks.update('reasoning', 'delta', part, part.text);
        case 'reasoning-end':
          return blocks.update('reasoning', 'end', part);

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

    reset(): void {
      // Replace the array reference instead of mutating delivered arrays.
      content = [];
      blocks.reset();
    },
  };
}

/**
 * Accumulates raw `LanguageModelV4Content` entries from `LanguageModelV4StreamPart`
 * chunks using the same text/reasoning tracking rules.
 */
export function createRawLanguageModelContentAccumulator({
  collectContent,
}: {
  collectContent: boolean;
}) {
  const content: Array<LanguageModelV4Content> = [];
  const blocks = createBlockAccumulator({
    collectContent,
    strictPartLifecycle: false,
    includeUndefinedProviderMetadata: false,
    pushPart: part => {
      content.push(part);
    },
  });

  return {
    content,

    addPart(chunk: LanguageModelV4StreamPart): void {
      if (!collectContent) return;

      switch (chunk.type) {
        case 'text-start':
          blocks.update('text', 'start', chunk);
          break;
        case 'text-delta':
          blocks.update('text', 'delta', chunk, chunk.delta);
          break;
        case 'text-end':
          blocks.update('text', 'end', chunk);
          break;
        case 'reasoning-start':
          blocks.update('reasoning', 'start', chunk);
          break;
        case 'reasoning-delta':
          blocks.update('reasoning', 'delta', chunk, chunk.delta);
          break;
        case 'reasoning-end':
          blocks.update('reasoning', 'end', chunk);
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
  };
}
