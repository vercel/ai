import type { HarnessV2 } from '@ai-sdk/harness';
import type { ProviderConfig } from '@earendil-works/pi-coding-agent';
import { PI_AUTHENTICATION } from './pi-auth';
import { PI_BUILTIN_TOOLS } from './pi-builtin-tools';
import { PiDrive } from './pi-drive';
import type { PiCacheRetention } from './pi-model-runtime';

const PI_HARNESS_ID = 'pi' as const;

/**
 * Configuration settings for `createPi()`.
 */
export type PiHarnessSettings = {
  /**
   * Explicit Pi provider configurations keyed by provider ID. Use this to
   * register custom models and their API protocol without coupling model
   * metadata to authentication environment variables.
   */
  readonly providers?: Readonly<Record<string, ProviderConfig>>;

  /**
   * Default prompt cache retention for model requests (`'none'`, `'short'`, or
   * `'long'`). For Anthropic models, `'long'` uses the 1-hour cache instead of
   * the 5-minute default. When omitted, Pi's default (`'short'`) applies.
   */
  readonly cacheRetention?: PiCacheRetention;
};

/**
 * Creates the Pi harness adapter, which drives durable `HarnessAgent`
 * sessions with Pi's agent loop (`@earendil-works/pi-agent-core`) running in
 * the host process.
 *
 * Pi's session lives only in the session log: every drive rebuilds Pi's
 * agent from the recorded model calls and tool calls, so a session continues
 * in any process. Pi's built-in tools (`read`, `write`, `edit`, `bash`,
 * `grep`, `find` and `ls`) operate on the session's sandbox. Models are
 * reached through the configured `HarnessAgent` authentication (AI Gateway,
 * direct provider API keys, or OAuth login); a turn's `model` setting selects
 * the model, defaulting to the active provider's default (`anthropic/claude-sonnet-5.5`
 * on AI Gateway).
 */
export function createPi(
  settings?: PiHarnessSettings,
): HarnessV2<typeof PI_BUILTIN_TOOLS> {
  const providers =
    settings?.providers !== undefined ? { ...settings.providers } : undefined;
  const cacheRetention = settings?.cacheRetention;
  return {
    specificationVersion: 'harness-v2',
    harnessId: PI_HARNESS_ID,
    builtinTools: PI_BUILTIN_TOOLS,
    capabilities: {
      vision: true,
      steering: true,
      structuredOutput: false,
      manualCompaction: false,
      browserRuntime: false,
      builtinToolFiltering: true,
      providerOptions: false,
    },
    authentication: PI_AUTHENTICATION,
    async drive({ sessionId, context }) {
      const drive = new PiDrive({
        sessionId,
        context,
        providers,
        cacheRetention,
      });
      await drive.run();
    },
  };
}

/**
 * Default instance of the Pi harness adapter.
 */
export const pi = createPi();
