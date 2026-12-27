import type { HarnessV2ToolExecutionValue } from '../../v2';
import { convertHarnessToolModelOutput } from '../convert-harness-tool-model-output';
import { normalizeHarnessToolModelOutput } from '../normalize-harness-tool-model-output';

/**
 * Formats a `HarnessV2ToolExecutionValue` as model-facing text, preferring its
 * `modelOutput` over `raw` so `toModelOutput` redactions are never bypassed
 * when describing partial or interrupted tool outputs.
 */
export function formatToolExecutionValueText(options: {
  /**
   * Recorded tool execution value (partial or final).
   */
  value: HarnessV2ToolExecutionValue;
}): string {
  const { value } = options;
  if (value.modelOutput != null) {
    const converted = convertHarnessToolModelOutput({
      output: normalizeHarnessToolModelOutput({ output: value.modelOutput }),
    });
    const text = converted.content
      .flatMap(part => (part.type === 'text' ? [part.text] : []))
      .join('\n');
    if (text.length > 0) {
      return text;
    }
    return JSON.stringify(value.modelOutput) ?? 'null';
  }
  return JSON.stringify(value.raw) ?? 'null';
}
