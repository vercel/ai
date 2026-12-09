import type { HarnessV2 } from '@ai-sdk/harness';
import { OPENCODE_AUTHENTICATION_CONFIG } from './opencode-auth';
import { OPENCODE_BUILTIN_TOOLS } from './opencode-builtin-tools';
import { driveOpenCode } from './opencode-drive';

/**
 * Creates a `HarnessV2` adapter powered by OpenCode 2.x running in the host
 * process with built-in tools operating on the session sandbox.
 */
export function createOpenCode(): HarnessV2<typeof OPENCODE_BUILTIN_TOOLS> {
  return {
    specificationVersion: 'harness-v2',
    harnessId: 'opencode',
    builtinTools: OPENCODE_BUILTIN_TOOLS,
    capabilities: {
      vision: true,
      steering: true,
      structuredOutput: false,
      manualCompaction: false,
      browserRuntime: false,
      builtinToolFiltering: true,
    },
    authentication: OPENCODE_AUTHENTICATION_CONFIG,
    drive(options) {
      return driveOpenCode(options);
    },
  };
}

/**
 * Default OpenCode `HarnessV2` adapter instance.
 */
export const openCode: HarnessV2<typeof OPENCODE_BUILTIN_TOOLS> =
  createOpenCode();
