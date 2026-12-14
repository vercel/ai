import type { HarnessV2 } from '@ai-sdk/harness';
import { PI_AUTHENTICATION } from './pi-auth';
import { PI_BUILTIN_TOOLS } from './pi-builtin-tools';
import { PiDrive } from './pi-drive';

const PI_HARNESS_ID = 'pi' as const;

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
export function createPi(): HarnessV2<typeof PI_BUILTIN_TOOLS> {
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
    },
    authentication: PI_AUTHENTICATION,
    async drive({ sessionId, context }) {
      const drive = new PiDrive({ sessionId, context });
      await drive.run();
    },
  };
}

/**
 * Default instance of the Pi harness adapter.
 */
export const pi = createPi();
