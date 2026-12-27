import { openai } from '@ai-sdk/openai';
import { WorkflowAgent } from '@ai-sdk/workflow';
import { wrapLanguageModel, type LanguageModelMiddleware } from 'ai';
import { run } from '../../lib/run';

const logging: LanguageModelMiddleware = {
  specificationVersion: 'v4',
  wrapStream: async ({ doStream, params }) => {
    console.log('model call with', params.prompt.length, 'messages');
    return doStream();
  },
};

// A model returned by wrapLanguageModel() cannot be serialized, so it cannot
// be passed to the durable model step. A step function that creates it runs
// inside the model step instead.
async function createModel() {
  'use step';
  return wrapLanguageModel({
    model: openai('gpt-5.4-mini'),
    middleware: logging,
  });
}

run(async () => {
  const agent = new WorkflowAgent({ model: createModel });

  const result = await agent.stream({
    prompt: 'Invent a new holiday and describe its traditions.',
  });

  console.log(result.steps.map(step => step.text).join(''));
  console.log(result.steps[0].model);
});
