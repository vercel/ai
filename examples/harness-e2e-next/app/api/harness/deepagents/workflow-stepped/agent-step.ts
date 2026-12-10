import {
  runHarnessAgentStep,
  type HarnessWorkflowState,
} from '@ai-sdk/workflow-harness';

export async function agentStep(
  state: HarnessWorkflowState,
): Promise<HarnessWorkflowState> {
  'use step';

  const { deepAgentsSteppedWorkflowAgent } =
    await import('@/agent/harness/deepagents/basic-stepped-agent');
  const { acquireHarnessSandboxSession } =
    await import('@/util/harness-sandbox-session');
  const sandbox = await acquireHarnessSandboxSession({
    agent: deepAgentsSteppedWorkflowAgent,
    sessionId: state.sessionId,
    ports: [4319],
    resumeFrom: state.resumeFrom,
    continueFrom: state.continueFrom,
  });
  return runHarnessAgentStep({
    agent: deepAgentsSteppedWorkflowAgent,
    state,
    sandbox,
  });
}
