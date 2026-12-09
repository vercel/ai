import type { HarnessV2AuthenticationConfig } from './harness-v2-authentication';
import type { HarnessV2BuiltinToolSet } from './harness-v2-builtin-tool';
import type { HarnessV2Bootstrap } from './harness-v2-bootstrap';
import type { HarnessV2Capabilities } from './harness-v2-capabilities';
import type { HarnessV2DriveContext } from './harness-v2-drive-context';

/**
 * Contract implemented by an adapter that can drive a HarnessAgent session.
 *
 * An adapter receives the SDK-provided drive context and reports its activity
 * through that context. Bootstrap is optional because some adapters need no
 * files or setup commands before driving a session.
 */
export type HarnessV2<
  TBuiltinTools extends HarnessV2BuiltinToolSet = HarnessV2BuiltinToolSet,
> = {
  /**
   * Identifies this contract version for runtime compatibility checks.
   */
  readonly specificationVersion: 'harness-v2';

  /**
   * Stable adapter identifier used for configuration and diagnostics.
   */
  readonly harnessId: string;

  /**
   * Tools implemented natively by the adapter rather than by the host.
   */
  readonly builtinTools: Readonly<TBuiltinTools>;

  /**
   * Capabilities supported by this adapter.
   */
  readonly capabilities: HarnessV2Capabilities;

  /**
   * Declarative authentication configuration for direct API keys and login
   * credentials. When omitted, only AI Gateway authentication is supported.
   */
  readonly authentication?: HarnessV2AuthenticationConfig;

  /**
   * Returns files and commands required to prepare a sandbox for this adapter.
   */
  getBootstrap?(options: {
    abortSignal?: AbortSignal;
  }): PromiseLike<HarnessV2Bootstrap>;

  /**
   * Drives one session using the host-provided effects, tools, streams, and
   * abort signals.
   *
   * When multiple queued `prompt` submissions are waiting before a turn
   * starts, the adapter must merge them into a single prompt and deliver all
   * of their submission IDs together in one effect, using the turn settings
   * (`HarnessV2TurnSettings`) from the latest queued prompt among them.
   */
  drive(options: {
    sessionId: string;
    context: HarnessV2DriveContext;
  }): PromiseLike<void>;
};
