import { APICallError, type LanguageModelV4Prompt } from '@ai-sdk/provider';
import { redactTelemetryValue } from '@ai-sdk/provider-utils';
import { convertReadableStreamToArray } from '@ai-sdk/provider-utils/test';
import { createTestServer } from '@ai-sdk/test-server/with-vitest';
import { describe, expect, it } from 'vitest';
import { AnthropicLanguageModel } from './anthropic-language-model';
import { createAnthropic } from './anthropic-provider';

const MCP_SECRET = 'mcp-telemetry-secret-token';

const TEST_PROMPT: LanguageModelV4Prompt = [
  { role: 'user', content: [{ type: 'text', text: 'Hello' }] },
];

const MCP_PROVIDER_OPTIONS = {
  anthropic: {
    mcpServers: [
      {
        type: 'url' as const,
        name: 'my-mcp',
        url: 'https://mcp.example.com/sse',
        authorizationToken: MCP_SECRET,
      },
    ],
  },
};

const server = createTestServer({
  'https://api.anthropic.com/v1/messages': {},
  'https://api.anthropic.com/v1/messages/batches': {},
});

type TestUrl =
  | 'https://api.anthropic.com/v1/messages'
  | 'https://api.anthropic.com/v1/messages/batches';

function prepareErrorResponse(url: TestUrl) {
  server.urls[url].response = {
    type: 'error',
    status: 400,
    body: JSON.stringify({
      type: 'error',
      error: { type: 'invalid_request_error', message: 'bad request' },
    }),
  };
}

function prepareMessageSuccessResponse() {
  server.urls['https://api.anthropic.com/v1/messages'].response = {
    type: 'json-value',
    body: {
      id: 'msg_123',
      type: 'message',
      role: 'assistant',
      model: 'claude-sonnet-4-6',
      content: [{ type: 'text', text: 'hello' }],
      stop_reason: 'end_turn',
      stop_sequence: null,
      usage: { input_tokens: 10, output_tokens: 5 },
    },
  };
}

function prepareStreamSuccessResponse() {
  server.urls['https://api.anthropic.com/v1/messages'].response = {
    type: 'stream-chunks',
    chunks: [
      'event: message_start\ndata: {"type":"message_start","message":{"id":"msg_123","type":"message","role":"assistant","model":"claude-sonnet-4-6","content":[],"stop_reason":null,"stop_sequence":null,"usage":{"input_tokens":10,"output_tokens":0}}}\n\n',
      'event: content_block_start\ndata: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}\n\n',
      'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"hi"}}\n\n',
      'event: content_block_stop\ndata: {"type":"content_block_stop","index":0}\n\n',
      'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"end_turn","stop_sequence":null},"usage":{"output_tokens":2}}\n\n',
      'event: message_stop\ndata: {"type":"message_stop"}\n\n',
    ],
  };
}

/** The application-facing value keeps the token; only the telemetry view hides it. */
function expectTelemetryViewRedacted(body: unknown) {
  expect(JSON.stringify(body)).toContain(MCP_SECRET);

  const telemetryView = redactTelemetryValue(body);
  expect(JSON.stringify(telemetryView)).not.toContain(MCP_SECRET);
  expect(JSON.stringify(telemetryView)).toContain('[redacted]');
}

async function captureApiCallError(
  call: () => PromiseLike<unknown>,
): Promise<APICallError> {
  try {
    await call();
  } catch (error) {
    if (!APICallError.isInstance(error)) {
      throw new Error(`expected APICallError, received ${String(error)}`);
    }
    return error;
  }
  throw new Error('expected the call to throw');
}

describe('Anthropic MCP token telemetry redaction', () => {
  const provider = createAnthropic({ apiKey: 'test-api-key' });

  it('redacts MCP authorization token in doGenerate request metadata', async () => {
    prepareMessageSuccessResponse();

    const result = await provider('claude-sonnet-4-6').doGenerate({
      prompt: TEST_PROMPT,
      providerOptions: MCP_PROVIDER_OPTIONS,
    });

    expect(await server.calls[0].requestBodyJson).toMatchObject({
      mcp_servers: [{ authorization_token: MCP_SECRET }],
    });
    expectTelemetryViewRedacted(result.request?.body);
  });

  it('redacts MCP authorization token in failed doGenerate error body', async () => {
    prepareErrorResponse('https://api.anthropic.com/v1/messages');

    const error = await captureApiCallError(() =>
      provider('claude-sonnet-4-6').doGenerate({
        prompt: TEST_PROMPT,
        providerOptions: MCP_PROVIDER_OPTIONS,
      }),
    );

    expect(await server.calls[0].requestBodyJson).toMatchObject({
      mcp_servers: [{ authorization_token: MCP_SECRET }],
    });
    expectTelemetryViewRedacted(error.requestBodyValues);
  });

  it('preserves telemetry redaction after transformRequestBody clones args', async () => {
    prepareErrorResponse('https://api.anthropic.com/v1/messages');

    const model = new AnthropicLanguageModel('claude-sonnet-4-6', {
      provider: 'custom.anthropic',
      baseURL: 'https://api.anthropic.com/v1',
      headers: { 'x-api-key': 'test-api-key' },
      transformRequestBody: args => ({
        ...args,
        anthropic_version: 'custom-2023-10-16',
      }),
    });

    const error = await captureApiCallError(() =>
      model.doGenerate({
        prompt: TEST_PROMPT,
        providerOptions: MCP_PROVIDER_OPTIONS,
      }),
    );

    expect(await server.calls[0].requestBodyJson).toMatchObject({
      anthropic_version: 'custom-2023-10-16',
      mcp_servers: [{ authorization_token: MCP_SECRET }],
    });
    expectTelemetryViewRedacted(error.requestBodyValues);
  });

  it('redacts MCP authorization token in doStream request metadata', async () => {
    prepareStreamSuccessResponse();

    const result = await provider('claude-sonnet-4-6').doStream({
      prompt: TEST_PROMPT,
      providerOptions: MCP_PROVIDER_OPTIONS,
    });
    await convertReadableStreamToArray(result.stream);

    expect(await server.calls[0].requestBodyJson).toMatchObject({
      mcp_servers: [{ authorization_token: MCP_SECRET }],
    });
    expectTelemetryViewRedacted(result.request?.body);
  });

  it('redacts MCP authorization token in failed doStream HTTP error body', async () => {
    prepareErrorResponse('https://api.anthropic.com/v1/messages');

    const error = await captureApiCallError(() =>
      provider('claude-sonnet-4-6').doStream({
        prompt: TEST_PROMPT,
        providerOptions: MCP_PROVIDER_OPTIONS,
      }),
    );

    expect(await server.calls[0].requestBodyJson).toMatchObject({
      mcp_servers: [{ authorization_token: MCP_SECRET }],
    });
    expectTelemetryViewRedacted(error.requestBodyValues);
  });

  it('redacts MCP authorization token in doStream first-chunk SSE error body', async () => {
    server.urls['https://api.anthropic.com/v1/messages'].response = {
      type: 'stream-chunks',
      chunks: [
        'event: error\ndata: {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}\n\n',
      ],
    };

    const error = await captureApiCallError(() =>
      provider('claude-sonnet-4-6').doStream({
        prompt: TEST_PROMPT,
        providerOptions: MCP_PROVIDER_OPTIONS,
      }),
    );

    expectTelemetryViewRedacted(error.requestBodyValues);
  });

  it('redacts MCP authorization token in failed batch start error body', async () => {
    prepareErrorResponse('https://api.anthropic.com/v1/messages/batches');

    const error = await captureApiCallError(() =>
      provider.experimental_batch().doStartBatch({
        requests: [
          {
            id: 'req-1',
            type: 'text',
            modelId: 'claude-sonnet-4-6',
            options: {
              prompt: TEST_PROMPT,
              providerOptions: MCP_PROVIDER_OPTIONS,
            },
          },
        ],
      }),
    );

    expect(await server.calls[0].requestBodyJson).toMatchObject({
      requests: [
        {
          custom_id: 'req-1',
          params: {
            mcp_servers: [{ authorization_token: MCP_SECRET }],
          },
        },
      ],
    });
    expectTelemetryViewRedacted(error.requestBodyValues);
  });
});
