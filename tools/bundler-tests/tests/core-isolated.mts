import assert from 'node:assert/strict';
import * as core from '@ai-sdk/core';
import type {
  LanguageModelV4,
  LanguageModelV4StreamPart,
} from '@ai-sdk/provider';
import type {
  StandardJSONSchemaV1,
  StandardSchemaV1,
} from '@standard-schema/spec';

for (const pkg of [
  'zod',
  'ai',
  '@vercel/oidc',
  '@ai-sdk/gateway',
  '@ai-sdk/provider-utils',
]) {
  assert.throws(() => import.meta.resolve(pkg));
}

const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 2, text: 2, reasoning: 0 },
};
const stop = { unified: 'stop', raw: 'stop' } as const;
const opt = { prompt: 'go', maxRetries: 0 };
const tc = (toolName: string, toolCallId: string, args: unknown) => ({
  type: 'tool-call' as const,
  toolName,
  toolCallId,
  input: JSON.stringify(args),
});
const model: LanguageModelV4 = {
  specificationVersion: 'v4',
  provider: 'local',
  modelId: 'm',
  supportedUrls: {},
  async doGenerate({ tools }) {
    const calls = tools?.length
      ? [
          tc('std', 's1', { s: ' Ada ' }),
          tc('std', 's2', { s: 4 }),
          tc('js', 'j1', { n: 4 }),
          tc('js', 'j2', { n: '4' }),
        ]
      : [];
    return {
      content: [{ type: 'text', text: 'ok' }, ...calls],
      finishReason: calls.length
        ? { unified: 'tool-calls', raw: 'tool_calls' }
        : stop,
      usage,
      warnings: [],
    };
  },
  async doStream() {
    const parts: LanguageModelV4StreamPart[] = [
      { type: 'stream-start', warnings: [] },
      { type: 'text-start', id: 't' },
      { type: 'text-delta', id: 't', delta: 'hi core' },
      { type: 'text-end', id: 't' },
      { type: 'finish', finishReason: stop, usage },
    ];
    return {
      stream: new ReadableStream({
        start(c) {
          for (const p of parts) c.enqueue(p);
          c.close();
        },
      }),
    };
  },
};

const std: StandardSchemaV1<unknown, { s: string }> &
  StandardJSONSchemaV1<unknown, { s: string }> = {
  '~standard': {
    version: 1,
    vendor: 'local',
    jsonSchema: {
      input: () => ({ type: 'object', properties: { s: { type: 'string' } } }),
      output: () => ({ type: 'object' }),
    },
    validate: v =>
      v && typeof v === 'object' && 's' in v && typeof v.s === 'string'
        ? { value: { s: v.s.trim() } }
        : { issues: [{ message: 'expected string' }] },
  },
};
const json = core.jsonSchema<{ n: number }>(
  { type: 'object', properties: { n: { type: 'integer' } } },
  {
    validate: v =>
      v &&
      typeof v === 'object' &&
      'n' in v &&
      typeof v.n === 'number' &&
      Number.isInteger(v.n)
        ? { success: true, value: { n: v.n } }
        : { success: false, error: new Error('expected integer') },
  },
);

const res = await core.generateText({
  ...opt,
  model,
  tools: {
    std: core.tool({ inputSchema: std, execute: async ({ s }) => `Hi ${s}` }),
    js: core.tool({ inputSchema: json, execute: async ({ n }) => n * 2 }),
  },
});
assert.equal(res.text, 'ok');
assert.deepEqual(
  Object.fromEntries(res.toolResults.map(r => [r.toolCallId, r.output])),
  { s1: 'Hi Ada', j1: 8 },
);
const bad = res.toolCalls.filter(c => c.invalid);
assert.deepEqual(bad.map(c => c.toolCallId).sort(), ['j2', 's2']);
for (const c of bad) assert.ok(c.error instanceof core.InvalidToolInputError);

const stream = core.streamText({ ...opt, model });
let text = '';
for await (const delta of stream.textStream) text += delta;
assert.equal(text, 'hi core');
assert.equal(await stream.text, 'hi core');
assert.equal(await stream.finishReason, 'stop');

globalThis.AI_SDK_DEFAULT_PROVIDER = undefined;
await assert.rejects(
  () => core.generateText({ ...opt, model: 'local/m' }),
  /No default provider is configured for string model IDs\. Pass a model instance or set globalThis\.AI_SDK_DEFAULT_PROVIDER\./,
);
const unused = () => {
  throw new Error('unused');
};
globalThis.AI_SDK_DEFAULT_PROVIDER = {
  specificationVersion: 'v4',
  languageModel: () => model,
  imageModel: unused,
  embeddingModel: unused,
};
try {
  assert.equal(
    (await core.generateText({ ...opt, model: 'local/m' })).text,
    'ok',
  );
} finally {
  globalThis.AI_SDK_DEFAULT_PROVIDER = undefined;
}
