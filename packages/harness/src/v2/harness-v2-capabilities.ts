/**
 * Capabilities supported by a `HarnessV2` adapter.
 *
 * `HarnessAgent` checks these flags at its outermost boundary so unsupported
 * requests fail immediately with `HarnessCapabilityUnsupportedError`.
 */
export type HarnessV2Capabilities = {
  /**
   * Whether the harness can receive image inputs in user messages.
   */
  readonly vision: boolean;

  /**
   * Whether the harness supports mid-turn steering messages.
   */
  readonly steering: boolean;

  /**
   * Whether the harness supports structured output schemas.
   */
  readonly structuredOutput: boolean;

  /**
   * Whether the harness supports manually triggered context compaction.
   */
  readonly manualCompaction: boolean;

  /**
   * Whether the harness is compatible with running in a browser runtime.
   */
  readonly browserRuntime: boolean;
};
