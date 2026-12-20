import { wrapLanguageModel, type LanguageModelMiddleware } from 'ai';
import { getWritable } from 'workflow';
import { mockTextModel } from '../providers/mock.js';
import { WorkflowAgent } from '../workflow-agent.js';
import type { WorkflowAgentModel } from '../workflow-agent-model.js';

const upperCase: LanguageModelMiddleware = {
  specificationVersion: 'v4',
  wrapGenerate: async ({ doGenerate }) => {
    const result = await doGenerate();
    return {
      ...result,
      content: result.content.map(part =>
        part.type === 'text'
          ? { ...part, text: part.text.toUpperCase() }
          : part,
      ),
    };
  },
  wrapStream: async ({ doStream }) => {
    const result = await doStream();
    return {
      ...result,
      stream: result.stream.pipeThrough(
        new TransformStream({
          transform(part, controller) {
            controller.enqueue(
              part.type === 'text-delta'
                ? { ...part, delta: part.delta.toUpperCase() }
                : part,
            );
          },
        }),
      ),
    };
  },
};

function upperCaseModel(text: string) {
  return wrapLanguageModel({
    model: mockTextModel(text),
    middleware: upperCase,
  });
}

async function createUpperCaseModel() {
  'use step';
  return upperCaseModel('hello');
}

function createModelOutsideStep() {
  return upperCaseModel('hello');
}

async function runAgent(
  model: WorkflowAgentModel,
  mode: 'generate' | 'stream',
) {
  const agent = new WorkflowAgent({ model });
  try {
    const { steps } =
      mode === 'generate'
        ? await agent.generate({ prompt: 'Hi' })
        : await agent.stream({ prompt: 'Hi', writable: getWritable() });
    return {
      text: steps.map(step => step.text).join(''),
      model: steps[0].model,
    };
  } catch (error) {
    return {
      errorName: (error as Error).name,
      error: (error as Error).message,
    };
  }
}

export async function agentWithModelFactory(mode: 'generate' | 'stream') {
  'use workflow';
  return runAgent(createUpperCaseModel, mode);
}

export async function agentWithInlineModelFactory(text: string) {
  'use workflow';
  return runAgent(async () => {
    'use step';
    return upperCaseModel(text);
  }, 'generate');
}

export async function agentWithWrappedModel(mode: 'generate' | 'stream') {
  'use workflow';
  return runAgent(upperCaseModel('hello'), mode);
}

export async function agentWithPlainModelFactory() {
  'use workflow';
  return runAgent(createModelOutsideStep, 'generate');
}
