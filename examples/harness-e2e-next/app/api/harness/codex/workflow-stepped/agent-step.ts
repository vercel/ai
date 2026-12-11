import {
  runHarnessAgentStep,
  type HarnessWorkflowState,
} from '@ai-sdk/workflow-harness';

export async function agentStep(
  state: HarnessWorkflowState,
): Promise<HarnessWorkflowState> {
  'use step';

  const { codexSteppedWorkflowAgent } =
    await import('@/agent/harness/codex/basic-stepped-agent');
  const { acquireHarnessSandboxSession } =
    await import('@/util/harness-sandbox-session');
  const sandbox = await acquireHarnessSandboxSession({
    agent: codexSteppedWorkflowAgent,
    sessionId: state.sessionId,
    ports: [4319],
    resumeFrom: state.resumeFrom,
    continueFrom: state.continueFrom,
  });
  return runHarnessAgentStep({
    agent: codexSteppedWorkflowAgent,
    state,
    sandbox,
  });
}
