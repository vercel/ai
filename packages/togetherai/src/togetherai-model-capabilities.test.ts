import { describe, expect, it } from 'vitest';
import { togetheraiModelCapabilities } from './togetherai-model-capabilities';

describe('togetheraiModelCapabilities audit corrections', () => {
  it.each([
    'meta-llama/Meta-Llama-3-8B-Instruct-Turbo',
    'databricks/dbrx-instruct',
    'black-forest-labs/FLUX.1-pro',
  ])('marks the missing model %s as deprecated', modelId => {
    const model = togetheraiModelCapabilities(modelId);
    expect(model?.availability).toMatchObject({
      status: 'deprecated',
      reason: expect.stringContaining('HTTP 404'),
    });
    expect(model?.endpoints).not.toEqual({});
  });

  it.each([
    ['moonshotai/Kimi-K2.5', 'dedicated', 'Not available serverless'],
    ['google/gemma-2-9b-it', 'dedicated', 'not running'],
    ['black-forest-labs/FLUX.2-pro', 'access-restricted', 'data sharing'],
    ['deepseek-ai/DeepSeek-V3', 'unavailable', 'HTTP 503'],
    ['deepseek-ai/DeepSeek-V4-Flash-0731', 'unavailable', 'no deployments'],
    [
      'togethercomputer/m2-bert-80M-2k-retrieval',
      'dedicated',
      'Not available serverless',
    ],
    ['Salesforce/Llama-Rank-v1', 'dedicated', 'Not available serverless'],
  ])(
    'distinguishes the access failure for %s from retirement',
    (modelId, status, reason) => {
      expect(togetheraiModelCapabilities(modelId)?.availability).toMatchObject({
        status,
        reason: expect.stringContaining(reason),
      });
    },
  );

  it('exposes the verified GPT-OSS Chat capabilities', () => {
    const model = togetheraiModelCapabilities('openai/gpt-oss-120b');
    expect(model?.availability.status).toBe('active');
    expect(model?.endpoints.chat?.capabilities).toMatchObject({
      inputs: { image: false, audio: false },
      objectGeneration: true,
      structuredOutput: { jsonSchema: true },
      tools: { usage: true, streaming: true },
      reasoning: { support: true },
      sampling: {
        temperature: {
          condition: expect.stringContaining('not independently verified'),
        },
        topP: {
          condition: expect.stringContaining('not independently verified'),
        },
        logprobs: { condition: expect.stringContaining('boolean logprobs') },
      },
    });
    expect(model?.endpoints.chat?.providerOptions).toMatchObject({
      user: {
        support: {
          condition: expect.stringContaining('not independently verified'),
        },
      },
      reasoningEffort: {
        support: {
          condition: expect.stringContaining('not independently verified'),
        },
      },
      textVerbosity: {
        support: {
          condition: expect.stringContaining('not independently verified'),
        },
      },
      strictJsonSchema: { support: true },
      echo: { support: false },
      logitBias: { support: false },
      suffix: { support: false },
    });
    expect(JSON.stringify(model)).not.toContain('"unknown"');
  });

  it('keeps unverified capabilities undeclared when access was blocked', () => {
    expect(
      togetheraiModelCapabilities('Qwen/Qwen2.5-72B-Instruct-Turbo')?.endpoints
        .chat?.capabilities.reasoning.support,
    ).toBe('unknown');
  });

  it.each(['custom-model', 'constructor', '__proto__'])(
    'does not invent audited availability for %s',
    modelId => expect(togetheraiModelCapabilities(modelId)).toBeUndefined(),
  );
});
