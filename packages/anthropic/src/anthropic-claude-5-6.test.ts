import type {
  JSONObject,
  LanguageModelV2FunctionTool,
  LanguageModelV2Prompt,
} from '@ai-sdk/provider';
import { convertReadableStreamToArray } from '@ai-sdk/provider-utils/test';
import { createTestServer } from '@ai-sdk/test-server/with-vitest';
import { describe, expect, it } from 'vitest';
import { createAnthropic } from './index';
import { getModelCapabilities } from './anthropic-messages-language-model';

const url = 'https://api.anthropic.com/v1/messages';
const server = createTestServer({ [url]: {} });
const provider = createAnthropic({ apiKey: 'test-api-key' });
const prompt: LanguageModelV2Prompt = [
  { role: 'user', content: [{ type: 'text', text: 'Hello' }] },
];
const usage = { input_tokens: 1, output_tokens: 2 };
const binding = { prefix_mismatch_behavior: 'drop_block' };

function respond(content: unknown[] = [], stop_reason = 'end_turn') {
  server.urls[url].response = {
    type: 'json-value',
    body: { type: 'message', content, stop_reason, usage },
  };
}

function streamBlock(
  content_block: unknown,
  deltas: unknown[],
  stop_reason: string,
) {
  server.urls[url].response = {
    type: 'stream-chunks',
    chunks: [
      { type: 'message_start', message: { id: 'msg', usage } },
      { type: 'content_block_start', index: 0, content_block },
      ...deltas.map(delta => ({
        type: 'content_block_delta',
        index: 0,
        delta,
      })),
      { type: 'content_block_stop', index: 0 },
      { type: 'message_delta', delta: { stop_reason }, usage },
      { type: 'message_stop' },
    ].map(event => `data: ${JSON.stringify(event)}\n\n`),
  };
}

describe.each(['claude-opus-5-6', 'claude-sonnet-5-6'])('%s', modelId => {
  const model = provider(modelId);

  it('exposes adaptive-only thinking and defaults to prefix recovery', async () => {
    expect(getModelCapabilities(modelId)).toMatchObject({
      rejectsThinkingDisabled: true,
      rejectsBudgetThinking: true,
      supportsBetweenToolsThinking: false,
      rejectsSamplingParameters: true,
      rejectsForcedToolUse: true,
      supportsStructuredOutput: true,
    });
    respond();
    const result = await model.doGenerate({ prompt });
    const body = await server.calls[0].requestBodyJson;
    expect(body.thinking).toEqual({ type: 'adaptive', block_binding: binding });
    expect(body.max_tokens).toBe(128000);
    expect(body.output_config).toBeUndefined();
    expect(server.calls[0].requestHeaders['anthropic-beta']).toContain(
      'thinking-binding-controls-2026-08-01',
    );
    expect(result.warnings).toEqual([]);
  });

  it.each([
    { type: 'disabled' },
    { type: 'enabled', budgetTokens: 3000 },
    { type: 'between_tools' },
  ] as JSONObject[])(
    'converts $type to adaptive without lowering explicit effort',
    async thinking => {
      respond();
      const result = await model.doGenerate({
        prompt,
        maxOutputTokens: 4096,
        providerOptions: { anthropic: { thinking, effort: 'max' } },
      });
      const body = await server.calls[0].requestBodyJson;
      expect(body.thinking).toEqual({
        type: 'adaptive',
        block_binding: binding,
      });
      expect(body.max_tokens).toBe(4096);
      expect(body.output_config).toEqual({ effort: 'max' });
      expect(result.warnings).toMatchObject([
        { setting: 'providerOptions.anthropic.thinking' },
      ]);
    },
  );

  it('preserves low effort on prefixed model IDs', async () => {
    respond();
    await provider(`us.anthropic.${modelId}`).doGenerate({
      prompt,
      providerOptions: { anthropic: { effort: 'low' } },
    });
    expect(await server.calls[0].requestBodyJson).toMatchObject({
      thinking: { type: 'adaptive', block_binding: binding },
      output_config: { effort: 'low' },
    });
  });

  it('keeps explicit prefix errors and progress updates', async () => {
    respond();
    await model.doGenerate({
      prompt,
      providerOptions: {
        anthropic: {
          thinking: {
            type: 'adaptive',
            display: 'updates',
            blockBinding: { prefixMismatchBehavior: 'error' },
          },
        },
      },
    });
    expect((await server.calls[0].requestBodyJson).thinking).toEqual({
      type: 'adaptive',
      display: 'updates',
      block_binding: { prefix_mismatch_behavior: 'error' },
    });
    expect(server.calls[0].requestHeaders['anthropic-beta']).toContain(
      'thinking-display-updates-2026-08-18',
    );
  });

  it('streams titles, estimated token increments, and the signature separately', async () => {
    streamBlock(
      { type: 'thinking', thinking: '' },
      [
        {
          type: 'thinking_delta',
          thinking: 'Checking\n',
          estimated_tokens: null,
        },
        { type: 'thinking_delta', thinking: '', estimated_tokens: 128 },
        { type: 'signature_delta', signature: 'sig' },
      ],
      'end_turn',
    );
    const { stream } = await model.doStream({
      prompt,
      providerOptions: {
        anthropic: { thinking: { type: 'adaptive', display: 'titles' } },
      },
    });
    const parts = await convertReadableStreamToArray(stream);
    expect((await server.calls[0].requestBodyJson).thinking).toEqual({
      type: 'adaptive',
      display: 'titles',
      block_binding: binding,
    });
    expect(server.calls[0].requestHeaders['anthropic-beta'].split(',')).toEqual(
      expect.arrayContaining([
        'thinking-display-titles-2026-12-01',
        'thinking-token-count-2026-05-13',
        'thinking-binding-controls-2026-08-01',
      ]),
    );
    expect(parts.filter(part => part.type === 'reasoning-delta')).toEqual([
      { type: 'reasoning-delta', id: '0', delta: 'Checking\n' },
      {
        type: 'reasoning-delta',
        id: '0',
        delta: '',
        providerMetadata: { anthropic: { estimatedTokens: 128 } },
      },
      {
        type: 'reasoning-delta',
        id: '0',
        delta: '',
        providerMetadata: { anthropic: { signature: 'sig' } },
      },
    ]);
  });
});

describe('schema enforcement', () => {
  const model = provider('claude-opus-5-6');
  const item = { type: 'string', nullable: false } as const;
  const tool: LanguageModelV2FunctionTool = {
    type: 'function',
    name: 'lookup',
    providerOptions: { anthropic: { strict: true } },
    inputSchema: {
      type: 'object',
      properties: { item },
      additionalProperties: false,
    },
  };
  const call = { type: 'tool_use', id: 'tool', name: 'lookup', input: {} };

  const optionalSchema = (count: number) => ({
    type: 'object' as const,
    properties: Object.fromEntries(
      Array.from({ length: count }, (_, i) => [`field${i}`, item]),
    ),
    additionalProperties: false,
  });
  const dictionarySchema: LanguageModelV2FunctionTool['inputSchema'] = {
    type: 'object',
    properties: {
      action: { type: 'string', enum: ['read', 'write'] },
      labels: { type: 'object', additionalProperties: { type: 'string' } },
    },
    required: ['action'],
    additionalProperties: false,
  };

  it('keeps strict mode at the limit and preserves non-strict dictionaries', async () => {
    respond();
    const result = await model.doGenerate({
      prompt,
      tools: [
        { ...tool, inputSchema: optionalSchema(10) },
        {
          ...tool,
          name: 'label',
          providerOptions: { anthropic: { strict: false } },
          inputSchema: dictionarySchema,
        },
      ],
    });
    const { tools } = await server.calls[0].requestBodyJson;
    expect(tools[0].strict).toBe(true);
    expect(tools[1].strict).toBeUndefined();
    expect(tools[1].input_schema).toEqual(dictionarySchema);
    expect(result.warnings).toEqual([]);
  });

  describe.each(['doGenerate', 'doStream'] as const)('%s', method => {
    it.each([
      ['open object', dictionarySchema],
      [
        'recursive reference',
        { type: 'object', properties: { child: { $ref: '#' } } },
      ],
      ['11 optional properties', optionalSchema(11)],
      ['25 optional properties', optionalSchema(25)],
    ] as const)(
      'rejects a strict schema with %s before sending a request',
      async (reason, inputSchema) => {
        await expect(
          model[method]({
            prompt,
            tools: [tool, { ...tool, name: 'label', inputSchema }],
          }),
        ).rejects.toMatchObject({
          name: 'AI_UnsupportedFunctionalityError',
          functionality: 'tools.label.strict',
          message: expect.stringContaining(reason),
        });
        expect(server.calls).toHaveLength(0);
      },
    );
  });

  it('preserves and sanitizes definitions referenced by a strict tool', async () => {
    respond();
    await model.doGenerate({
      prompt,
      tools: [
        {
          ...tool,
          inputSchema: {
            $ref: '#/definitions/Lookup',
            definitions: { Lookup: tool.inputSchema },
          },
        },
      ],
    });
    const body = await server.calls[0].requestBodyJson;
    expect(body.tools[0].input_schema).toEqual({
      $ref: '#/definitions/Lookup',
      definitions: {
        Lookup: {
          type: 'object',
          properties: { item: { type: 'string' } },
          additionalProperties: false,
        },
      },
    });
  });

  it('sanitizes strict tool schemas and discards failed text and calls', async () => {
    respond(
      [{ type: 'text', text: '{"item":' }, call],
      'schema_enforcement_failed',
    );
    const result = await model.doGenerate({
      prompt,
      tools: [tool],
      toolChoice: { type: 'required' },
    });
    const body = await server.calls[0].requestBodyJson;
    expect(body.tools[0].strict).toBe(true);
    expect(body.tools[0].input_schema.properties.item).toEqual({
      type: 'string',
    });
    expect(body.tool_choice).toEqual({ type: 'auto' });
    expect(result.content).toEqual([]);
    expect(result.finishReason).toBe('error');
    expect(result.providerMetadata?.anthropic.rawFinishReason).toBe(
      'schema_enforcement_failed',
    );
  });

  it('withholds non-strict calls when native output fails enforcement', async () => {
    streamBlock(
      call,
      [{ type: 'input_json_delta', partial_json: '{}' }],
      'schema_enforcement_failed',
    );
    const { stream } = await model.doStream({
      prompt,
      tools: [{ ...tool, providerOptions: undefined }],
      responseFormat: {
        type: 'json',
        schema: { type: 'object', properties: {}, additionalProperties: false },
      },
    });
    const parts = await convertReadableStreamToArray(stream);
    expect(parts.some(part => part.type === 'tool-input-delta')).toBe(true);
    expect(parts.some(part => part.type === 'tool-call')).toBe(false);
    expect(parts[parts.length - 1]).toMatchObject({
      type: 'finish',
      finishReason: 'error',
      providerMetadata: {
        anthropic: { rawFinishReason: 'schema_enforcement_failed' },
      },
    });
  });

  it.each([
    ['schema_enforcement_failed', 'error', 0],
    ['tool_use', 'tool-calls', 1],
    ['stop_sequence', 'stop', 1],
    ['end_turn', 'stop', 1],
    ['max_tokens', 'length', 1],
  ] as const)(
    'checks %s before releasing a strict tool call',
    async (stopReason, unified, count) => {
      streamBlock(
        call,
        [{ type: 'input_json_delta', partial_json: '{}' }],
        stopReason,
      );
      const { stream } = await model.doStream({ prompt, tools: [tool] });
      const parts = await convertReadableStreamToArray(stream);
      expect(parts.filter(part => part.type === 'tool-call')).toHaveLength(
        count,
      );
      expect(parts[parts.length - 1]).toMatchObject({
        type: 'finish',
        finishReason: unified,
      });
    },
  );
});
