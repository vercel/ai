import type { ToolSet } from '@ai-sdk/provider-utils';
import { replaySources, type ReplaySnapshot } from '../util/replay-snapshot';
import type { EnrichedStreamPart } from './stream-text';
import type { TextStreamToolResultPart } from './stream-text-result';

export function createToolResultReplay() {
  const scope = {};

  return <TOOLS extends ToolSet, PARTIAL_OUTPUT>(
    chunk: EnrichedStreamPart<TOOLS, PARTIAL_OUTPUT>,
  ): EnrichedStreamPart<TOOLS, PARTIAL_OUTPUT> => {
    const { part } = chunk;
    if (part.type !== 'tool-result' || !part.preliminary) return chunk;
    const { output } = part;
    if (output == null || typeof output !== 'object') return chunk;

    const snapshot = replaySources.get(output)?.capture(scope);
    if (snapshot == null) return chunk;

    return new ReplayToolResult<TOOLS, PARTIAL_OUTPUT>(
      { ...part, output: snapshot },
      chunk.partialOutput,
    );
  };
}

// Share the getter across updates. Each reader gets its own restored output.
class ReplayToolResult<TOOLS extends ToolSet, PARTIAL_OUTPUT> {
  constructor(
    private readonly stored: TextStreamToolResultPart<TOOLS> & {
      output: ReplaySnapshot;
    },
    readonly partialOutput: PARTIAL_OUTPUT | undefined,
  ) {}

  get part() {
    const snapshot: ReplaySnapshot = this.stored.output;
    const output = snapshot.restore();
    return { ...this.stored, output };
  }
}
