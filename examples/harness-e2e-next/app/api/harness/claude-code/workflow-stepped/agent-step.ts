import {
  runHarnessAgentStep,
  type HarnessWorkflowState,
} from '@ai-sdk/workflow-harness';

export async function agentStep(
  state: HarnessWorkflowState,
): Promise<HarnessWorkflowState> {
  'use step';

  const { claudeCodeSteppedWorkflowAgent } =
    await import('@/agent/harness/claude-code/basic-stepped-agent');
  const { acquireHarnessSandboxSession } =
    await import('@/util/harness-sandbox-session');
  const sandbox = await acquireHarnessSandboxSession({
    agent: claudeCodeSteppedWorkflowAgent,
    sessionId: state.sessionId,
    ports: [4319],
    resumeFrom: state.resumeFrom,
    continueFrom: state.continueFrom,
  });
  return runHarnessAgentStep({
    agent: claudeCodeSteppedWorkflowAgent,
    state,
    sandbox,
  });
}
