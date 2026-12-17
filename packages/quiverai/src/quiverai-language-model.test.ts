import {
  APICallError,
  InvalidArgumentError,
  type LanguageModelV4,
  type LanguageModelV4Prompt,
} from '@ai-sdk/provider';
import {
  WORKFLOW_DESERIALIZE,
  WORKFLOW_SERIALIZE,
  type FetchFunction,
} from '@ai-sdk/provider-utils';
import { convertReadableStreamToArray } from '@ai-sdk/provider-utils/test';
import { createTestServer } from '@ai-sdk/test-server/with-vitest';
import { describe, expect, it } from 'vitest';
import { streamText, StreamProviderError } from 'ai';
import { createQuiverAI } from './quiverai-provider';
import { QuiverAILanguageModel } from './quiverai-language-model';

const URL = 'https://api.quiver.ai/v1/responses';
const CUSTOM_URL = 'https://example.com/quiverai/responses';
const prompt: LanguageModelV4Prompt = [
  { role: 'user', content: [{ type: 'text', text: 'Create an icon.' }] },
];

const server = createTestServer({
  [URL]: {},
  [CUSTOM_URL]: {},
});

function createResponse({
  output,
  status = 'completed',
  incompleteReason,
}: {
  output: Array<Record<string, unknown>>;
  status?: string;
  incompleteReason?: string;
}) {
  return {
    id: 'resp_1',
    object: 'response',
    created_at: 1_700_000_000,
    model: 'arrow-2',
    status,
    ...(incompleteReason != null
      ? { incomplete_details: { reason: incompleteReason } }
      : {}),
    output,
    usage: {
      input_tokens: 20,
      input_tokens_details: {
        cached_tokens: 5,
        cache_write_tokens: 3,
      },
      output_tokens: 12,
      output_tokens_details: { reasoning_tokens: 4 },
      total_tokens: 32,
    },
  };
}

describe('QuiverAI language model', () => {
  it('forwards sampling settings for Arrow 2.5', async () => {
    server.urls[URL].response = {
      type: 'json-value',
      body: createResponse({ output: [] }),
    };
    const result = await createQuiverAI({ apiKey: 'test-api-key' })(
      'arrow-2.5',
    ).doGenerate({
      prompt,
      temperature: 0.4,
      topP: 0.9,
      presencePenalty: 0,
    });
    expect(await server.calls[0].requestBodyJson).toMatchObject({
      model: 'arrow-2.5',
      temperature: 0.4,
      top_p: 0.9,
      presence_penalty: 0,
    });
    expect(result.warnings).toEqual([]);
  });

  it.each(['doGenerate', 'doStream'] as const)(
    'omits sampling settings and preserves the Arrow 2.5 Telos output budget in %s',
    async method => {
      server.urls[URL].response =
        method === 'doGenerate'
          ? { type: 'json-value', body: createResponse({ output: [] }) }
          : { type: 'stream-chunks', chunks: ['data: [DONE]\n\n'] };
      const result = await createQuiverAI({ apiKey: 'test-api-key' })(
        'arrow-2.5-telos',
      )[method]({
        prompt,
        temperature: 0.4,
        topP: 0.9,
        presencePenalty: 0,
        maxOutputTokens: 125000,
      });
      const body = await server.calls[0].requestBodyJson;
      expect(body).toMatchObject({
        model: 'arrow-2.5-telos',
        max_output_tokens: 125000,
      });
      expect(body).not.toHaveProperty('temperature');
      expect(body).not.toHaveProperty('top_p');
      expect(body).not.toHaveProperty('presence_penalty');
      const warnings =
        'stream' in result
          ? (await convertReadableStreamToArray(result.stream)).find(
              part => part.type === 'stream-start',
            )?.warnings
          : result.warnings;
      expect(warnings).toEqual([
        { type: 'unsupported', feature: 'temperature' },
        { type: 'unsupported', feature: 'topP' },
        { type: 'unsupported', feature: 'presencePenalty' },
      ]);
    },
  );

  describe('workflow serialization', () => {
    function roundTripModel(model: LanguageModelV4) {
      const serialized = QuiverAILanguageModel[WORKFLOW_SERIALIZE](
        model as QuiverAILanguageModel,
      );
      return QuiverAILanguageModel[WORKFLOW_DESERIALIZE](
        JSON.parse(JSON.stringify(serialized)),
      );
    }

    it('preserves model settings, authentication, and QuiverAI request policy', async () => {
      server.urls[CUSTOM_URL].response = {
        type: 'json-value',
        body: createResponse({ output: [] }),
      };

      const model = roundTripModel(
        createQuiverAI({
          apiKey: 'test-api-key',
          baseURL: 'https://example.com/quiverai/',
          headers: { 'x-custom': 'custom-value' },
          fetch: () => {
            throw new Error('Custom fetch must not cross workflow boundaries.');
          },
        })('arrow-2-telos'),
      );

      expect(model).toBeInstanceOf(QuiverAILanguageModel);
      expect(model.modelId).toBe('arrow-2-telos');
      expect(model.provider).toBe('quiverai.responses');
      await expect(
        model.doGenerate({
          prompt,
          providerOptions: { quiverai: { reasoningEffort: 'max' } },
        }),
      ).rejects.toBeInstanceOf(InvalidArgumentError);

      const result = await model.doGenerate({
        prompt,
        providerOptions: { quiverai: { reasoningEffort: 'high' } },
        responseFormat: { type: 'json', schema: { type: 'object' } },
      });

      expect(result.warnings).toContainEqual({
        type: 'unsupported',
        feature: 'responseFormat',
      });
      expect(server.calls[0].requestUrl).toBe(CUSTOM_URL);
      expect(server.calls[0].requestHeaders).toMatchObject({
        authorization: 'Bearer test-api-key',
        'x-custom': 'custom-value',
      });
      expect(
        server.calls[0].requestUserAgent?.match(/ai-sdk-quiverai\//g),
      ).toHaveLength(1);
      const requestBody = await server.calls[0].requestBodyJson;
      expect(requestBody).toMatchObject({
        model: 'arrow-2-telos',
        reasoning: { effort: 'high' },
      });
      expect(requestBody.text).toBeUndefined();
    });

    it('restores QuiverAI HTTP error handling', async () => {
      server.urls[URL].response = {
        type: 'error',
        status: 503,
        body: JSON.stringify({
          status: 503,
          code: 'service_unavailable',
          message: 'Model capacity is temporarily unavailable.',
          request_id: 'req_1',
        }),
      };

      const model = roundTripModel(
        createQuiverAI({ apiKey: 'test-api-key' })('arrow-2'),
      );

      await expect(model.doGenerate({ prompt })).rejects.toMatchObject({
        message: 'Model capacity is temporarily unavailable.',
        statusCode: 503,
        isRetryable: true,
      });
    });

    it.each(['doGenerate', 'doStream'] as const)(
      'restores QuiverAI response error metadata in %s',
      async method => {
        const response = {
          ...createResponse({ output: [], status: 'failed' }),
          error: {
            code: 'service_unavailable',
            message: 'Try again later.',
            status_code: 503,
          },
        };
        server.urls[URL].response =
          method === 'doGenerate'
            ? { type: 'json-value', body: response }
            : {
                type: 'stream-chunks',
                chunks: [
                  `data: ${JSON.stringify({ type: 'response.failed', sequence_number: 0, response })}\n\n`,
                  'data: [DONE]\n\n',
                ],
              };

        const model = roundTripModel(
          createQuiverAI({ apiKey: 'test-api-key' })('arrow-2'),
        );
        const expectedError = {
          message: 'Try again later.',
          statusCode: 503,
          isRetryable: true,
        };
        if (method === 'doGenerate') {
          await expect(model.doGenerate({ prompt })).rejects.toMatchObject(
            expectedError,
          );
        } else {
          const result = streamText({
            model,
            prompt: 'Create an icon.',
            maxRetries: 0,
          });
          const parts = await convertReadableStreamToArray(result.fullStream);
          const error = parts.find(part => part.type === 'error')?.error;
          expect(error).toBeInstanceOf(StreamProviderError);
          expect(error).toMatchObject(expectedError);
        }
      },
    );
  });

  it('preserves flat QuiverAI HTTP error details', async () => {
    server.urls[URL].response = {
      type: 'error',
      status: 503,
      body: JSON.stringify({
        status: 503,
        code: 'service_unavailable',
        message: 'Model capacity is temporarily unavailable.',
        request_id: 'req_1',
      }),
    };

    let error: unknown;
    try {
      await createQuiverAI({ apiKey: 'test-api-key' })('arrow-2').doGenerate({
        prompt,
      });
    } catch (caughtError) {
      error = caughtError;
    }

    expect(error).toBeInstanceOf(APICallError);
    expect(error).toMatchObject({
      message: 'Model capacity is temporarily unavailable.',
      statusCode: 503,
      isRetryable: true,
      data: {
        status: 503,
        code: 'service_unavailable',
        message: 'Model capacity is temporarily unavailable.',
        request_id: 'req_1',
      },
    });
  });

  it('uses response error status codes for retry classification', async () => {
    server.urls[URL].response = {
      type: 'json-value',
      body: {
        ...createResponse({ output: [], status: 'failed' }),
        error: {
          code: 'service_unavailable',
          message: 'Try again later.',
          status_code: 503,
        },
      },
    };

    let error: unknown;
    try {
      await createQuiverAI({ apiKey: 'test-api-key' })('arrow-2').doGenerate({
        prompt,
      });
    } catch (caughtError) {
      error = caughtError;
    }

    expect(error).toBeInstanceOf(APICallError);
    expect(error).toMatchObject({
      message: 'Try again later.',
      statusCode: 503,
      isRetryable: true,
      data: {
        code: 'service_unavailable',
        message: 'Try again later.',
        status_code: 503,
      },
    });
  });

  it('generates text through the stateless Responses endpoint', async () => {
    server.urls[URL].response = {
      type: 'json-value',
      body: createResponse({
        output: [
          {
            id: 'msg_1',
            type: 'message',
            role: 'assistant',
            status: 'completed',
            content: [
              {
                type: 'output_text',
                text: 'Use a simple blue compass.',
                annotations: [],
              },
            ],
          },
        ],
      }),
    };

    const result = await createQuiverAI({ apiKey: 'test-api-key' })(
      'arrow-2',
    ).doGenerate({
      prompt,
      providerOptions: {
        quiverai: {
          reasoningEffort: 'high',
          reasoningSummary: 'auto',
        },
      },
    });

    expect(result.content).toEqual([
      {
        type: 'text',
        text: 'Use a simple blue compass.',
        providerMetadata: {
          quiverai: { itemId: 'msg_1' },
        },
      },
    ]);
    expect(result.finishReason).toEqual({ unified: 'stop', raw: undefined });
    expect(result.usage).toEqual({
      inputTokens: {
        total: 20,
        noCache: 12,
        cacheRead: 5,
        cacheWrite: 3,
      },
      outputTokens: { total: 12, text: 8, reasoning: 4 },
      raw: expect.any(Object),
    });

    expect(server.calls[0].requestUrl).toBe(URL);
    expect(server.calls[0].requestHeaders).toMatchObject({
      authorization: 'Bearer test-api-key',
      'content-type': 'application/json',
    });
    expect(server.calls[0].requestUserAgent).toContain('ai-sdk-quiverai/');
    expect(
      server.calls[0].requestUserAgent?.match(/ai-sdk-quiverai\//g),
    ).toHaveLength(1);
    expect(await server.calls[0].requestBodyJson).toEqual({
      model: 'arrow-2',
      input: [
        {
          type: 'message',
          role: 'user',
          content: [{ type: 'input_text', text: 'Create an icon.' }],
        },
      ],
      reasoning: { effort: 'high', summary: 'auto' },
    });
  });

  it.each(['doGenerate', 'doStream'] as const)(
    'replays opaque reasoning ids without private or encrypted reasoning in %s',
    async method => {
      server.urls[URL].response = {
        type: 'json-value',
        body: createResponse({ output: [] }),
      };

      if (method === 'doStream') {
        server.urls[URL].response = {
          type: 'stream-chunks',
          chunks: ['data: [DONE]\n\n'],
        };
      }
      await createQuiverAI({ apiKey: 'test-api-key' })('arrow-2')[method]({
        prompt: [
          {
            role: 'assistant',
            content: [
              {
                type: 'reasoning',
                text: 'private reasoning',
                providerOptions: {
                  quiverai: {
                    itemId: 'rs_opaque',
                    reasoningSummary: [
                      { type: 'summary_text', text: 'safe summary' },
                    ],
                    reasoningContent: [
                      { type: 'reasoning_text', text: 'private reasoning' },
                    ],
                    reasoningEncryptedContent: 'encrypted',
                  },
                },
              },
              {
                type: 'tool-call',
                toolCallId: 'call_1',
                toolName: 'write_file',
                input: '{"path":"icon.svg"}',
                providerOptions: { quiverai: { itemId: 'fc_1' } },
              },
            ],
          },
          {
            role: 'tool',
            content: [
              {
                type: 'tool-result',
                toolCallId: 'call_1',
                toolName: 'write_file',
                output: { type: 'json', value: { staged: true } },
              },
            ],
          },
        ],
      });

      expect((await server.calls[0].requestBodyJson).input).toEqual([
        {
          type: 'reasoning',
          id: 'rs_opaque',
          summary: [{ type: 'summary_text', text: 'safe summary' }],
        },
        {
          type: 'function_call',
          id: 'fc_1',
          call_id: 'call_1',
          name: 'write_file',
          arguments: '{"path":"icon.svg"}',
        },
        {
          type: 'function_call_output',
          call_id: 'call_1',
          output: '{"staged":true}',
        },
      ]);
    },
  );

  it('warns and omits structured output settings', async () => {
    server.urls[URL].response = {
      type: 'json-value',
      body: createResponse({ output: [] }),
    };

    const result = await createQuiverAI({ apiKey: 'test-api-key' })(
      'arrow-2',
    ).doGenerate({
      prompt,
      responseFormat: {
        type: 'json',
        schema: { type: 'object' },
      },
    });

    expect(result.warnings).toContainEqual({
      type: 'unsupported',
      feature: 'responseFormat',
    });
    expect((await server.calls[0].requestBodyJson).text).toBeUndefined();
  });

  it('validates QuiverAI reasoning values', async () => {
    await expect(
      createQuiverAI({ apiKey: 'test-api-key' })('arrow-2').doGenerate({
        prompt,
        providerOptions: {
          quiverai: { reasoningEffort: 'max' },
        },
      }),
    ).rejects.toBeInstanceOf(InvalidArgumentError);
  });

  it.each(['response.failed', 'error'])(
    'preserves retry metadata for streamed %s events',
    async type => {
      const error = {
        code: 'service_unavailable',
        message: 'Try again later.',
        status_code: 503,
      };
      const event =
        type === 'response.failed'
          ? {
              type,
              sequence_number: 0,
              response: {
                ...createResponse({ output: [], status: 'failed' }),
                error,
              },
            }
          : { type, sequence_number: 0, error };
      server.urls[URL].response = {
        type: 'stream-chunks',
        chunks: [`data: ${JSON.stringify(event)}\n\n`, 'data: [DONE]\n\n'],
      };
      const result = streamText({
        model: createQuiverAI({ apiKey: 'test-api-key' })('arrow-2'),
        prompt: 'Create an icon.',
        maxRetries: 0,
      });
      const parts = await convertReadableStreamToArray(result.fullStream);
      const failure = parts.find(part => part.type === 'error');
      expect(failure?.error).toBeInstanceOf(StreamProviderError);
      expect(failure?.error).toMatchObject({
        statusCode: 503,
        isRetryable: true,
      });
    },
  );

  it.each(['doGenerate', 'doStream'] as const)(
    'validates native reasoning and maps unsupported top-level reasoning in %s',
    async method => {
      const model = createQuiverAI({ apiKey: 'test-api-key' })('arrow-2');
      for (const quiverai of [
        { reasoningEffort: 'none' },
        { reasoningSummary: 'detailed' },
      ]) {
        await expect(
          model[method]({ prompt, providerOptions: { quiverai } }),
        ).rejects.toBeInstanceOf(InvalidArgumentError);
      }
      server.urls[URL].response =
        method === 'doGenerate'
          ? { type: 'json-value', body: createResponse({ output: [] }) }
          : { type: 'stream-chunks', chunks: ['data: [DONE]\n\n'] };
      const result = await model[method]({ prompt, reasoning: 'none' });
      const warnings =
        'stream' in result
          ? (await convertReadableStreamToArray(result.stream)).find(
              part => part.type === 'stream-start',
            )?.warnings
          : result.warnings;
      expect(warnings).toContainEqual({
        type: 'compatibility',
        feature: 'reasoning',
        details:
          'reasoning "none" is not directly supported by this model. mapped to effort "low".',
      });
      expect((await server.calls[0].requestBodyJson).reasoning).toMatchObject({
        effort: 'low',
      });
    },
  );

  it('streams complete function calls and terminal usage', async () => {
    const completedResponse = createResponse({
      output: [
        {
          id: 'fc_1',
          type: 'function_call',
          status: 'completed',
          call_id: 'call_1',
          name: 'write_file',
          arguments: '{"path":"icon.svg"}',
        },
      ],
    });
    server.urls[URL].response = {
      type: 'stream-chunks',
      chunks: [
        `data: ${JSON.stringify({
          type: 'response.output_item.added',
          sequence_number: 0,
          output_index: 0,
          item: {
            id: 'fc_1',
            type: 'function_call',
            status: 'in_progress',
            call_id: 'call_1',
            name: 'write_file',
            arguments: '',
          },
        })}\n\n`,
        `data: ${JSON.stringify({
          type: 'response.function_call_arguments.delta',
          sequence_number: 1,
          item_id: 'fc_1',
          output_index: 0,
          call_id: 'call_1',
          delta: '{"path":',
        })}\n\n`,
        `data: ${JSON.stringify({
          type: 'response.function_call_arguments.done',
          sequence_number: 2,
          item_id: 'fc_1',
          output_index: 0,
          call_id: 'call_1',
          arguments: '{"path":"icon.svg"}',
        })}\n\n`,
        `data: ${JSON.stringify({
          type: 'response.output_item.done',
          sequence_number: 3,
          output_index: 0,
          item: completedResponse.output[0],
        })}\n\n`,
        `data: ${JSON.stringify({
          type: 'response.completed',
          sequence_number: 4,
          response: completedResponse,
        })}\n\n`,
        'data: [DONE]\n\n',
      ],
    };

    const result = await createQuiverAI({ apiKey: 'test-api-key' })(
      'arrow-2-telos',
    ).doStream({ prompt });
    const parts = await convertReadableStreamToArray(result.stream);

    expect(parts).toContainEqual({
      type: 'tool-call',
      toolCallId: 'call_1',
      toolName: 'write_file',
      input: '{"path":"icon.svg"}',
      providerMetadata: { quiverai: { itemId: 'fc_1' } },
    });
    expect(parts.at(-1)).toEqual({
      type: 'finish',
      finishReason: { unified: 'tool-calls', raw: undefined },
      usage: {
        inputTokens: {
          total: 20,
          noCache: 12,
          cacheRead: 5,
          cacheWrite: 3,
        },
        outputTokens: { total: 12, text: 8, reasoning: 4 },
        raw: completedResponse.usage,
      },
      providerMetadata: undefined,
    });
  });

  it('streams complete custom tool calls before execution', async () => {
    const completedResponse = createResponse({
      output: [
        {
          id: 'ct_1',
          type: 'custom_tool_call',
          status: 'completed',
          call_id: 'call_custom_1',
          name: 'write_svg',
          input: '<svg />',
        },
      ],
    });
    server.urls[URL].response = {
      type: 'stream-chunks',
      chunks: [
        `data: ${JSON.stringify({
          type: 'response.output_item.added',
          sequence_number: 0,
          output_index: 0,
          item: {
            id: 'ct_1',
            type: 'custom_tool_call',
            status: 'in_progress',
            call_id: 'call_custom_1',
            name: 'write_svg',
            input: '',
          },
        })}\n\n`,
        `data: ${JSON.stringify({
          type: 'response.custom_tool_call_input.delta',
          sequence_number: 1,
          item_id: 'ct_1',
          output_index: 0,
          delta: '<svg',
        })}\n\n`,
        `data: ${JSON.stringify({
          type: 'response.custom_tool_call_input.delta',
          sequence_number: 2,
          item_id: 'ct_1',
          output_index: 0,
          delta: ' />',
        })}\n\n`,
        `data: ${JSON.stringify({
          type: 'response.output_item.done',
          sequence_number: 3,
          output_index: 0,
          item: completedResponse.output[0],
        })}\n\n`,
        `data: ${JSON.stringify({
          type: 'response.completed',
          sequence_number: 4,
          response: completedResponse,
        })}\n\n`,
        'data: [DONE]\n\n',
      ],
    };

    const result = await createQuiverAI({ apiKey: 'test-api-key' })(
      'arrow-2',
    ).doStream({ prompt });
    const parts = await convertReadableStreamToArray(result.stream);

    expect(parts).toContainEqual({
      type: 'tool-input-start',
      id: 'call_custom_1',
      toolName: 'write_svg',
    });
    expect(
      parts.filter(part => part.type === 'tool-input-delta'),
    ).toStrictEqual([
      {
        type: 'tool-input-delta',
        id: 'call_custom_1',
        delta: '<svg',
      },
      {
        type: 'tool-input-delta',
        id: 'call_custom_1',
        delta: ' />',
      },
    ]);
    expect(parts).toContainEqual({
      type: 'tool-input-end',
      id: 'call_custom_1',
    });
    expect(parts).toContainEqual({
      type: 'tool-call',
      toolCallId: 'call_custom_1',
      toolName: 'write_svg',
      input: '"<svg />"',
      providerMetadata: { quiverai: { itemId: 'ct_1' } },
    });
    expect(parts.at(-1)).toMatchObject({
      type: 'finish',
      finishReason: { unified: 'tool-calls' },
    });
  });

  it('cancels a Responses request with the supplied abort signal', async () => {
    let requestStarted: () => void;
    const started = new Promise<void>(resolve => {
      requestStarted = resolve;
    });
    const fetch: FetchFunction = async (_input, init) => {
      requestStarted();

      return new Promise<Response>((_resolve, reject) => {
        if (init?.signal == null) {
          reject(new Error('Expected an abort signal'));
          return;
        }

        init.signal.addEventListener(
          'abort',
          () => reject(init.signal?.reason),
          { once: true },
        );
      });
    };
    const abortController = new AbortController();
    const abortReason = new DOMException('Request cancelled', 'AbortError');

    const request = createQuiverAI({
      apiKey: 'test-api-key',
      fetch,
    })('arrow-2').doGenerate({
      prompt,
      abortSignal: abortController.signal,
    });

    await started;
    abortController.abort(abortReason);

    await expect(request).rejects.toBe(abortReason);
  });

  it('supports caller-executed custom tools', async () => {
    server.urls[URL].response = {
      type: 'json-value',
      body: createResponse({
        output: [
          {
            id: 'ct_1',
            type: 'custom_tool_call',
            status: 'completed',
            call_id: 'call_custom_1',
            name: 'write_svg',
            input: '<svg />',
          },
        ],
      }),
    };
    const provider = createQuiverAI({ apiKey: 'test-api-key' });
    const result = await provider('arrow-2').doGenerate({
      prompt,
      tools: [
        {
          type: 'provider',
          id: 'quiverai.custom',
          name: 'write_svg',
          args: {
            description: 'Return SVG source.',
            format: { type: 'text' },
          },
        },
      ],
      toolChoice: { type: 'tool', toolName: 'write_svg' },
    });

    const requestBody = await server.calls[0].requestBodyJson;
    expect(requestBody.tools).toEqual([
      {
        type: 'custom',
        name: 'write_svg',
        description: 'Return SVG source.',
        format: { type: 'text' },
      },
    ]);
    expect(requestBody.tool_choice).toEqual({
      type: 'custom',
      name: 'write_svg',
    });
    expect(result.content).toContainEqual({
      type: 'tool-call',
      toolCallId: 'call_custom_1',
      toolName: 'write_svg',
      input: '"<svg />"',
      providerMetadata: { quiverai: { itemId: 'ct_1' } },
    });
  });
});
