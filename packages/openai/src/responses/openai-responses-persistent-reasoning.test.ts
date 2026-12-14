import type { LanguageModelV4CallOptions } from '@ai-sdk/provider';
import { convertReadableStreamToArray } from '@ai-sdk/provider-utils/test';
import { createTestServer } from '@ai-sdk/test-server/with-vitest';
import { describe, expect, it } from 'vitest';
import { createOpenAI } from '../openai-provider';

const modelId = 'gpt-6.3-astra';
const url = 'https://api.openai.com/v1/responses';
const openai = createOpenAI({ apiKey: 'test-key' });
const persistentReasoning = { deadline: '24h' } as const;
const prompt: LanguageModelV4CallOptions['prompt'] = [
  { role: 'user', content: [{ type: 'text', text: 'Make a schedule.' }] },
];
const deadline = '2026-12-08T14:00:00Z';
const timingItems = [
  { type: 'reasoning_deadline', id: 'rd_1', deadline, reason: 'activated' },
  {
    type: 'current_time_reminder',
    id: 'ctr_1',
    current_time: '2026-12-07T14:00:00Z',
  },
  { type: 'clock_call', id: 'cc_1', call_id: 'call_1' },
  {
    type: 'clock_call_output',
    id: 'cco_1',
    call_id: 'call_1',
    output: '2026-12-07T14:20:00Z',
  },
];
const response = { id: 'resp_1', model: modelId, created_at: 0 };

const request = {
  prompt,
  providerOptions: { openai: { persistentReasoning } },
};

function sse(event: object) {
  return `data: ${JSON.stringify(event)}\n\n`;
}

describe('OpenAI Responses persistent reasoning', () => {
  const server = createTestServer({ [url]: {} });

  it('adds the hosted clock alongside user tools and returns the deadline without exposing clock calls', async () => {
    server.urls[url].response = {
      type: 'json-value',
      body: {
        ...response,
        output: [
          ...timingItems,
          {
            type: 'message',
            id: 'msg_1',
            role: 'assistant',
            content: [{ type: 'output_text', text: 'Done', annotations: [] }],
          },
        ],
      },
    };

    const result = await openai.responses(modelId).doGenerate({
      ...request,
      tools: [
        { type: 'function', name: 'calendar', inputSchema: { type: 'object' } },
      ],
    });
    const body = await server.calls[0].requestBodyJson;
    expect(body).toMatchObject({
      model: modelId,
      tools: [{ type: 'function', name: 'calendar' }, { type: 'clock' }],
    });
    expect(body.reasoning).toEqual({
      experimental: { persistent: { deadline: '24h' } },
    });
    expect(result.content).toEqual([
      expect.objectContaining({ type: 'text', text: 'Done' }),
    ]);
    expect(result.providerMetadata?.openai).toEqual({
      responseId: 'resp_1',
      reasoningDeadline: { deadline, reason: 'activated' },
    });
  });

  it('repeats the settings on a stored continuation and surfaces an expired deadline on the stream', async () => {
    server.urls[url].response = {
      type: 'stream-chunks',
      chunks: [
        sse({ type: 'response.created', response }),
        ...timingItems.flatMap((item, output_index) => [
          sse({ type: 'response.output_item.added', output_index, item }),
          sse({ type: 'response.output_item.done', output_index, item }),
        ]),
        sse({
          type: 'response.incomplete',
          response: {
            ...response,
            incomplete_details: { reason: 'reasoning_deadline_exceeded' },
          },
        }),
      ],
    };

    const { stream } = await openai.responses(modelId).doStream({
      ...request,
      providerOptions: {
        openai: { persistentReasoning, previousResponseId: 'resp_previous' },
      },
    });
    expect(await server.calls[0].requestBodyJson).toMatchObject({
      previous_response_id: 'resp_previous',
      input: [
        {
          role: 'user',
          content: [{ type: 'input_text', text: 'Make a schedule.' }],
        },
      ],
      stream: true,
      tools: [{ type: 'clock' }],
      reasoning: { experimental: { persistent: { deadline: '24h' } } },
    });
    const parts = await convertReadableStreamToArray(stream);
    expect(parts.map(part => part.type)).toEqual([
      'stream-start',
      'response-metadata',
      'finish',
    ]);
    expect(parts.at(-1)).toMatchObject({
      finishReason: {
        unified: 'interrupted',
        raw: 'reasoning_deadline_exceeded',
      },
      providerMetadata: {
        openai: { reasoningDeadline: { deadline, reason: 'activated' } },
      },
    });
  });

  it('does not change ordinary Astra requests', async () => {
    server.urls[url].response = {
      type: 'json-value',
      body: { ...response, output: [] },
    };
    await openai.responses(modelId).doGenerate({
      prompt,
      providerOptions: { openai: { reasoningEffort: 'high' } },
    });
    const body = await server.calls[0].requestBodyJson;
    expect(body.reasoning).toEqual({ effort: 'high', summary: 'detailed' });
    expect(body).not.toHaveProperty('tools');
  });

  it.each([
    { store: false },
    { conversation: 'conv_1' },
    { truncation: 'auto' },
    { truncation: 'disabled' },
    { reasoningMode: 'pro' },
    { reasoningEffort: 'high' },
    { reasoningEffortUpdate: 'high' },
    { persistentReasoning: { deadline: '12h' } },
  ])('rejects incompatible OpenAI options %j before sending', async options => {
    const invalidRequest: LanguageModelV4CallOptions = {
      prompt,
      providerOptions: { openai: { persistentReasoning, ...options } },
    };
    await expect(
      openai.responses(modelId).doGenerate(invalidRequest),
    ).rejects.toThrow();
    expect(server.calls).toHaveLength(0);
  });

  it('rejects SDK-level and message-level fixed reasoning effort', async () => {
    const model = openai.responses(modelId);
    await expect(
      model.doGenerate({ ...request, reasoning: 'high' }),
    ).rejects.toThrow(/Omit fixed reasoning effort/);
    await expect(
      model.doGenerate({
        ...request,
        prompt: [
          {
            role: 'system',
            content: '',
            providerOptions: { openai: { reasoningEffortUpdate: 'high' } },
          },
          ...prompt,
        ],
      }),
    ).rejects.toThrow(/message-level reasoning effort/);
    expect(server.calls).toHaveLength(0);
  });

  it('rejects persistent reasoning on other models', async () => {
    await expect(
      openai.responses('gpt-6.2-astra').doGenerate(request),
    ).rejects.toThrow(/GPT-6\.3 Astra/);
    expect(server.calls).toHaveLength(0);
  });
});
