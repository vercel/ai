import {
  APICallError,
  type LanguageModelV4CallOptions,
  type LanguageModelV4FunctionTool,
} from '@ai-sdk/provider';
import {
  WORKFLOW_DESERIALIZE,
  WORKFLOW_SERIALIZE,
} from '@ai-sdk/provider-utils';
import { convertReadableStreamToArray } from '@ai-sdk/provider-utils/test';
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { SubquadraticChatLanguageModel } from './subquadratic-chat-language-model';
import { createSubquadratic } from './subquadratic-provider';

const chatFixture = JSON.parse(
  readFileSync('src/__fixtures__/chat-completion.json', 'utf8'),
);
const streamFixture = readFileSync(
  'src/__fixtures__/chat-completion-stream.txt',
  'utf8',
);
const encryptedChatFixture = JSON.parse(
  readFileSync(
    'src/__fixtures__/chat-completion-encrypted-reasoning.json',
    'utf8',
  ),
);
const encryptedStreamFixture = readFileSync(
  'src/__fixtures__/chat-completion-encrypted-reasoning-stream.txt',
  'utf8',
);
const encryptedStreamTrace =
  /"reasoning":"(rt1\.[^"]+)"/.exec(encryptedStreamFixture)?.[1] ?? '';

const prompt: LanguageModelV4CallOptions['prompt'] = [
  {
    role: 'user',
    content: [
      { type: 'text', text: 'What is 17*23? Reply with only the number.' },
    ],
  },
];

const tools: LanguageModelV4FunctionTool[] = ['weather', 'time'].map(name => ({
  type: 'function',
  name,
  inputSchema: { type: 'object', properties: {} },
}));

function createModel(
  response: () => Response = () => Response.json(chatFixture),
) {
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockImplementation(async () => response());
  return {
    model: createSubquadratic({ apiKey: 'test-key', fetch })('subq-savant-1.4'),
    fetch,
  };
}

async function prepare(options: Partial<LanguageModelV4CallOptions>) {
  const { model, fetch } = createModel();
  const { warnings } = await model.doGenerate({ prompt, ...options });
  return {
    body: JSON.parse(fetch.mock.calls[0][1]?.body as string),
    warnings,
  };
}

describe('request body', () => {
  it('omits a temperature other than 1 with a warning and keeps 1', async () => {
    const omitted = await prepare({ temperature: 0.2 });
    expect(omitted.body).not.toHaveProperty('temperature');
    expect(omitted.warnings).toContainEqual({
      type: 'unsupported',
      feature: 'temperature',
      details: 'SubQ only supports a temperature of 1. temperature is omitted.',
    });

    const kept = await prepare({ temperature: 1 });
    expect(kept.body.temperature).toBe(1);
    expect(kept.warnings).toEqual([]);
  });

  it.each([
    ['minimal', 'low'],
    ['low', 'low'],
    ['medium', 'high'],
    ['high', 'high'],
    ['xhigh', 'max'],
    ['max', 'max'],
    ['none', 'low'],
  ] as const)('maps reasoning %s to effort %s', async (reasoning, effort) => {
    const { body, warnings } = await prepare({ reasoning });
    expect(body.reasoning_effort).toBe(effort);
    expect(warnings).toEqual(
      reasoning === effort
        ? []
        : [
            {
              type: 'compatibility',
              feature: 'reasoning',
              details: `reasoning "${reasoning}" is not directly supported by this model. mapped to effort "${effort}".`,
            },
          ],
    );
  });

  it('omits reasoning effort by default and sends the provider option unchanged', async () => {
    expect(await prepare({})).not.toHaveProperty('body.reasoning_effort');
    const { body } = await prepare({
      reasoning: 'max',
      providerOptions: { subquadratic: { reasoningEffort: 'medium' } },
    });
    expect(body.reasoning_effort).toBe('medium');
  });

  it('keeps auto and none tool choice unchanged', async () => {
    for (const type of ['auto', 'none'] as const) {
      const { body, warnings } = await prepare({
        tools,
        toolChoice: { type },
      });
      expect(body.tool_choice).toBe(type);
      expect(body.tools).toHaveLength(2);
      expect(warnings).toEqual([]);
    }
  });

  it('sends required tool choice as auto with a warning', async () => {
    const { body, warnings } = await prepare({
      tools,
      toolChoice: { type: 'required' },
    });
    expect(body.tool_choice).toBe('auto');
    expect(body.tools).toHaveLength(2);
    expect(warnings).toEqual([
      {
        type: 'unsupported',
        feature: 'toolChoice',
        details: expect.stringContaining("Using 'auto' instead."),
      },
    ]);
  });

  it('sends only the named tool with auto tool choice and a warning', async () => {
    const { body, warnings } = await prepare({
      tools,
      toolChoice: { type: 'tool', toolName: 'time' },
    });
    expect(body.tool_choice).toBe('auto');
    expect(body.tools).toEqual([
      expect.objectContaining({
        type: 'function',
        function: expect.objectContaining({ name: 'time' }),
      }),
    ]);
    expect(warnings).toEqual([
      {
        type: 'unsupported',
        feature: 'toolChoice',
        details: expect.stringContaining(
          "Only the 'time' tool is sent with 'auto' tool choice.",
        ),
      },
    ]);
  });

  it('sends a strict JSON schema response format', async () => {
    const schema = {
      type: 'object' as const,
      properties: { answer: { type: 'number' as const } },
      required: ['answer'],
      additionalProperties: false,
    };
    const { body } = await prepare({
      responseFormat: { type: 'json', schema },
    });
    expect(body.response_format).toEqual({
      type: 'json_schema',
      json_schema: { schema, strict: true, name: 'response' },
    });
  });
});

describe('response', () => {
  it('returns content, reasoning, and usage from a generate response', async () => {
    const result = await createModel().model.doGenerate({ prompt });
    expect(result.content).toEqual([
      { type: 'reasoning', text: '17*23 = 391.' },
      { type: 'text', text: '391' },
    ]);
    expect(result.finishReason).toMatchObject({ unified: 'stop' });
    expect(result.usage).toEqual({
      inputTokens: {
        total: 114,
        noCache: 114,
        cacheRead: 0,
        cacheWrite: undefined,
      },
      outputTokens: { total: 10, text: 3, reasoning: 7 },
      raw: chatFixture.usage,
    });
  });

  it('counts cached tokens as part of the prompt tokens', async () => {
    const usage = {
      prompt_tokens: 7242,
      completion_tokens: 25,
      total_tokens: 7267,
      prompt_tokens_details: { cached_tokens: 7168 },
      completion_tokens_details: { reasoning_tokens: 22 },
    };
    const result = await createModel(() =>
      Response.json({ ...chatFixture, usage }),
    ).model.doGenerate({ prompt });
    expect(result.usage).toMatchObject({
      inputTokens: { total: 7242, noCache: 74, cacheRead: 7168 },
      outputTokens: { total: 25, text: 3, reasoning: 22 },
    });
  });

  it('streams reasoning, text, and usage and requests stream usage', async () => {
    const { model, fetch } = createModel(
      () =>
        new Response(streamFixture, {
          headers: { 'content-type': 'text/event-stream' },
        }),
    );
    const { stream } = await model.doStream({ prompt });
    const parts = await convertReadableStreamToArray(stream);

    expect(JSON.parse(fetch.mock.calls[0][1]?.body as string)).toMatchObject({
      stream: true,
      stream_options: { include_usage: true },
    });
    expect(
      parts.flatMap(part =>
        part.type === 'reasoning-delta' || part.type === 'text-delta'
          ? [[part.type, part.delta]]
          : [],
      ),
    ).toEqual([
      ['reasoning-delta', '17*23 = 391.'],
      ['text-delta', '391'],
    ]);
    expect(parts.find(part => part.type === 'finish')).toMatchObject({
      finishReason: { unified: 'stop' },
      usage: {
        inputTokens: { total: 113, noCache: 113, cacheRead: 0 },
        outputTokens: { total: 10, text: 3, reasoning: 7 },
      },
    });
  });

  it('returns an encrypted reasoning trace as provider metadata', async () => {
    const result = await createModel(() =>
      Response.json(encryptedChatFixture),
    ).model.doGenerate({ prompt });
    expect(result.content).toEqual([
      {
        type: 'reasoning',
        text: '',
        providerMetadata: {
          subquadratic: {
            encryptedContent: encryptedChatFixture.choices[0].message.reasoning,
          },
        },
      },
      { type: 'text', text: '391' },
    ]);
    expect(result.usage.outputTokens).toEqual({
      total: 10,
      text: 3,
      reasoning: 7,
    });
  });

  it.each([
    ['in one chunk', 1, encryptedStreamFixture],
    [
      'split across chunks',
      2,
      encryptedStreamFixture.replace(
        `"delta":{"content":"391","reasoning":"${encryptedStreamTrace}"},"finish_reason":"stop"`,
        `"delta":{"reasoning":"${encryptedStreamTrace.slice(0, 9)}"},"finish_reason":null,"logprobs":null}]}\n\ndata: {"id":"chatcmpl-split","object":"chat.completion.chunk","created":1796072231,"model":"subq-savant-1.4","choices":[{"index":0,"delta":{"content":"391","reasoning":"${encryptedStreamTrace.slice(9)}"},"finish_reason":"stop"`,
      ),
    ],
  ])(
    'streams an encrypted reasoning trace %s as provider metadata',
    async (_, reasoningChunks, body) => {
      expect(body.match(/"reasoning":"/g)).toHaveLength(reasoningChunks);
      const { model } = createModel(
        () =>
          new Response(body, {
            headers: { 'content-type': 'text/event-stream' },
          }),
      );
      const { stream } = await model.doStream({ prompt });
      const parts = await convertReadableStreamToArray(stream);

      expect(parts.filter(part => part.type.startsWith('reasoning'))).toEqual([
        { type: 'reasoning-start', id: 'reasoning-0' },
        {
          type: 'reasoning-end',
          id: 'reasoning-0',
          providerMetadata: {
            subquadratic: { encryptedContent: encryptedStreamTrace },
          },
        },
      ]);
      expect(
        parts.flatMap(part => (part.type === 'text-delta' ? [part.delta] : [])),
      ).toEqual(['391']);
    },
  );

  it('sends an encrypted reasoning trace back as reasoning_content', async () => {
    const encryptedContent = encryptedChatFixture.choices[0].message.reasoning;
    const { body } = await prepare({
      prompt: [
        ...prompt,
        {
          role: 'assistant',
          content: [
            {
              type: 'reasoning',
              text: '',
              providerOptions: { subquadratic: { encryptedContent } },
            },
            { type: 'text', text: '391' },
          ],
        },
        {
          role: 'user',
          content: [{ type: 'text', text: 'And 17*24?' }],
        },
      ],
    });
    expect(body.messages[1]).toEqual({
      role: 'assistant',
      content: '391',
      reasoning_content: encryptedContent,
    });
  });

  it('restores the endpoint, authentication, and request transforms across workflow serialization', async () => {
    const { model, fetch } = createModel();
    const serialized = SubquadraticChatLanguageModel[WORKFLOW_SERIALIZE](
      model as SubquadraticChatLanguageModel,
    );
    expect(serialized.config.fetch).toBeUndefined();
    vi.stubGlobal('fetch', fetch);
    const restored = SubquadraticChatLanguageModel[WORKFLOW_DESERIALIZE]({
      modelId: serialized.modelId,
      config: serialized.config as unknown as Parameters<
        (typeof SubquadraticChatLanguageModel)[typeof WORKFLOW_DESERIALIZE]
      >[0]['config'],
    });

    const result = await restored.doGenerate({
      prompt,
      temperature: 0.2,
      reasoning: 'medium',
    });

    expect(restored).toMatchObject({
      provider: 'subquadratic.chat',
      modelId: 'subq-savant-1.4',
    });
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe('https://api.subq.ai/v1/chat/completions');
    expect(new Headers(init?.headers).get('authorization')).toBe(
      'Bearer test-key',
    );
    const body = JSON.parse(init?.body as string);
    expect(body).not.toHaveProperty('temperature');
    expect(body.reasoning_effort).toBe('high');
    expect(result.usage.inputTokens.total).toBe(114);
    vi.unstubAllGlobals();
  });

  it('surfaces OpenAI-style error messages', async () => {
    const { model } = createModel(() =>
      Response.json(
        {
          error: {
            message: "'temperature' must be 1.",
            type: 'invalid_request_error',
            code: 'unsupported_value',
            param: 'temperature',
          },
        },
        { status: 400 },
      ),
    );
    const result = model.doGenerate({ prompt });
    await expect(result).rejects.toBeInstanceOf(APICallError);
    await expect(result).rejects.toMatchObject({
      message: "'temperature' must be 1.",
      statusCode: 400,
    });
  });
});
