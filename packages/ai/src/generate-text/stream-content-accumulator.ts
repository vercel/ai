import type {
  LanguageModelV4Content,
  LanguageModelV4StreamPart,
} from '@ai-sdk/provider';
import type { ToolSet } from '@ai-sdk/provider-utils';
import type { Citation } from '../types/citation';
import type { ProviderMetadata } from '../types/provider-metadata';
import type { ContentPart } from './content-part';
import type { TextStreamPart } from './stream-text-result';

const UNHANDLED = Symbol('unhandled');

type BlockPart =
  | {
      type: 'text';
      text: string;
      citations?: Array<Citation>;
      providerMetadata?: ProviderMetadata;
    }
  | {
      type: 'reasoning';
      text: string;
      providerMetadata?: ProviderMetadata;
    };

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

  const update = (
    type: 'text' | 'reasoning',
    phase: 'start' | 'delta' | 'end',
    id: string,
    providerMetadata?: ProviderMetadata,
    delta?: string,
    citations?: Array<Citation>,
  ): string | undefined => {
    if (!collectContent && !strictPartLifecycle) return undefined;

    const map = active[type];
    if (phase === 'start') {
      if (!strictPartLifecycle) {
        const existing = map.get(id);
        if (existing != null) {
          if (providerMetadata != null) {
            existing.providerMetadata = providerMetadata;
          }
          return undefined;
        }
      }
      const part = createPart(type, providerMetadata);
      map.set(id, part);
      if (collectContent) pushPart(part);
      return undefined;
    }

    let part = map.get(id);
    if (part == null) {
      if (strictPartLifecycle) return `${type} part ${id} not found`;
      part = createPart(type, providerMetadata);
      if (phase === 'delta') map.set(id, part);
      if (collectContent) pushPart(part);
    }

    if (delta != null && collectContent) part.text += delta;
    if (providerMetadata != null) part.providerMetadata = providerMetadata;
    if (phase === 'end') {
      if (collectContent && part.type === 'text' && citations != null) {
        part.citations = citations;
      }
      map.delete(id);
    }
    return undefined;
  };

  return {
    addBlockPart<TOOLS extends ToolSet>(
      part: TextStreamPart<TOOLS> | LanguageModelV4StreamPart,
    ): string | undefined | typeof UNHANDLED {
      switch (part.type) {
        case 'text-start':
          return update('text', 'start', part.id, part.providerMetadata);
        case 'text-delta':
          return update(
            'text',
            'delta',
            part.id,
            part.providerMetadata,
            'text' in part ? part.text : part.delta,
          );
        case 'text-end':
          return update(
            'text',
            'end',
            part.id,
            part.providerMetadata,
            undefined,
            part.citations,
          );
        case 'reasoning-start':
          return update('reasoning', 'start', part.id, part.providerMetadata);
        case 'reasoning-delta':
          return update(
            'reasoning',
            'delta',
            part.id,
            part.providerMetadata,
            'text' in part ? part.text : part.delta,
          );
        case 'reasoning-end':
          return update('reasoning', 'end', part.id, part.providerMetadata);
        default:
          return UNHANDLED;
      }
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
      const blockResult = blocks.addBlockPart(part);
      if (blockResult !== UNHANDLED) return blockResult;
      if (!collectContent) return undefined;

      switch (part.type) {
        case 'custom':
        case 'source':
        case 'tool-call':
        case 'tool-approval-request':
        case 'tool-approval-response':
        case 'tool-error':
          content.push(part);
          return undefined;

        case 'file':
        case 'reasoning-file':
          content.push({
            type: part.type,
            file: part.file,
            ...(part.providerMetadata != null
              ? { providerMetadata: part.providerMetadata }
              : {}),
          });
          return undefined;

        case 'tool-result':
          if (includePreliminaryToolResults || !part.preliminary) {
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
  let content: Array<LanguageModelV4Content> = [];
  const blocks = createBlockAccumulator({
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
      if (blocks.addBlockPart(chunk) !== UNHANDLED) return;

      switch (chunk.type) {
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

    reset(): void {
      content = [];
      blocks.reset();
    },
  };
}
