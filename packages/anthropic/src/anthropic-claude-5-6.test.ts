import type {
  LanguageModelV3FunctionTool,
  LanguageModelV3Prompt,
} from '@ai-sdk/provider';
import { convertReadableStreamToArray } from '@ai-sdk/provider-utils/test';
import { createTestServer } from '@ai-sdk/test-server/with-vitest';
import { describe, expect, it } from 'vitest';
import { getModelCapabilities } from './anthropic-messages-language-model';
import { createAnthropic } from './index';

const url = 'https://api.anthropic.com/v1/messages';
const server = createTestServer({ [url]: {} });
const provider = createAnthropic({ apiKey: 'test-api-key' });
const prompt: LanguageModelV3Prompt = [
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
      rejectsForcedToolUse: true,
      supportsStructuredOutput: true,
      rejectsSamplingParameters: true,
      isKnownModel: true,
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
  ])(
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
        { feature: 'providerOptions.anthropic.thinking' },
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
  const tool: LanguageModelV3FunctionTool = {
    type: 'function',
    name: 'lookup',
    strict: true,
    inputSchema: {
      type: 'object',
      properties: {
        item: { type: 'string', pattern: '^[A-Z]+$', maxLength: 12 },
        quantity: { type: 'integer', minimum: 1, maximum: 10 },
      },
      additionalProperties: false,
    },
  };
  const call = { type: 'tool_use', id: 'tool', name: 'lookup', input: {} };

  it('keeps supported strict constraints and discards failed text and calls', async () => {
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
    expect(body.tools[0].input_schema.properties).toEqual({
      item: { type: 'string', pattern: '^[A-Z]+$', maxLength: 12 },
      quantity: { type: 'integer', description: 'minimum: 1; maximum: 10.' },
    });
    expect(result.warnings).toContainEqual({
      type: 'compatibility',
      feature: 'tools.lookup.inputSchema',
      details: expect.stringMatching(/minimum.*maximum.*validat/i),
    });
    expect(body.tool_choice).toEqual({ type: 'auto' });
    expect(result.content).toEqual([]);
    expect(result.finishReason).toEqual({
      unified: 'error',
      raw: 'schema_enforcement_failed',
    });
  });

  it.each(['claude-sonnet-5-5', 'claude-sonnet-5-6'])(
    'adapts strict tools but preserves non-strict schemas on %s',
    async modelId => {
      respond();
      await provider(modelId).doGenerate({
        prompt,
        tools: [tool, { ...tool, name: 'other', strict: false }],
      });
      const { tools } = await server.calls[0].requestBodyJson;
      expect(tools[0].input_schema.properties.quantity).toEqual({
        type: 'integer',
        description: 'minimum: 1; maximum: 10.',
      });
      expect(tools[1].input_schema).toEqual(tool.inputSchema);
      expect(tool.inputSchema.properties?.quantity).toHaveProperty(
        'minimum',
        1,
      );
    },
  );

  it('rejects strict maps before sending a request', async () => {
    await expect(
      model.doGenerate({
        prompt,
        tools: [
          {
            ...tool,
            inputSchema: {
              type: 'object',
              additionalProperties: { type: 'string' },
            },
          },
        ],
      }),
    ).rejects.toMatchObject({ functionality: 'tools.lookup.strict' });
    expect(server.calls).toHaveLength(0);
  });

  it('ignores unsupported schemas omitted by the named tool fallback', async () => {
    respond();
    await model.doGenerate({
      prompt,
      tools: [
        tool,
        {
          ...tool,
          name: 'unused',
          inputSchema: { type: 'object', additionalProperties: true },
        },
      ],
      toolChoice: { type: 'tool', toolName: tool.name },
    });
    expect((await server.calls[0].requestBodyJson).tools).toMatchObject([
      { name: tool.name },
    ]);
  });

  it('adapts strict tools added by value during the conversation', async () => {
    respond();
    await model.doGenerate({
      providerOptions: { anthropic: { allowInlineToolDefinitions: true } },
      prompt: [
        ...prompt,
        {
          role: 'system',
          content: '',
          providerOptions: {
            anthropic: {
              toolChanges: [
                {
                  type: 'tool_addition',
                  tool: {
                    type: 'function',
                    name: 'lookup',
                    strict: true,
                    inputSchema: {
                      type: 'object',
                      properties: {
                        count: { type: 'integer', minimum: 1, nullable: false },
                      },
                    },
                  },
                },
              ],
            },
          },
        },
      ],
    });
    const { messages } = await server.calls[0].requestBodyJson;
    expect(
      messages[1].content[0].tool.definition.input_schema.properties.count,
    ).toEqual({
      type: 'integer',
      description: 'minimum: 1.',
    });
  });

  it.each([
    ['schema_enforcement_failed', 'error', 0],
    ['tool_use', 'tool-calls', 1],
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
      expect(parts[0]).toMatchObject({
        type: 'stream-start',
        warnings: [
          { type: 'compatibility', feature: 'tools.lookup.inputSchema' },
        ],
      });
      expect(parts.filter(part => part.type === 'tool-call')).toHaveLength(
        count,
      );
      expect(parts.at(-1)).toMatchObject({
        type: 'finish',
        finishReason: { unified, raw: stopReason },
      });
    },
  );
});
