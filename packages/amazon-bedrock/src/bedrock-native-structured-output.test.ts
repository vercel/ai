import type { JSONSchema7, LanguageModelV2CallOptions } from '@ai-sdk/provider';
import { describe, expect, it } from 'vitest';
import { BedrockChatLanguageModel } from './bedrock-chat-language-model';

const SCHEMA: JSONSchema7 = {
  type: 'object',
  properties: { answer: { type: 'string' } },
  required: ['answer'],
  additionalProperties: false,
};

async function generate(
  modelId: string,
  schema: JSONSchema7,
  withTools = false,
  options: Partial<LanguageModelV2CallOptions> = {},
  method: 'doGenerate' | 'doStream' = 'doGenerate',
) {
  let body: Record<string, any> = {};
  const model = new BedrockChatLanguageModel(modelId, {
    baseUrl: () => 'https://bedrock-runtime.us-east-1.amazonaws.com',
    headers: {},
    generateId: () => 'test-id',
    fetch: async (_url, init) => {
      body = JSON.parse(String(init?.body));
      if (method === 'doStream') {
        return new Response(new Uint8Array());
      }
      return new Response(
        JSON.stringify({
          output: {
            message: {
              role: 'assistant',
              content: [{ text: '{"answer":"42"}' }],
            },
          },
          usage: { inputTokens: 10, outputTokens: 20, totalTokens: 30 },
          stopReason: 'end_turn',
        }),
        { headers: { 'content-type': 'application/json' } },
      );
    },
  });
  const call: LanguageModelV2CallOptions = {
    prompt: [{ role: 'user', content: [{ type: 'text', text: 'Hello' }] }],
    responseFormat: { type: 'json', schema },
    ...(withTools
      ? { tools: [{ type: 'function', name: 'lookup', inputSchema: SCHEMA }] }
      : {}),
    ...options,
  };
  if (method === 'doStream') {
    const result = await model.doStream(call);
    await result.stream.cancel();
  } else {
    await model.doGenerate(call);
  }
  return body;
}

describe('Claude 5 structured outputs through Converse', () => {
  it('discards failed text and calls while retaining reasoning', async () => {
    const model = new BedrockChatLanguageModel('anthropic.claude-opus-5-6', {
      baseUrl: () => 'https://bedrock-runtime.us-east-1.amazonaws.com',
      headers: {},
      generateId: () => 'test-id',
      fetch: async () =>
        Response.json({
          output: {
            message: {
              role: 'assistant',
              content: [
                { reasoningContent: { reasoningText: { text: 'Checking' } } },
                { text: '{"answer":' },
                { toolUse: { toolUseId: 'call', name: 'lookup', input: {} } },
              ],
            },
          },
          usage: { inputTokens: 1, outputTokens: 2, totalTokens: 3 },
          stopReason: 'schema_enforcement_failed',
        }),
    });
    const result = await model.doGenerate({
      prompt: [{ role: 'user', content: [{ type: 'text', text: 'Hello' }] }],
      responseFormat: { type: 'json', schema: SCHEMA },
    });
    expect(result.finishReason).toBe('error');
    expect(result.providerMetadata?.bedrock.rawFinishReason).toBe(
      'schema_enforcement_failed',
    );
    expect(result.content).toEqual([{ type: 'reasoning', text: 'Checking' }]);
  });

  describe.each(['doGenerate', 'doStream'] as const)(
    '%s fallback tool restrictions',
    method => {
      it.each([
        [{ type: 'none' }, ['json']],
        [{ type: 'tool', toolName: 'lookup' }, ['lookup', 'json']],
        [{ type: 'auto' }, ['lookup', 'unused', 'json']],
        [{ type: 'required' }, ['lookup', 'unused', 'json']],
      ] satisfies Array<
        [NonNullable<LanguageModelV2CallOptions['toolChoice']>, string[]]
      >)(
        'preserves caller tool choice %j',
        async (toolChoice, expectedNames) => {
          const body = await generate(
            'anthropic.claude-opus-5',
            { type: 'object', additionalProperties: true },
            false,
            {
              toolChoice,
              tools: [
                { type: 'function', name: 'lookup', inputSchema: SCHEMA },
                { type: 'function', name: 'unused', inputSchema: SCHEMA },
              ],
            },
            method,
          );
          expect(
            body.additionalModelRequestFields?.output_config,
          ).toBeUndefined();
          expect(
            body.toolConfig.tools.map(
              (tool: { toolSpec: { name: string } }) => tool.toolSpec.name,
            ),
          ).toEqual(expectedNames);
        },
      );
    },
  );

  it.each([
    'anthropic.claude-opus-5',
    'anthropic.claude-opus-5-5',
    'anthropic.claude-opus-5-6',
    'us.anthropic.claude-sonnet-5-6',
    'anthropic.claude-sonnet-5',
    'anthropic.claude-sonnet-5-5',
    'anthropic.claude-haiku-5-5',
  ])(
    'uses native output alongside user tools for %s in auto mode',
    async modelId => {
      const body = await generate(modelId, SCHEMA, true);
      expect(body.additionalModelRequestFields?.output_config?.format).toEqual({
        type: 'json_schema',
        schema: SCHEMA,
      });
      expect(body.toolConfig.tools).toEqual([
        expect.objectContaining({
          toolSpec: expect.objectContaining({ name: 'lookup' }),
        }),
      ]);
    },
  );

  describe.each([
    ['an open object', { type: 'object', additionalProperties: true }],
    [
      'a recursive reference',
      {
        type: 'object',
        properties: { child: { $ref: '#' } },
        required: ['child'],
        additionalProperties: false,
      },
    ],
    [
      'too many optional properties',
      {
        type: 'object',
        properties: Object.fromEntries(
          Array.from({ length: 11 }, (_, i) => [`f${i}`, { type: 'string' }]),
        ),
        additionalProperties: false,
      },
    ],
  ] as Array<[string, JSONSchema7]>)('fallback for %s', (_name, schema) => {
    it('preserves the JSON tool on models that accept forced tool use', async () => {
      const body = await generate('anthropic.claude-opus-5', schema);
      expect(body.additionalModelRequestFields?.output_config).toBeUndefined();
      expect(body.toolConfig.toolChoice).toEqual({ any: {} });
      expect(body.toolConfig.tools[0].toolSpec).toMatchObject({
        name: 'json',
        inputSchema: { json: schema },
      });
    });

    it('preserves JSON instructions on models that reject forced tool use', async () => {
      const body = await generate('anthropic.claude-sonnet-5-5', schema);
      expect(body.additionalModelRequestFields?.output_config).toBeUndefined();
      expect(body.toolConfig).toBeUndefined();
      expect(body.system[0].text).toContain(JSON.stringify(schema));
    });
  });
});

describe.each(['us.anthropic.claude-opus-5-6', 'anthropic.claude-sonnet-5-6'])(
  '%s',
  modelId => {
    it('uses adaptive thinking and prefix recovery instead of a thinking budget', async () => {
      const body = await generate(modelId, SCHEMA, false, {
        maxOutputTokens: 4096,
        providerOptions: {
          bedrock: {
            reasoningConfig: { type: 'enabled', budgetTokens: 2048 },
            anthropicBeta: ['other-beta'],
          },
        },
      });
      expect(body.inferenceConfig.maxTokens).toBe(4096);
      expect(body.additionalModelRequestFields).toMatchObject({
        thinking: {
          type: 'adaptive',
          block_binding: { prefix_mismatch_behavior: 'drop_block' },
        },
        anthropic_beta: ['other-beta', 'thinking-binding-controls-2026-08-01'],
      });
    });

    it('keeps explicit prefix errors and deduplicates the binding beta', async () => {
      const fields = {
        thinking: {
          display: 'summarized',
          block_binding: { prefix_mismatch_behavior: 'error' },
        },
        anthropic_beta: ['other-beta', 'thinking-binding-controls-2026-08-01'],
      };
      const body = await generate(modelId, SCHEMA, false, {
        providerOptions: { bedrock: { additionalModelRequestFields: fields } },
      });
      expect(body.additionalModelRequestFields).toMatchObject({
        ...fields,
        thinking: { ...fields.thinking, type: 'adaptive' },
      });
    });

    it('preserves local $defs referenced by a strict tool', async () => {
      const inputSchema = { $ref: '#/$defs/Lookup', $defs: { Lookup: SCHEMA } };
      const body = await generate(modelId, SCHEMA, false, {
        tools: [
          {
            type: 'function',
            name: 'lookup',
            providerOptions: { bedrock: { strict: true } },
            inputSchema,
          },
        ],
      });
      expect(body.toolConfig.tools[0].toolSpec.inputSchema.json).toEqual(
        inputSchema,
      );
    });

    it('sanitizes strict schemas and uses auto choice for the named tool', async () => {
      const item = { type: 'string', nullable: false } as const;
      const body = await generate(modelId, SCHEMA, false, {
        tools: [
          { type: 'function', name: 'unused', inputSchema: SCHEMA },
          {
            type: 'function',
            name: 'lookup',
            providerOptions: { bedrock: { strict: true } },
            inputSchema: { type: 'object', properties: { item } },
          },
        ],
        toolChoice: { type: 'tool', toolName: 'lookup' },
      });
      expect(body.toolConfig.toolChoice).toEqual({ auto: {} });
      expect(body.toolConfig.tools).toEqual([
        {
          toolSpec: {
            name: 'lookup',
            strict: true,
            inputSchema: {
              json: {
                type: 'object',
                properties: { item: { type: 'string' } },
                additionalProperties: false,
              },
            },
          },
        },
      ]);
    });
  },
);
