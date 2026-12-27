import type { HarnessV2 } from '@ai-sdk/harness';
import { OPENCODE_AUTHENTICATION } from './opencode-auth';
import { OPENCODE_BUILTIN_TOOLS } from './opencode-builtin-tools';
import { OpenCodeDrive } from './opencode-drive';

const OPENCODE_HARNESS_ID = 'opencode' as const;

/**
 * Configuration settings for `createOpenCode()`.
 */
export type OpenCodeHarnessSettings = {
  /**
   * Additional configuration passed through to OpenCode as-is. OpenCode config
   * keys must use their native names. Values managed by this adapter take
   * precedence over conflicting entries.
   */
  readonly openCodeConfig?: Readonly<Record<string, unknown>>;

  /**
   * Explicit OpenCode provider ID override (for example, `'anthropic'` or
   * `'openai'`). When omitted, the provider ID is derived from
   * `HarnessAgent`'s resolved authentication.
   */
  readonly provider?: string;
};

/**
 * Creates a `HarnessV2` adapter powered by OpenCode 2.x running in the host
 * process with built-in tools operating on the session sandbox.
 */
export function createOpenCode(
  settings?: OpenCodeHarnessSettings,
): HarnessV2<typeof OPENCODE_BUILTIN_TOOLS> {
  const openCodeConfig =
    settings?.openCodeConfig !== undefined
      ? { ...settings.openCodeConfig }
      : undefined;
  const provider = settings?.provider;
  return {
    specificationVersion: 'harness-v2',
    harnessId: OPENCODE_HARNESS_ID,
    builtinTools: OPENCODE_BUILTIN_TOOLS,
    capabilities: {
      vision: true,
      steering: true,
      structuredOutput: false,
      manualCompaction: false,
      browserRuntime: false,
      builtinToolFiltering: true,
      providerOptions: true,
    },
    authentication: OPENCODE_AUTHENTICATION,
    async drive({ sessionId, context }) {
      const drive = new OpenCodeDrive({
        sessionId,
        context,
        openCodeConfig,
        provider,
      });
      await drive.run();
    },
  };
}

/**
 * Default OpenCode `HarnessV2` adapter instance.
 */
export const openCode: HarnessV2<typeof OPENCODE_BUILTIN_TOOLS> =
  createOpenCode();
