import { wrapLanguageModel, type LanguageModelMiddleware } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as workflow from 'workflow';
import { mockTextModel } from './providers/mock.js';
import { WorkflowAgent } from './workflow-agent.js';
import {
  assertModelCanCrossStepBoundary,
  getWorkflowAgentModelInfo,
} from './workflow-agent-model.js';

vi.mock('workflow', { spy: true });

const usage = {
  inputTokens: {
    total: 1,
    noCache: 1,
    cacheRead: undefined,
    cacheWrite: undefined,
  },
  outputTokens: { total: 1, text: 1, reasoning: undefined },
};

function textModel(text: string) {
  return new MockLanguageModelV4({
    doGenerate: async () => ({
      content: [{ type: 'text', text }],
      finishReason: { unified: 'stop', raw: 'stop' },
      usage,
      warnings: [],
    }),
    doStream: async () => ({
      stream: new ReadableStream({
        start(controller) {
          controller.enqueue({ type: 'stream-start', warnings: [] });
          controller.enqueue({ type: 'text-start', id: '1' });
          controller.enqueue({ type: 'text-delta', id: '1', delta: text });
          controller.enqueue({ type: 'text-end', id: '1' });
          controller.enqueue({
            type: 'finish',
            finishReason: { unified: 'stop', raw: 'stop' },
            usage,
          });
          controller.close();
        },
      }),
    }),
  });
}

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

/** Stands in for a function that the workflow compiler made a durable step. */
function durableStep<T extends (...args: never[]) => unknown>(fn: T): T {
  return Object.assign(fn, { stepId: 'step//./test//fn' });
}

describe('WorkflowAgent model factory', () => {
  it('creates the model inside the model step in generate', async () => {
    const factory = vi.fn(async () =>
      wrapLanguageModel({ model: textModel('hello'), middleware: upperCase }),
    );

    const result = await new WorkflowAgent({ model: factory }).generate({
      prompt: 'Hi',
    });

    expect(result.text).toBe('HELLO');
    expect(result.steps[0].model).toEqual({
      provider: 'mock-provider',
      modelId: 'mock-model-id',
    });
    expect(factory).toHaveBeenCalledTimes(1);
  });

  it('creates the model inside the model step in stream', async () => {
    const factory = vi.fn(() =>
      wrapLanguageModel({ model: textModel('hello'), middleware: upperCase }),
    );

    const result = await new WorkflowAgent({ model: factory }).stream({
      prompt: 'Hi',
    });

    expect(result.steps.map(step => step.text)).toEqual(['HELLO']);
    expect(factory).toHaveBeenCalledTimes(1);
  });

  it('accepts a factory returned by prepareStep', async () => {
    const factory = vi.fn(() =>
      wrapLanguageModel({ model: textModel('step'), middleware: upperCase }),
    );

    const result = await new WorkflowAgent({
      model: textModel('agent'),
      prepareStep: () => ({ model: factory }),
    }).generate({ prompt: 'Hi' });

    expect(result.text).toBe('STEP');
    expect(factory).toHaveBeenCalledTimes(1);
  });

  it('reports an unknown model in the workflow for a factory', () => {
    expect(getWorkflowAgentModelInfo(() => textModel('hello'))).toEqual({
      provider: 'unknown',
      modelId: 'unknown',
    });
  });
});

describe('assertModelCanCrossStepBoundary', () => {
  const modelStep = durableStep(async () => {});

  beforeEach(() => {
    vi.mocked(workflow.getWorkflowMetadata).mockReturnValue({
      workflowName: 'test',
      workflowRunId: 'test-run',
      workflowStartedAt: new Date(),
      url: 'https://example.com',
      features: { encryption: false },
    });
  });

  afterEach(() => vi.mocked(workflow.getWorkflowMetadata).mockReset());

  it('rejects a model returned by wrapLanguageModel', () => {
    const model = wrapLanguageModel({
      model: textModel('hello'),
      middleware: upperCase,
    });

    expect(() => assertModelCanCrossStepBoundary(model, modelStep)).toThrow(
      /wrapLanguageModel\(\)[\s\S]*'use step'/,
    );
  });

  it('rejects a factory that is not a step function', () => {
    expect(() =>
      assertModelCanCrossStepBoundary(() => textModel('hello'), modelStep),
    ).toThrow(/'use step'/);
  });

  it('accepts models that can be passed to the model step', () => {
    for (const model of [
      'openai/gpt-5',
      mockTextModel('hello'),
      durableStep(() => textModel('hello')),
    ]) {
      expect(() =>
        assertModelCanCrossStepBoundary(model, modelStep),
      ).not.toThrow();
    }
  });

  it('accepts any model when the model step is called directly', () => {
    const model = wrapLanguageModel({
      model: textModel('hello'),
      middleware: upperCase,
    });

    expect(() =>
      assertModelCanCrossStepBoundary(model, async () => {}),
    ).not.toThrow();
  });
});
