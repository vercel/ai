import { describe, expect, it } from 'vitest';
import { start } from 'workflow/api';
import {
  agentWithInlineModelFactory,
  agentWithModelFactory,
  agentWithPlainModelFactory,
  agentWithWrappedModel,
} from './test/model-factory-workflows.js';

const modes = ['generate', 'stream'] as const;

describe('WorkflowAgent model factories', () => {
  it.each(modes)(
    'runs a model wrapped with middleware inside the model step in %s',
    async mode => {
      const run = await start(agentWithModelFactory, [mode]);
      await expect(run.returnValue).resolves.toEqual({
        text: 'HELLO',
        model: { provider: 'workflow-test', modelId: 'workflow-test-model' },
      });
    },
  );

  it('passes the closure variables of an inline step function', async () => {
    const run = await start(agentWithInlineModelFactory, ['from closure']);
    await expect(run.returnValue).resolves.toMatchObject({
      text: 'FROM CLOSURE',
    });
  });

  it.each(modes)(
    'rejects a wrapped model before the model step in %s',
    async mode => {
      const run = await start(agentWithWrappedModel, [mode]);
      await expect(run.returnValue).resolves.toEqual({
        errorName: 'TypeError',
        error: expect.stringMatching(/wrapLanguageModel\(\)[\s\S]*'use step'/),
      });
    },
  );

  it('rejects a model factory that is not a step function', async () => {
    const run = await start(agentWithPlainModelFactory, []);
    await expect(run.returnValue).resolves.toEqual({
      errorName: 'TypeError',
      error: expect.stringMatching(/'use step'/),
    });
  });
});
