import {
  HarnessAgent,
  createFileReporter,
  createTraceTreeReporter,
} from '@ai-sdk/harness/agent';
import { codex } from '@ai-sdk/harness-codex';
import { getOrCreateHarnessSandboxSession } from '@/util/harness-sandbox-session';
import { getUserNameTool } from '@/lib/tools/get-user-name-tool';
import type { InferUITools, UIMessage } from 'ai';

export const codexHarnessAgent = new HarnessAgent({
  harness: codex,
  getSandboxSession: ({ sandboxId, abortSignal }) =>
    getOrCreateHarnessSandboxSession({
      harness: codex,
      sandboxId,
      abortSignal,
    }),
  tools: { getUserName: getUserNameTool },
  // Observability wired in code (dev/testing app) — see the claude-code basic
  // agent for the rationale. Trace tree + diagnostics print to the `pnpm dev`
  // terminal; the file reporter writes a per-agent `events.jsonl`.
  telemetry: {
    integrations: [
      createTraceTreeReporter(),
      createFileReporter({ dir: '.harness-observability/codex/basic' }),
    ],
  },
});

/*
 * Derived from `agent.tools` directly rather than `InferAgentUIMessage<typeof
 * agent>`. The latter extracts the tool set via `AGENT extends Agent<any,
 * infer TOOLS, any>`, which infers `string` for HarnessAgent because its
 * generate/stream parameters intersect `AgentCallParameters<...>` with the
 * required-`session` extension and that disrupts structural inference. Going
 * through the `tools` field side-steps the issue while preserving the same
 * concrete UIMessage shape.
 *
 * TODO: revert to `InferAgentUIMessage<typeof codexHarnessAgent>` once
 * `session` is supported natively as part of `AgentCallParameters`, so the
 * intersection in HarnessAgent's generate/stream parameters can be dropped.
 */
export type CodexHarnessAgentMessage = UIMessage<
  unknown,
  never,
  InferUITools<typeof codexHarnessAgent.tools>
>;
