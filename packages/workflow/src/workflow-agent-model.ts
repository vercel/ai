import { WORKFLOW_SERIALIZE } from '@ai-sdk/provider-utils';
import type { LanguageModel } from 'ai';
import { getWorkflowMetadata } from 'workflow';

/**
 * A step function that creates the model of a `WorkflowAgent` inside each
 * model step. Mark it with `'use step'`: the workflow then passes a reference
 * to the function into the model step, and the model itself never has to be
 * serialized.
 */
export type WorkflowAgentModelFactory = () =>
  | LanguageModel
  | PromiseLike<LanguageModel>;

/**
 * The model of a `WorkflowAgent`: a Vercel AI Gateway model id, a model
 * instance that can be passed to a step, or a step function that creates the
 * model inside the model step.
 */
export type WorkflowAgentModel = LanguageModel | WorkflowAgentModelFactory;

/** Creates the model of a model factory. Runs inside the model step. */
export async function resolveWorkflowAgentModel(
  model: WorkflowAgentModel,
): Promise<LanguageModel> {
  return typeof model === 'function' ? await model() : model;
}

/**
 * The provider and model id of a model in the workflow. A model factory only
 * creates its model inside the model step, so its model is not known here.
 */
export function getWorkflowAgentModelInfo(model: WorkflowAgentModel): {
  provider: string;
  modelId: string;
} {
  if (typeof model === 'string') {
    return { provider: model.split('/')[0] ?? 'gateway', modelId: model };
  }
  if (typeof model === 'function') {
    return { provider: 'unknown', modelId: 'unknown' };
  }
  return { provider: model.provider, modelId: model.modelId };
}

/**
 * A function that the workflow compiler replaced with a durable step. The
 * workflow runtime serializes these as references to the step function.
 */
function isDurableStep(value: unknown): boolean {
  return (
    typeof value === 'function' &&
    typeof (value as { stepId?: unknown }).stepId === 'string'
  );
}

/**
 * Throws when the model cannot be passed to the model step. Checked only when
 * `modelStep` is a durable step, i.e. when the agent runs in a workflow: a
 * model step that is called directly receives the model as it is.
 */
export function assertModelCanCrossStepBoundary(
  model: WorkflowAgentModel,
  modelStep: unknown,
): void {
  if (!isDurableStep(modelStep) || typeof model === 'string') return;

  // Compiled step functions also have stepId when called outside a workflow.
  try {
    getWorkflowMetadata();
  } catch {
    return;
  }

  if (typeof model === 'function') {
    if (isDurableStep(model)) return;
    throw new TypeError(
      'The model factory of a WorkflowAgent must be a step function: add ' +
        "'use step' to its body, so that it creates the model inside the " +
        'model step.',
    );
  }

  const constructor = (model as { constructor?: unknown }).constructor as
    | { [WORKFLOW_SERIALIZE]?: unknown }
    | undefined;
  if (typeof constructor?.[WORKFLOW_SERIALIZE] === 'function') return;

  throw new TypeError(
    `The model "${model.provider}/${model.modelId}" cannot be passed to a ` +
      'durable model step because it cannot be serialized. Models returned ' +
      'by wrapLanguageModel() and other model objects without a ' +
      'WORKFLOW_SERIALIZE method cannot cross the step boundary. Pass a step ' +
      "function that creates the model instead, e.g. model: async () => { 'use step'; " +
      'return wrapLanguageModel({ model, middleware }); }.',
  );
}
