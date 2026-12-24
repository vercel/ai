import type { Context, ToolSet } from '@ai-sdk/provider-utils';
import { hasUnansweredToolCalls } from './execute-tools';
import { isToolExecutionAllowedFinishReason } from './is-tool-execution-allowed-finish-reason';
import type { StepResult } from './step-result';
import type { SteeringNotDeliveredReason, SteeringRun } from './steering';
import { isStopConditionMet, type StopCondition } from './stop-condition';

/**
 * Why a generation stopped its tool loop:
 *
 * - `model`: the model finished without tool calls that continue the loop,
 *   e.g. it gave a final answer, hit the output limit, or its call was
 *   interrupted. `finishReason` tells how the last model call finished.
 * - `stop-condition`: a `stopWhen` condition was met.
 * - `tool-without-execute`: a tool call needs a result from a tool without an
 *   `execute` function.
 * - `approval`: a tool call needs an approval.
 */
export type StoppedBy =
  | 'model'
  | 'stop-condition'
  | 'tool-without-execute'
  | 'approval';

type FinishedStep = Pick<StepResult<ToolSet>, 'finishReason' | 'content'>;

export function getPendingToolCallStoppedBy(step: FinishedStep): StoppedBy {
  if (!isToolExecutionAllowedFinishReason(step.finishReason)) {
    return 'model';
  }

  return hasPendingApproval(step) ? 'approval' : 'tool-without-execute';
}

export function getModelStoppedBy(step: FinishedStep): StoppedBy {
  return hasPendingApproval(step) ? 'approval' : 'model';
}

function hasPendingApproval({ content }: FinishedStep): boolean {
  return content.some(
    part => part.type === 'tool-approval-request' && part.isAutomatic !== true,
  );
}

export async function decideNextStep<
  TOOLS extends ToolSet,
  RUNTIME_CONTEXT extends Context = Context,
>(
  steps: Array<StepResult<TOOLS, RUNTIME_CONTEXT>>,
  clientToolCalls: { toolCallId: string }[],
  clientToolOutputs: { toolCallId: string }[],
  runningToolResults: { toolCallId: string }[],
  deniedToolApprovalResponses: { toolCall: { toolCallId: string } }[],
  pendingDeferredToolCalls: { size: number },
  steeringRun: SteeringRun | undefined,
  stopConditions: Array<StopCondition<TOOLS, RUNTIME_CONTEXT>>,
): Promise<readonly [StoppedBy, SteeringNotDeliveredReason] | undefined> {
  const lastStep = steps[steps.length - 1];
  const { finishReason } = lastStep;

  if (finishReason === 'interrupted') {
    return ['model', 'finished'];
  }

  // Continue only after all client tool calls have been executed or denied:
  if (
    hasUnansweredToolCalls({
      calls: clientToolCalls,
      outputs: clientToolOutputs,
      running: runningToolResults,
      denied: deniedToolApprovalResponses,
    })
  ) {
    return [getPendingToolCallStoppedBy(lastStep), 'waiting-for-tool-results'];
  }

  // Continue if there are client results, pending deferred provider
  // results, or steering messages:
  if (
    clientToolCalls.length === 0 &&
    clientToolOutputs.length === 0 &&
    pendingDeferredToolCalls.size === 0
  ) {
    // queued messages wait for a task that was not cut off:
    const isTruncated =
      finishReason === 'length' || finishReason === 'content-filter';

    if (
      !steeringRun?.hasPendingMessages() &&
      (isTruncated || !steeringRun?.promoteQueuedMessage())
    ) {
      return [getModelStoppedBy(lastStep), 'finished'];
    }

    // steering messages do not continue a failed step:
    if (finishReason === 'error') {
      return ['model', 'error'];
    }
  }

  // continue until a stop condition is met:
  if (await isStopConditionMet({ stopConditions, steps })) {
    return ['stop-condition', 'stop-condition'];
  }
}
