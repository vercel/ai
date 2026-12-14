import type { HarnessV2StreamPart } from '@ai-sdk/harness';
import type { CodexItem } from './codex-protocol';

/**
 * Text or reasoning block of a Codex item that is streaming.
 */
type OpenBlock = {
  /**
   * Kind of the block.
   */
  type: 'text' | 'reasoning';

  /**
   * Whether the block streamed any content.
   */
  streamed: boolean;

  /**
   * Index of the reasoning summary part that streams.
   */
  summaryIndex?: number;
};

/**
 * Translates the items of a Codex turn into stream parts: agent messages
 * become text and reasoning summaries become reasoning. Blocks open on their
 * first delta and close on the item's completion, which also emits any
 * content that did not stream, so empty items emit nothing.
 */
export class CodexStreamParts {
  private readonly open = new Map<string, OpenBlock>();

  /**
   * Translates the completion of an item.
   */
  itemCompleted(item: CodexItem): HarnessV2StreamPart[] {
    if (item.type === 'agentMessage') {
      return this.end({ id: item.id, type: 'text', content: item.text });
    }
    if (item.type === 'reasoning') {
      return this.end({
        id: item.id,
        type: 'reasoning',
        content: item.summary.join('\n\n'),
      });
    }
    return [];
  }

  /**
   * Translates a delta of an agent message.
   */
  textDelta(options: { itemId: string; delta: string }): HarnessV2StreamPart[] {
    if (options.delta.length === 0) return [];
    const parts = this.start({ id: options.itemId, type: 'text' });
    const block = this.open.get(options.itemId);
    if (block?.type !== 'text') return parts;
    block.streamed = true;
    parts.push({
      type: 'text-delta',
      id: options.itemId,
      delta: options.delta,
    });
    return parts;
  }

  /**
   * Translates a delta of a reasoning summary. Summary parts are separated by
   * blank lines.
   */
  reasoningDelta(options: {
    itemId: string;
    delta: string;
    summaryIndex: number;
  }): HarnessV2StreamPart[] {
    if (options.delta.length === 0) return [];
    const parts = this.start({ id: options.itemId, type: 'reasoning' });
    const block = this.open.get(options.itemId);
    if (block?.type !== 'reasoning') return parts;
    const separator =
      block.streamed && block.summaryIndex !== options.summaryIndex
        ? '\n\n'
        : '';
    block.streamed = true;
    block.summaryIndex = options.summaryIndex;
    parts.push({
      type: 'reasoning-delta',
      id: options.itemId,
      delta: `${separator}${options.delta}`,
    });
    return parts;
  }

  /**
   * Closes the blocks that are still open, e.g. when a turn ends early.
   */
  close(): HarnessV2StreamPart[] {
    const parts: HarnessV2StreamPart[] = [];
    for (const [id, block] of this.open) {
      parts.push({ type: `${block.type}-end`, id });
    }
    this.open.clear();
    return parts;
  }

  /**
   * Opens the block of an item unless it is open.
   */
  private start(options: {
    id: string;
    type: OpenBlock['type'];
  }): HarnessV2StreamPart[] {
    const { id, type } = options;
    if (this.open.has(id)) return [];
    this.open.set(id, { type, streamed: false });
    return [{ type: `${type}-start`, id }];
  }

  /**
   * Closes the block of a completed item, emitting its content first if it
   * did not stream.
   */
  private end(options: {
    id: string;
    type: OpenBlock['type'];
    content: string;
  }): HarnessV2StreamPart[] {
    const { id, type, content } = options;
    const block = this.open.get(id);
    if (block == null && content.length === 0) return [];
    const parts = this.start({ id, type });
    if (block?.streamed !== true && content.length > 0) {
      parts.push({ type: `${type}-delta`, id, delta: content });
    }
    parts.push({ type: `${type}-end`, id });
    this.open.delete(id);
    return parts;
  }
}
