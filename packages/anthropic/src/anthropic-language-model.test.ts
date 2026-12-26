import {
  APICallError,
  InvalidArgumentError,
  InvalidResponseDataError,
  NoSuchProviderReferenceError,
  type LanguageModelV4GenerateResult,
  type LanguageModelV4Prompt,
  type LanguageModelV4StreamPart,
  type LanguageModelV4StreamResult,
} from '@ai-sdk/provider';
import {
  convertReadableStreamToArray,
  mockId,
} from '@ai-sdk/provider-utils/test';
import { asSchema } from '@ai-sdk/provider-utils';
import { createTestServer } from '@ai-sdk/test-server/with-vitest';
import fs from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod/v4';
import type { AnthropicLanguageModelOptions } from './anthropic-language-model-options';
import {
  AnthropicLanguageModel,
  getModelCapabilities,
} from './anthropic-language-model';
import type { AnthropicTextProviderMetadata } from './anthropic-provider-metadata';
import { anthropicModelCapabilities } from './anthropic-model-catalog';
import { createAnthropic } from './anthropic-provider';

vi.mock('./version', () => ({
  VERSION: '0.0.0-test',
}));

const TEST_PROMPT: LanguageModelV4Prompt = [
  { role: 'user', content: [{ type: 'text', text: 'Hello' }] },
];

const provider = createAnthropic({
  apiKey: 'test-api-key',
  generateId: mockId({ prefix: 'id' }),
});
const model = provider('claude-3-haiku-20240307');

describe('AnthropicLanguageModel', () => {
  const server = createTestServer({
    'https://api.anthropic.com/v1/messages': {},
  });

  describe('MCP connector versions', () => {
    const beta = 'mcp-client-2026-11-21';
    const connection = {
      type: 'url',
      name: 'echo',
      url: 'https://example.com/mcp',
    };
    const mcpServers = [
      { ...connection, toolConfiguration: { allowedTools: ['chart'] } },
    ];
    const toolset = {
      type: 'mcp_toolset',
      mcp_server_name: 'echo',
      default_config: { enabled: false },
      configs: { chart: { enabled: true } },
    };
    const content = [
      { type: 'text', text: 'Revenue' },
      {
        type: 'image',
        source: { type: 'base64', media_type: 'image/png', data: 'aW1hZ2U=' },
      },
    ];
    const blocks = [
      {
        type: 'mcp_tool_use',
        id: 'mcptoolu_1',
        name: 'chart',
        input: {},
        server_name: 'echo',
      },
      {
        type: 'mcp_tool_result',
        tool_use_id: 'mcptoolu_1',
        is_error: false,
        content,
      },
    ];
    const message = {
      id: 'msg_1',
      role: 'assistant',
      type: 'message',
      model: 'claude-sonnet-5-5',
      usage: { input_tokens: 1, output_tokens: 1 },
      stop_reason: 'end_turn',
    };

    const listing = {
      type: 'mcp_tool_listing',
      mcp_server_name: connection.name,
      tools: [
        {
          name: 'chart',
          description: 'Draw a chart',
          input_schema: {
            type: 'object',
            properties: {
              values: { type: 'array', items: { type: 'number' } },
            },
          },
        },
      ],
    };
    const listingPart = {
      type: 'custom' as const,
      kind: 'anthropic.mcp_tool_listing' as const,
      providerMetadata: { anthropic: listing },
    };
    const listingOptions = {
      prompt: TEST_PROMPT,
      providerOptions: { anthropic: { mcpServers, anthropicBeta: [beta] } },
    };

    it('preserves an MCP tool listing before the tool call and result', async () => {
      server.urls['https://api.anthropic.com/v1/messages'].response = {
        type: 'json-value',
        body: { ...message, content: [listing, ...blocks] },
      };

      const result = await model.doGenerate(listingOptions);
      expect(result.content).toEqual([
        listingPart,
        expect.objectContaining({ type: 'tool-call', toolName: 'chart' }),
        expect.objectContaining({ type: 'tool-result', result: content }),
      ]);
    });

    it('streams each MCP tool listing in server order', async () => {
      const second = { ...listing, mcp_server_name: 'second', tools: [] };
      const events = [
        {
          type: 'message_start',
          message: { ...message, content: [], stop_reason: null },
        },
        ...[listing, second].flatMap((content_block, index) => [
          { type: 'content_block_start', index, content_block },
          { type: 'content_block_stop', index },
        ]),
        {
          type: 'message_delta',
          delta: { stop_reason: 'end_turn' },
          usage: { output_tokens: 1 },
        },
        { type: 'message_stop' },
      ];
      server.urls['https://api.anthropic.com/v1/messages'].response = {
        type: 'stream-chunks',
        chunks: events.map(event => `data: ${JSON.stringify(event)}\n\n`),
      };

      const result = await model.doStream({
        prompt: TEST_PROMPT,
        providerOptions: {
          anthropic: {
            mcpServers: [...mcpServers, { ...connection, name: 'second' }],
            anthropicBeta: [beta],
          },
        },
      });
      const parts = await convertReadableStreamToArray(result.stream);
      expect(parts.filter(part => part.type === 'error')).toEqual([]);
      expect(
        parts.filter(
          part => part.type === 'custom' && part.kind === listingPart.kind,
        ),
      ).toEqual([
        listingPart,
        { ...listingPart, providerMetadata: { anthropic: second } },
      ]);
    });

    it('replays the complete MCP tool listing on the next turn', async () => {
      prepareJsonFixtureResponse('anthropic-text');
      await model.doGenerate({
        ...listingOptions,
        prompt: [
          ...TEST_PROMPT,
          {
            role: 'assistant',
            content: [
              {
                type: 'custom',
                kind: listingPart.kind,
                providerOptions: listingPart.providerMetadata,
              },
              { type: 'text', text: 'I can draw charts.' },
            ],
          },
          ...TEST_PROMPT,
        ],
      });

      expect(
        (await server.calls[0].requestBodyJson).messages[1].content,
      ).toEqual([listing, { type: 'text', text: 'I can draw charts.' }]);
    });

    it('warns and skips malformed MCP tool listing metadata', async () => {
      prepareJsonFixtureResponse('anthropic-text');
      const result = await model.doGenerate({
        ...listingOptions,
        prompt: [
          ...TEST_PROMPT,
          {
            role: 'assistant',
            content: [
              {
                type: 'custom',
                kind: listingPart.kind,
                providerOptions: { anthropic: { type: 'mcp_tool_listing' } },
              },
              { type: 'text', text: 'Hello' },
            ],
          },
          ...TEST_PROMPT,
        ],
      });
      expect(result.warnings).toContainEqual({
        type: 'other',
        message: 'Invalid Anthropic MCP tool listing metadata.',
      });
      expect(
        (await server.calls[0].requestBodyJson).messages[1].content,
      ).toEqual([{ type: 'text', text: 'Hello' }]);
    });

    it('preserves image results and replays them with a single connector beta', async () => {
      server.urls['https://api.anthropic.com/v1/messages'].response = {
        type: 'json-value',
        body: { ...message, content: blocks },
      };
      const result = await model.doGenerate({
        prompt: [
          ...TEST_PROMPT,
          {
            role: 'assistant',
            content: [
              {
                type: 'tool-call',
                toolName: 'chart',
                toolCallId: 'mcptoolu_1',
                input: {},
                providerExecuted: true,
                providerOptions: {
                  anthropic: { type: 'mcp-tool-use', serverName: 'echo' },
                },
              },
              {
                type: 'tool-result',
                toolName: 'chart',
                toolCallId: 'mcptoolu_1',
                output: { type: 'json', value: content },
              },
            ],
          },
          ...TEST_PROMPT,
        ],
        headers: { 'Anthropic-Beta': 'other-beta, ' + beta },
        providerOptions: { anthropic: { mcpServers } },
      });
      expect(result.content[1]).toMatchObject({
        type: 'tool-result',
        result: content,
      });
      expect(
        server.calls[0].requestHeaders['anthropic-beta'].split(',').sort(),
      ).toEqual([beta, 'other-beta']);
      const body = await server.calls[0].requestBodyJson;
      expect(body.mcp_servers).toEqual([connection]);
      expect(body.tools).toEqual([toolset]);
      expect(body.messages[1].content[1]).toEqual(blocks[1]);
    });

    it('streams mixed text and image results with the provider beta option', async () => {
      const events = [
        {
          type: 'message_start',
          message: { ...message, content: [], stop_reason: null },
        },
        ...blocks.flatMap((block, index) => [
          { type: 'content_block_start', index, content_block: block },
          { type: 'content_block_stop', index },
        ]),
        {
          type: 'message_delta',
          delta: { stop_reason: 'end_turn' },
          usage: { output_tokens: 1 },
        },
        { type: 'message_stop' },
      ];
      server.urls['https://api.anthropic.com/v1/messages'].response = {
        type: 'stream-chunks',
        chunks: events.map(event => 'data: ' + JSON.stringify(event) + '\n\n'),
      };
      const result = await model.doStream({
        prompt: TEST_PROMPT,
        providerOptions: { anthropic: { mcpServers, anthropicBeta: [beta] } },
      });
      const parts = await convertReadableStreamToArray(result.stream);
      expect(parts.filter(p => p.type === 'error')).toEqual([]);
      expect(parts.find(p => p.type === 'tool-result')).toMatchObject({
        result: content,
      });
      expect(server.calls[0].requestHeaders['anthropic-beta']).toBe(beta);
      expect((await server.calls[0].requestBodyJson).tools).toEqual([toolset]);
    });

    it('preserves local tools and does not enable disabled or empty allowlists', async () => {
      prepareJsonFixtureResponse('anthropic-mcp.1');
      await model.doGenerate({
        prompt: TEST_PROMPT,
        headers: { 'anthropic-beta': 'mcp-client-2025-11-20' },
        tools: [
          { type: 'function', name: 'local', inputSchema: { type: 'object' } },
        ],
        providerOptions: {
          anthropic: {
            mcpServers: [
              {
                ...connection,
                toolConfiguration: { enabled: false, allowedTools: ['chart'] },
              },
              {
                ...connection,
                name: 'empty',
                toolConfiguration: { allowedTools: [] },
              },
              { ...connection, name: 'all' },
            ],
          },
        },
      });
      const body = await server.calls[0].requestBodyJson;
      expect(body.tools).toEqual([
        expect.objectContaining({ name: 'local' }),
        {
          type: 'mcp_toolset',
          mcp_server_name: 'echo',
          default_config: { enabled: false },
        },
        {
          type: 'mcp_toolset',
          mcp_server_name: 'empty',
          default_config: { enabled: false },
        },
        { type: 'mcp_toolset', mcp_server_name: 'all' },
      ]);
    });

    it('keeps the JSON fallback from re-enabling allowlisted MCP tools', async () => {
      prepareJsonFixtureResponse('anthropic-json-tool.1');
      await model.doGenerate({
        prompt: TEST_PROMPT,
        toolChoice: { type: 'none' },
        responseFormat: { type: 'json', schema: { type: 'object' } },
        providerOptions: {
          anthropic: {
            mcpServers,
            anthropicBeta: [beta],
            structuredOutputMode: 'jsonTool',
          },
        },
      });
      expect((await server.calls[0].requestBodyJson).tools).toContainEqual({
        type: 'mcp_toolset',
        mcp_server_name: 'echo',
        default_config: { enabled: false },
      });
    });

    it.each(['allowlist', 'disabled', 'none'] as const)(
      'rejects a restricted MCP toolset on thread continuation (%s)',
      async restriction => {
        await expect(
          provider('claude-opus-5-5').doGenerate({
            prompt: TEST_PROMPT,
            toolChoice: restriction === 'none' ? { type: 'none' } : undefined,
            providerOptions: {
              anthropic: {
                thread: { type: 'continue', previousMessageId: 'msg_previous' },
                anthropicBeta: [beta],
                mcpServers: [
                  {
                    ...connection,
                    ...(restriction === 'allowlist'
                      ? { toolConfiguration: { allowedTools: ['chart'] } }
                      : restriction === 'disabled'
                        ? { toolConfiguration: { enabled: false } }
                        : {}),
                  },
                ],
              },
            },
          }),
        ).rejects.toThrow('MCP tool restrictions');
        expect(server.calls).toHaveLength(0);
      },
    );

    it('keeps the legacy shape for an explicit legacy beta', async () => {
      prepareJsonFixtureResponse('anthropic-mcp.1');
      await model.doGenerate({
        prompt: TEST_PROMPT,
        providerOptions: {
          anthropic: {
            mcpServers,
            anthropicBeta: ['mcp-client-2025-04-04'],
          },
        },
      });
      const body = await server.calls[0].requestBodyJson;
      expect(body.mcp_servers).toEqual([
        { ...connection, tool_configuration: { allowed_tools: ['chart'] } },
      ]);
      expect(body.tools).toBeUndefined();
    });

    it('disables modern MCP tools for toolChoice none without a JSON fallback', async () => {
      prepareJsonFixtureResponse('anthropic-mcp.1');
      await model.doGenerate({
        prompt: TEST_PROMPT,
        toolChoice: { type: 'none' },
        providerOptions: {
          anthropic: {
            mcpServers,
            anthropicBeta: [beta],
          },
        },
      });
      expect((await server.calls[0].requestBodyJson).tools).toEqual([
        {
          type: 'mcp_toolset',
          mcp_server_name: 'echo',
          default_config: { enabled: false },
        },
      ]);
    });

    it('rejects conflicting connector versions before sending a request', async () => {
      await expect(
        model.doGenerate({
          prompt: TEST_PROMPT,
          headers: { 'anthropic-beta': beta },
          providerOptions: {
            anthropic: { mcpServers, anthropicBeta: ['mcp-client-2025-04-04'] },
          },
        }),
      ).rejects.toThrow('MCP connector');
      expect(server.calls).toHaveLength(0);
    });
  });

  describe('async tools', () => {
    const wait = {
      type: 'provider',
      id: 'anthropic.wait_20261101',
      name: 'wait',
      args: { maxWaitSeconds: 30 },
    } as const;
    const prompt: LanguageModelV4Prompt = [
      ...TEST_PROMPT,
      {
        role: 'assistant',
        content: [
          { type: 'tool-call', toolName: 'build', toolCallId: 'a', input: {} },
        ],
      },
      {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolName: 'build',
            toolCallId: 'a',
            output: { type: 'text', value: 'Building' },
            providerOptions: { anthropic: { status: 'running' } },
          },
        ],
      },
    ];

    it('sends the wait tool and running result without is_error', async () => {
      prepareJsonFixtureResponse('anthropic-text');
      await provider('claude-opus-4-8').doGenerate({
        prompt,
        tools: [
          { type: 'function', name: 'build', inputSchema: { type: 'object' } },
          wait,
        ],
      });
      const body = await server.calls[0].requestBodyJson;
      expect(body.tools[1]).toEqual({
        type: 'wait_20261101',
        name: 'wait',
        max_wait_seconds: 30,
      });
      expect(body.messages[2].content).toEqual([
        {
          type: 'tool_result',
          tool_use_id: 'a',
          status: 'running',
          content: 'Building',
        },
      ]);
    });

    it('keeps wait alongside a selected async function when forced choice falls back', async () => {
      prepareJsonFixtureResponse('anthropic-text');
      await provider('claude-opus-5-5').doGenerate({
        prompt: TEST_PROMPT,
        tools: [
          {
            type: 'function',
            name: 'build',
            inputSchema: { type: 'object' },
            providerOptions: { anthropic: { async: true } },
          },
          { type: 'function', name: 'other', inputSchema: { type: 'object' } },
          wait,
        ],
        toolChoice: { type: 'tool', toolName: 'build' },
      });
      expect(await server.calls[0].requestBodyJson).toMatchObject({
        tools: [{ name: 'build' }, { type: 'wait_20261101' }],
        tool_choice: { type: 'auto' },
      });
    });

    it('replaces a running result when an empty turn leaves both results in one message', async () => {
      prepareJsonFixtureResponse('anthropic-text');
      await provider('claude-opus-4-8').doGenerate({
        prompt: [
          ...prompt,
          { role: 'assistant', content: [{ type: 'text', text: '' }] },
          {
            role: 'tool',
            content: [
              {
                type: 'tool-result',
                toolName: 'build',
                toolCallId: 'a',
                output: { type: 'text', value: 'Done' },
              },
            ],
          },
        ],
        tools: [
          { type: 'function', name: 'build', inputSchema: { type: 'object' } },
          wait,
        ],
      });
      expect(
        (await server.calls[0].requestBodyJson).messages[2].content,
      ).toEqual([{ type: 'tool_result', tool_use_id: 'a', content: 'Done' }]);
    });

    it.each([
      { choice: { type: 'none' } as const, expected: [{ name: 'json' }] },
      {
        choice: { type: 'tool', toolName: 'build' } as const,
        expected: [
          { name: 'build' },
          { type: 'wait_20261101' },
          { name: 'json' },
        ],
      },
    ])(
      'keeps wait only when JSON mode retains async tools ($choice.type)',
      async ({ choice, expected }) => {
        prepareJsonFixtureResponse('anthropic-text');
        await provider('claude-opus-4-8').doGenerate({
          prompt: TEST_PROMPT,
          tools: [
            {
              type: 'function',
              name: 'build',
              inputSchema: { type: 'object' },
              providerOptions: { anthropic: { async: true } },
            },
            wait,
          ],
          toolChoice: choice,
          responseFormat: { type: 'json', schema: { type: 'object' } },
          providerOptions: { anthropic: { structuredOutputMode: 'jsonTool' } },
        });
        expect((await server.calls[0].requestBodyJson).tools).toMatchObject(
          expected,
        );
      },
    );

    it('requires the wait tool for a running call', async () => {
      await expect(
        provider('claude-opus-4-8').doGenerate({ prompt }),
      ).rejects.toThrow('wait_20261101');
    });

    it('checks model support before sending a request', async () => {
      expect(
        anthropicModelCapabilities('claude-opus-4-8')?.endpoints.messages
          .capabilities.tools.async,
      ).toBe(true);
      await expect(
        provider('claude-opus-4-7').doGenerate({
          prompt: TEST_PROMPT,
          tools: [wait],
        }),
      ).rejects.toThrow('does not support async tools');
      expect(server.calls).toHaveLength(0);
    });
  });

  function prepareJsonFixtureResponse(filename: string) {
    server.urls['https://api.anthropic.com/v1/messages'].response = {
      type: 'json-value',
      body: JSON.parse(
        fs.readFileSync(`src/__fixtures__/${filename}.json`, 'utf8'),
      ),
    };
  }

  function prepareChunksFixtureResponse(filename: string) {
    const chunks = fs
      .readFileSync(`src/__fixtures__/${filename}.chunks.txt`, 'utf8')
      .split('\n')
      .map(line => `data: ${line}\n\n`);
    chunks.push('data: [DONE]\n\n');

    server.urls['https://api.anthropic.com/v1/messages'].response = {
      type: 'stream-chunks',
      chunks,
    };
  }

  it.each([
    { mode: 'generate', writes: [11802, 192], input: 21581, output: 97 },
    { mode: 'stream', writes: [11802, 172], input: 21553, output: 100 },
  ])(
    'preserves recorded Advisor 1h cache writes on $mode',
    async ({ mode, writes, input, output }) => {
      const model = provider('claude-sonnet-4-6');
      const options = {
        prompt: TEST_PROMPT,
        tools: [
          {
            type: 'provider' as const,
            id: 'anthropic.advisor_20260301' as const,
            name: 'advisor',
            args: {
              model: 'claude-opus-4-8',
              caching: { type: 'ephemeral', ttl: '1h' },
            },
          },
        ],
      };
      let result;
      if (mode === 'generate') {
        prepareJsonFixtureResponse('anthropic-advisor-cache-1h');
        result = await model.doGenerate(options);
      } else {
        prepareChunksFixtureResponse('anthropic-advisor-cache-1h');
        const { stream } = await model.doStream(options);
        result = (await convertReadableStreamToArray(stream)).find(
          part => part.type === 'finish',
        );
      }

      expect(result?.usage.raw?.iterations).toEqual(
        expect.arrayContaining(
          writes.map(tokens =>
            expect.objectContaining({
              type: 'advisor_message',
              cache_creation: {
                ephemeral_5m_input_tokens: 0,
                ephemeral_1h_input_tokens: tokens,
              },
            }),
          ),
        ),
      );
      expect(result?.providerMetadata?.anthropic?.iterations).toEqual(
        expect.arrayContaining(
          writes.map(tokens =>
            expect.objectContaining({
              type: 'advisor_message',
              model: 'claude-opus-4-8',
              cacheCreation: {
                ephemeral5mInputTokens: 0,
                ephemeral1hInputTokens: tokens,
              },
            }),
          ),
        ),
      );
      expect(result?.usage).toMatchObject({
        inputTokens: { total: input, cacheWrite: 0 },
        outputTokens: { total: output },
      });
    },
  );

  describe.each([
    'claude-opus-4-7',
    'claude-opus-4-8',
    'claude-opus-5',
    'claude-sonnet-5',
  ])('%s budget thinking', modelId => {
    it.each(['generate', 'stream'] as const)(
      'converts rejected budget thinking to adaptive thinking for %s',
      async mode => {
        const options = {
          prompt: TEST_PROMPT,
          providerOptions: {
            anthropic: {
              thinking: { type: 'enabled', budgetTokens: 1024 },
              effort: 'high',
            } satisfies AnthropicLanguageModelOptions,
          },
        };

        let warnings;
        if (mode === 'generate') {
          prepareJsonFixtureResponse('anthropic-text');
          warnings = (await provider(modelId).doGenerate(options)).warnings;
        } else {
          prepareChunksFixtureResponse('anthropic-text');
          const { stream } = await provider(modelId).doStream(options);
          const parts = await convertReadableStreamToArray(stream);
          warnings = parts.find(part => part.type === 'stream-start')?.warnings;
        }

        const requestBody = await server.calls[0].requestBodyJson;
        expect(requestBody.thinking).toEqual({ type: 'adaptive' });
        expect(requestBody.output_config).toEqual({ effort: 'high' });
        expect(warnings).toEqual([
          {
            type: 'unsupported',
            feature: 'providerOptions.anthropic.thinking',
            details:
              `budget-based thinking is not supported by ${modelId}. ` +
              "Using adaptive thinking instead. Use 'effort' to control how much the model thinks.",
          },
        ]);
      },
    );
  });

  describe.each([
    'claude-opus-4-5',
    'claude-opus-4-6',
    'claude-sonnet-4-6',
    'claude-haiku-4-5',
    'claude-sonnet-4-5',
  ])('%s conditional sampling', modelId => {
    it.each([
      { parameter: 'temperature', settings: { temperature: 0.3 }, value: 0.3 },
      { parameter: 'top_p', settings: { topP: 0.8 }, value: 0.8 },
      { parameter: 'top_k', settings: { topK: 20 }, value: 20 },
    ])(
      'forwards $parameter when thinking is disabled',
      async ({ parameter, settings, value }) => {
        prepareJsonFixtureResponse('anthropic-text');
        const result = await provider(modelId).doGenerate({
          prompt: TEST_PROMPT,
          ...settings,
          providerOptions: { anthropic: { thinking: { type: 'disabled' } } },
        });

        const body = await server.calls[0].requestBodyJson;
        expect(body[parameter]).toBe(value);
        expect(body.thinking).toEqual({ type: 'disabled' });
        expect(result.warnings).toEqual([]);
      },
    );
  });

  it('ignores typed ping opt-in for non-streaming requests', async () => {
    prepareJsonFixtureResponse('anthropic-text');
    const result = await model.doGenerate({
      prompt: TEST_PROMPT,
      providerOptions: { anthropic: { includePings: true } },
    });
    expect(result.content.some(part => part.type === 'text')).toBe(true);
    expect(await server.calls[0].requestBodyJson).not.toHaveProperty(
      'includePings',
    );
  });

  it('keeps a later system message in messages with midConversationSystemMessages', async () => {
    prepareJsonFixtureResponse('anthropic-text');
    await model.doGenerate({
      prompt: [
        ...TEST_PROMPT,
        {
          role: 'system',
          content: 'Be concise.',
          providerOptions: {
            anthropic: { cacheControl: { type: 'ephemeral' } },
          },
        },
      ],
      providerOptions: { anthropic: { midConversationSystemMessages: true } },
    });

    const body = await server.calls[0].requestBodyJson;
    expect(body).not.toHaveProperty('system');
    expect(body).not.toHaveProperty('midConversationSystemMessages');
    expect(body.messages).toEqual([
      { role: 'user', content: [{ type: 'text', text: 'Hello' }] },
      {
        role: 'system',
        content: [
          {
            type: 'text',
            text: 'Be concise.',
            cache_control: { type: 'ephemeral' },
          },
        ],
      },
    ]);
    expect(server.calls[0].requestHeaders['anthropic-beta']).toContain(
      'mid-conversation-system-2026-04-07',
    );
  });

  describe('initial per-message effort', () => {
    it.each([
      { method: 'generate', requestEffort: undefined },
      { method: 'generate', requestEffort: 'high' },
      { method: 'stream', requestEffort: undefined },
      { method: 'stream', requestEffort: 'high' },
    ])(
      'should send initial effort via $method with request effort $requestEffort',
      async ({ method, requestEffort }) => {
        const options = {
          prompt: [
            { role: 'system', content: 'initial instructions' },
            {
              role: 'system',
              content: '',
              providerOptions: { anthropic: { effort: 'low' } },
            },
            {
              role: 'system',
              content: '',
              providerOptions: { anthropic: { effort: 'medium' } },
            },
            ...TEST_PROMPT,
          ] satisfies LanguageModelV4Prompt,
          ...(requestEffort != null && {
            providerOptions: { anthropic: { effort: requestEffort } },
          }),
        };

        if (method === 'generate') {
          prepareJsonFixtureResponse('anthropic-text');
          const result = await provider('claude-fable-5-1').doGenerate(options);
          expect(result.warnings).toEqual([]);
        } else {
          prepareChunksFixtureResponse('anthropic-message-delta-input-tokens');
          const result = await provider('claude-fable-5-1').doStream(options);
          const chunks = await convertReadableStreamToArray(result.stream);
          expect(chunks[0]).toEqual({ type: 'stream-start', warnings: [] });
          expect(chunks.some(chunk => chunk.type === 'error')).toBe(false);
        }

        const body = await server.calls[0].requestBodyJson;
        expect(body.system).toEqual([
          { type: 'text', text: 'initial instructions' },
        ]);
        expect(body.messages).toEqual([
          { role: 'system', content: [], output_config: { effort: 'low' } },
          { role: 'system', content: [], output_config: { effort: 'medium' } },
          ...TEST_PROMPT,
        ]);
        expect(body.output_config?.effort).toBe(requestEffort);
        expect(server.calls[0].requestHeaders['anthropic-beta']).toContain(
          'mid-conversation-output-config-2026-07-01',
        );
      },
    );
  });

  describe('pruned programmatic tool history', () => {
    it.each(['generate', 'stream'])(
      'should omit orphaned callers and expose the warning for %s',
      async method => {
        const options = {
          prompt: [
            {
              role: 'assistant',
              content: [
                {
                  type: 'tool-call',
                  toolCallId: 'lookup-call',
                  toolName: 'lookup',
                  input: { ticker: 'AAPL' },
                  providerOptions: {
                    anthropic: {
                      caller: {
                        type: 'code_execution_20250825',
                        toolId: 'pruned-source',
                      },
                    },
                  },
                },
              ],
            },
            {
              role: 'tool',
              content: [
                {
                  type: 'tool-result',
                  toolCallId: 'lookup-call',
                  toolName: 'lookup',
                  output: { type: 'text', value: '185.42' },
                },
              ],
            },
            ...TEST_PROMPT,
          ] satisfies LanguageModelV4Prompt,
        };
        const warnings = [
          {
            type: 'other',
            message:
              'Omitted caller metadata for tool lookup-call because source code execution tool pruned-source is missing from the conversation history.',
          },
        ];

        if (method === 'generate') {
          prepareJsonFixtureResponse('anthropic-text');
          expect((await model.doGenerate(options)).warnings).toEqual(warnings);
        } else {
          prepareChunksFixtureResponse('anthropic-text');
          const result = await model.doStream(options);
          const chunks = await convertReadableStreamToArray(result.stream);
          expect(chunks[0]).toEqual({ type: 'stream-start', warnings });
          expect(chunks.some(chunk => chunk.type === 'error')).toBe(false);
        }

        const body = await server.calls[0].requestBodyJson;
        expect(body.messages[0].content).toEqual([
          {
            type: 'tool_use',
            id: 'lookup-call',
            name: 'lookup',
            input: { ticker: 'AAPL' },
          },
        ]);
        expect(body.messages[1].content[0]).toEqual({
          type: 'tool_result',
          tool_use_id: 'lookup-call',
          content: '185.42',
        });
      },
    );
  });

  describe.each(['generate', 'stream'] as const)(
    'JSON response tool with manual thinking (%s)',
    method => {
      it.each([
        { modelId: 'claude-sonnet-4-20250514', structuredOutputMode: 'auto' },
        { modelId: 'claude-sonnet-4-5', structuredOutputMode: 'jsonTool' },
      ] as const)(
        'should fall back to auto tool choice for $modelId in $structuredOutputMode mode',
        async ({ modelId, structuredOutputMode }) => {
          const options = {
            prompt: TEST_PROMPT,
            maxOutputTokens: 1000,
            providerOptions: {
              anthropic: {
                structuredOutputMode,
                thinking: { type: 'enabled', budgetTokens: 5000 },
              },
            },
            responseFormat: {
              type: 'json' as const,
              schema: { type: 'object' as const, properties: {} },
            },
          };
          const warnings = [
            {
              type: 'unsupported',
              feature: 'toolChoice',
              details: expect.stringContaining(
                'not supported with this model or thinking configuration',
              ),
            },
          ];

          if (method === 'generate') {
            prepareJsonFixtureResponse('anthropic-json-tool.1');
            const result = await provider(modelId).doGenerate(options);
            expect(result.warnings).toEqual(warnings);
            expect(result.content).toEqual([
              { type: 'text', text: expect.stringContaining('"elements"') },
            ]);
            expect(result.finishReason.unified).toBe('stop');
          } else {
            prepareChunksFixtureResponse('anthropic-json-tool.1');
            const result = await provider(modelId).doStream(options);
            const chunks = await convertReadableStreamToArray(result.stream);
            expect(chunks[0]).toEqual({ type: 'stream-start', warnings });
            expect(chunks.some(chunk => chunk.type === 'error')).toBe(false);
          }

          const body = await server.calls[0].requestBodyJson;
          expect(body.thinking).toEqual({
            type: 'enabled',
            budget_tokens: 5000,
          });
          expect(body.tool_choice).toEqual({
            type: 'auto',
            disable_parallel_tool_use: true,
          });
          expect(body.tools).toMatchObject([
            {
              name: 'json',
              description: 'Respond with a JSON object.',
              input_schema: options.responseFormat.schema,
            },
          ]);
        },
      );
    },
  );

  describe.each(['generate', 'stream'] as const)(
    'MCP tools with JSON response tool (%s)',
    method => {
      const mcpServers = [
        { type: 'url', name: 'default', url: 'https://default.invalid/mcp' },
        {
          type: 'url',
          name: 'enabled',
          url: 'https://enabled.invalid/mcp',
          toolConfiguration: { enabled: true, allowedTools: ['selected'] },
        },
        {
          type: 'url',
          name: 'disabled',
          url: 'https://disabled.invalid/mcp',
          toolConfiguration: { enabled: false, allowedTools: ['other'] },
        },
        {
          type: 'url',
          name: 'allowlist',
          url: 'https://allowlist.invalid/mcp',
          toolConfiguration: { allowedTools: ['selected'] },
        },
      ];
      const tools = [
        {
          type: 'function' as const,
          name: 'selected',
          inputSchema: { type: 'object' as const, properties: {} },
        },
        {
          type: 'function' as const,
          name: 'other',
          inputSchema: { type: 'object' as const, properties: {} },
        },
      ];

      beforeEach(() => {
        if (method === 'generate') {
          prepareJsonFixtureResponse('anthropic-json-tool.1');
        } else {
          prepareChunksFixtureResponse('anthropic-json-tool.1');
        }
      });

      describe.each(['auto', 'jsonTool'] as const)(
        'structured output mode %s',
        structuredOutputMode => {
          it.each([
            { type: 'none' },
            { type: 'tool', toolName: 'selected' },
          ] as const)(
            'should disable all MCP tools for $type tool choice',
            async toolChoice => {
              const options = {
                prompt: TEST_PROMPT,
                tools,
                toolChoice,
                responseFormat: {
                  type: 'json' as const,
                  schema: {
                    type: 'object' as const,
                    additionalProperties: true,
                  },
                },
                providerOptions: {
                  anthropic: { mcpServers, structuredOutputMode },
                },
              };

              if (method === 'generate') {
                await provider('claude-sonnet-4-5').doGenerate(options);
              } else {
                const result =
                  await provider('claude-sonnet-4-5').doStream(options);
                const chunks = await convertReadableStreamToArray(
                  result.stream,
                );
                expect(chunks.some(chunk => chunk.type === 'error')).toBe(
                  false,
                );
              }

              const body = await server.calls[0].requestBodyJson;
              expect(body.mcp_servers).toEqual([
                {
                  type: 'url',
                  name: 'default',
                  url: 'https://default.invalid/mcp',
                  tool_configuration: { enabled: false },
                },
                {
                  type: 'url',
                  name: 'enabled',
                  url: 'https://enabled.invalid/mcp',
                  tool_configuration: {
                    enabled: false,
                    allowed_tools: ['selected'],
                  },
                },
                {
                  type: 'url',
                  name: 'disabled',
                  url: 'https://disabled.invalid/mcp',
                  tool_configuration: {
                    enabled: false,
                    allowed_tools: ['other'],
                  },
                },
                {
                  type: 'url',
                  name: 'allowlist',
                  url: 'https://allowlist.invalid/mcp',
                  tool_configuration: {
                    enabled: false,
                    allowed_tools: ['selected'],
                  },
                },
              ]);
              expect(
                body.tools.map((tool: { name: string }) => tool.name),
              ).toEqual(
                toolChoice.type === 'none' ? ['json'] : ['selected', 'json'],
              );
              expect(body.tool_choice).toEqual({
                type: 'any',
                disable_parallel_tool_use: true,
              });
            },
          );
        },
      );

      it.each([undefined, { type: 'auto' }, { type: 'required' }] as const)(
        'should preserve MCP configuration for unrestricted choice %j',
        async toolChoice => {
          const options = {
            prompt: TEST_PROMPT,
            tools,
            toolChoice,
            responseFormat: {
              type: 'json' as const,
              schema: { type: 'object' as const, additionalProperties: true },
            },
            providerOptions: { anthropic: { mcpServers } },
          };
          if (method === 'generate') {
            await provider('claude-sonnet-4-5').doGenerate(options);
          } else {
            const result =
              await provider('claude-sonnet-4-5').doStream(options);
            await convertReadableStreamToArray(result.stream);
          }
          const body = await server.calls[0].requestBodyJson;
          expect(body.mcp_servers).toEqual([
            {
              type: 'url',
              name: 'default',
              url: 'https://default.invalid/mcp',
            },
            {
              type: 'url',
              name: 'enabled',
              url: 'https://enabled.invalid/mcp',
              tool_configuration: {
                enabled: true,
                allowed_tools: ['selected'],
              },
            },
            {
              type: 'url',
              name: 'disabled',
              url: 'https://disabled.invalid/mcp',
              tool_configuration: { enabled: false, allowed_tools: ['other'] },
            },
            {
              type: 'url',
              name: 'allowlist',
              url: 'https://allowlist.invalid/mcp',
              tool_configuration: { allowed_tools: ['selected'] },
            },
          ]);
        },
      );
    },
  );

  describe.each(['generate', 'stream'] as const)(
    'MCP tools with named tool choice fallback (%s)',
    method => {
      it.each([
        { modelId: 'claude-opus-5-5', thinking: undefined },
        {
          modelId: 'claude-sonnet-4-5',
          thinking: { type: 'enabled', budgetTokens: 1024 },
        },
      ] as const)(
        'should disable MCP tools for $modelId with thinking $thinking',
        async ({ modelId, thinking }) => {
          const options = {
            prompt: TEST_PROMPT,
            tools: [
              {
                type: 'function' as const,
                name: 'selected',
                inputSchema: { type: 'object' as const },
              },
              {
                type: 'function' as const,
                name: 'other',
                inputSchema: { type: 'object' as const },
              },
            ],
            toolChoice: { type: 'tool' as const, toolName: 'selected' },
            providerOptions: {
              anthropic: {
                thinking,
                mcpServers: [
                  {
                    type: 'url',
                    name: 'echo',
                    url: 'https://echo.invalid/mcp',
                  },
                ],
              },
            },
          };
          if (method === 'generate') {
            prepareJsonFixtureResponse('anthropic-text');
            await provider(modelId).doGenerate(options);
          } else {
            prepareChunksFixtureResponse('anthropic-text');
            const result = await provider(modelId).doStream(options);
            await convertReadableStreamToArray(result.stream);
          }
          const body = await server.calls[0].requestBodyJson;
          expect(body.tool_choice).toEqual({ type: 'auto' });
          expect(body.tools.map((tool: { name: string }) => tool.name)).toEqual(
            ['selected'],
          );
          expect(body.mcp_servers).toEqual([
            {
              type: 'url',
              name: 'echo',
              url: 'https://echo.invalid/mcp',
              tool_configuration: { enabled: false },
            },
          ]);
        },
      );
    },
  );

  describe.each(['generate', 'stream'] as const)(
    'MCP tools with provider-enforced tool choice (%s)',
    method => {
      describe.each([false, true])(
        'native structured output %s',
        useStructuredOutput => {
          it.each([
            { type: 'none' },
            { type: 'tool', toolName: 'selected' },
          ] as const)(
            'should preserve MCP configuration for $type',
            async toolChoice => {
              const options = {
                prompt: TEST_PROMPT,
                tools: [
                  {
                    type: 'function' as const,
                    name: 'selected',
                    inputSchema: { type: 'object' as const },
                  },
                ],
                toolChoice,
                ...(useStructuredOutput && {
                  responseFormat: {
                    type: 'json' as const,
                    schema: {
                      type: 'object' as const,
                      properties: {},
                      additionalProperties: false,
                    },
                  },
                }),
                providerOptions: {
                  anthropic: {
                    mcpServers: [
                      {
                        type: 'url',
                        name: 'echo',
                        url: 'https://echo.invalid/mcp',
                        toolConfiguration: {
                          enabled: true,
                          allowedTools: ['selected'],
                        },
                      },
                    ],
                  },
                },
              };
              if (method === 'generate') {
                prepareJsonFixtureResponse('anthropic-text');
                await provider('claude-sonnet-4-5').doGenerate(options);
              } else {
                prepareChunksFixtureResponse('anthropic-text');
                const result =
                  await provider('claude-sonnet-4-5').doStream(options);
                await convertReadableStreamToArray(result.stream);
              }
              const body = await server.calls[0].requestBodyJson;
              expect(body.tool_choice).toEqual(
                toolChoice.type === 'none'
                  ? { type: 'none' }
                  : { type: 'tool', name: 'selected' },
              );
              expect(
                body.tools.map((tool: { name: string }) => tool.name),
              ).toEqual(['selected']);
              expect(body.output_config?.format?.type).toEqual(
                useStructuredOutput ? 'json_schema' : undefined,
              );
              expect(body.mcp_servers).toEqual([
                {
                  type: 'url',
                  name: 'echo',
                  url: 'https://echo.invalid/mcp',
                  tool_configuration: {
                    enabled: true,
                    allowed_tools: ['selected'],
                  },
                },
              ]);
            },
          );
        },
      );
    },
  );

  describe.each(['generate', 'stream'] as const)(
    'named tool choice with inline tools (%s)',
    method => {
      const selectedTool = {
        type: 'function' as const,
        name: 'selected',
        inputSchema: { type: 'object' as const },
      };
      const thinking = { type: 'enabled', budgetTokens: 1024 };

      it.each([false, true])(
        'should keep ignoring initial system tool additions with JSON tool %s',
        async useJsonTool => {
          prepareJsonFixtureResponse(
            useJsonTool ? 'anthropic-json-tool.1' : 'anthropic-text',
          );
          const options = {
            prompt: [
              {
                role: 'system',
                content: 'Initial instructions',
                providerOptions: {
                  anthropic: {
                    toolChanges: [
                      {
                        type: 'tool_addition',
                        tool: { ...selectedTool, name: 'other' },
                      },
                    ],
                  },
                },
              },
              ...TEST_PROMPT,
            ] satisfies LanguageModelV4Prompt,
            tools: [selectedTool],
            toolChoice: { type: 'tool' as const, toolName: 'selected' },
            providerOptions: {
              anthropic: { thinking, structuredOutputMode: 'jsonTool' },
            },
            ...(useJsonTool && {
              responseFormat: {
                type: 'json' as const,
                schema: { type: 'object' as const, properties: {} },
              },
            }),
          };

          if (method === 'stream') {
            prepareChunksFixtureResponse(
              useJsonTool
                ? 'anthropic-json-tool.1'
                : 'anthropic-message-delta-input-tokens',
            );
          }
          const result =
            method === 'generate'
              ? await provider('claude-haiku-4-5').doGenerate(options)
              : await provider('claude-haiku-4-5').doStream(options);
          const warnings =
            'stream' in result
              ? (await convertReadableStreamToArray(result.stream)).find(
                  part => part.type === 'stream-start',
                )?.warnings
              : result.warnings;

          const body = await server.calls[0].requestBodyJson;
          expect(body.system).toEqual([
            { type: 'text', text: 'Initial instructions' },
          ]);
          expect(body.messages).toHaveLength(1);
          expect(body.messages[0].role).toBe('user');
          expect(warnings).toContainEqual({
            type: 'other',
            message:
              'tool changes on the initial system message are not supported by Anthropic. ' +
              'Configure the initial tool set via the tools option instead. ' +
              'The tool changes have been ignored.',
          });
        },
      );

      describe.each([
        { ...selectedTool, name: 'other' },
        {
          type: 'provider' as const,
          id: 'anthropic.web_search_20250305',
          name: 'web_search',
          args: {},
        },
        {
          type: 'provider' as const,
          id: 'anthropic.web_fetch_20250910',
          name: 'web_fetch',
          args: {},
        },
        {
          type: 'provider' as const,
          id: 'anthropic.web_search_20250305',
          name: 'selected',
          args: {},
        },
      ])('$name', inlineTool => {
        it.each([
          { modelId: 'claude-haiku-4-5', source: 'providerOptions' },
          { modelId: 'claude-haiku-4-5', source: 'reasoning' },
          { modelId: 'claude-opus-5-5', source: 'model' },
          { modelId: 'claude-haiku-4-5', source: 'inlineOnly' },
        ])(
          'should reject conflicting additions before sending a request for $modelId via $source',
          async ({ modelId, source }) => {
            prepareJsonFixtureResponse('anthropic-text');

            const options = {
              prompt: [
                ...TEST_PROMPT,
                {
                  role: 'system',
                  content: '',
                  providerOptions: {
                    anthropic: {
                      toolChanges: [
                        { type: 'tool_addition', tool: inlineTool },
                      ],
                    },
                  },
                },
                // Also check definitions replayed from earlier turns.
                ...(source === 'providerOptions'
                  ? []
                  : [
                      {
                        role: 'assistant' as const,
                        content: [{ type: 'text' as const, text: 'OK.' }],
                      },
                      ...TEST_PROMPT,
                    ]),
              ] satisfies LanguageModelV4Prompt,
              ...(source !== 'inlineOnly' && { tools: [selectedTool] }),
              toolChoice: { type: 'tool' as const, toolName: 'selected' },
              ...(source === 'reasoning'
                ? { reasoning: 'low' as const }
                : source !== 'model'
                  ? { providerOptions: { anthropic: { thinking } } }
                  : {}),
            };

            await expect(
              method === 'generate'
                ? provider(modelId).doGenerate(options)
                : provider(modelId).doStream(options),
            ).rejects.toThrow(InvalidArgumentError);
            expect(server.calls).toHaveLength(0);
          },
        );
      });

      it.each([
        {
          modelId: 'claude-haiku-4-5',
          thinking,
          toolName: 'selected',
          choice: 'tool',
        },
        {
          modelId: 'claude-haiku-4-5',
          thinking,
          toolName: 'other',
          choice: 'auto',
        },
        {
          modelId: 'claude-haiku-4-5',
          thinking,
          toolName: 'other',
          choice: 'required',
        },
        {
          modelId: 'claude-sonnet-4-6',
          thinking: { type: 'adaptive' },
          toolName: 'other',
          choice: 'tool',
        },
        {
          modelId: 'claude-haiku-5-5',
          thinking,
          toolName: 'other',
          choice: 'tool',
        },
      ] as const)(
        'should preserve inline $toolName with $choice choice on $modelId',
        async ({ modelId, thinking, toolName, choice }) => {
          const options = {
            prompt: [
              ...TEST_PROMPT,
              {
                role: 'system',
                content: '',
                providerOptions: {
                  anthropic: {
                    toolChanges: [
                      {
                        type: 'tool_addition',
                        tool: { ...selectedTool, name: toolName },
                      },
                    ],
                  },
                },
              },
            ] satisfies LanguageModelV4Prompt,
            toolChoice:
              choice === 'tool'
                ? { type: 'tool' as const, toolName: 'selected' }
                : { type: choice },
            providerOptions: { anthropic: { thinking } },
          };

          if (method === 'generate') {
            prepareJsonFixtureResponse('anthropic-text');
            await provider(modelId).doGenerate(options);
          } else {
            prepareChunksFixtureResponse(
              'anthropic-message-delta-input-tokens',
            );
            const result = await provider(modelId).doStream(options);
            await convertReadableStreamToArray(result.stream);
          }

          const body = await server.calls[0].requestBodyJson;
          expect(body.tools).toBeUndefined();
          expect(body.messages[1].content[0]).toMatchObject({
            type: 'tool_addition',
            tool: { type: 'tool_definition', definition: { name: toolName } },
          });
          expect(body.tool_choice).toEqual(
            choice === 'tool' && modelId !== 'claude-haiku-4-5'
              ? { type: 'tool', name: 'selected' }
              : { type: 'auto' },
          );
        },
      );

      describe.each([false, true])(
        'JSON response tool (thinking %s)',
        useThinking => {
          // Opus 4.6 supports the budget thinking exercised by these cases.
          const responseFormat = {
            type: 'json' as const,
            schema: { type: 'object' as const, properties: {} },
          };

          it.each([
            { choice: 'tool', providerAlias: false, reuseSelectedName: false },
            { choice: 'none', providerAlias: false, reuseSelectedName: false },
            { choice: 'tool', providerAlias: true, reuseSelectedName: false },
            { choice: 'tool', providerAlias: false, reuseSelectedName: true },
            { choice: 'tool', providerAlias: true, reuseSelectedName: true },
          ] as const)(
            'should reject conflicting inline tools with $choice choice, providerAlias=$providerAlias and reuseSelectedName=$reuseSelectedName before sending a request',
            async ({ choice, providerAlias, reuseSelectedName }) => {
              prepareJsonFixtureResponse('anthropic-json-tool.1');

              const providerTool = {
                type: 'provider' as const,
                id: 'anthropic.web_fetch_20250910' as const,
                name: 'selected',
                args: {},
              };
              const options = {
                prompt: [
                  ...TEST_PROMPT,
                  {
                    role: 'system',
                    content: '',
                    providerOptions: {
                      anthropic: {
                        toolChanges: [
                          {
                            type: 'tool_addition',
                            tool: {
                              ...providerTool,
                              ...(reuseSelectedName
                                ? { id: 'anthropic.web_search_20250305' }
                                : {}),
                              name: reuseSelectedName
                                ? 'selected'
                                : providerAlias
                                  ? 'other'
                                  : 'web_fetch',
                            },
                          },
                        ],
                      },
                    },
                  },
                ] satisfies LanguageModelV4Prompt,
                tools: [providerAlias ? providerTool : selectedTool],
                toolChoice:
                  choice === 'tool'
                    ? { type: 'tool' as const, toolName: 'selected' }
                    : { type: choice },
                responseFormat,
                providerOptions: {
                  anthropic: {
                    structuredOutputMode: 'jsonTool',
                    ...(useThinking && { thinking }),
                  },
                },
              };

              await expect(
                method === 'generate'
                  ? provider('claude-opus-4-6').doGenerate(options)
                  : provider('claude-opus-4-6').doStream(options),
              ).rejects.toThrow(InvalidArgumentError);
              expect(server.calls).toHaveLength(0);
            },
          );

          it.each([
            { choice: 'tool', providerAlias: false, inlineOnly: false },
            { choice: 'auto', providerAlias: false, inlineOnly: false },
            { choice: 'required', providerAlias: false, inlineOnly: false },
            { choice: 'tool', providerAlias: true, inlineOnly: false },
            { choice: 'tool', providerAlias: false, inlineOnly: true },
            { choice: 'tool', providerAlias: true, inlineOnly: true },
          ] as const)(
            'should preserve allowed inline tools with $choice choice, providerAlias=$providerAlias and inlineOnly=$inlineOnly',
            async ({ choice, providerAlias, inlineOnly }) => {
              const inlineTool = providerAlias
                ? {
                    type: 'provider' as const,
                    id: 'anthropic.web_search_20250305' as const,
                    name: 'selected',
                    args: {},
                  }
                : {
                    ...selectedTool,
                    name: choice === 'tool' ? 'selected' : 'other',
                  };
              const options = {
                prompt: [
                  ...TEST_PROMPT,
                  {
                    role: 'system',
                    content: '',
                    providerOptions: {
                      anthropic: {
                        toolChanges: [
                          { type: 'tool_addition', tool: inlineTool },
                        ],
                      },
                    },
                  },
                ] satisfies LanguageModelV4Prompt,
                tools: inlineOnly
                  ? []
                  : [providerAlias ? inlineTool : selectedTool],
                toolChoice:
                  choice === 'tool'
                    ? { type: 'tool' as const, toolName: 'selected' }
                    : { type: choice },
                responseFormat,
                providerOptions: {
                  anthropic: {
                    structuredOutputMode: 'jsonTool',
                    ...(useThinking && { thinking }),
                  },
                },
              };

              if (method === 'generate') {
                prepareJsonFixtureResponse('anthropic-json-tool.1');
                await provider('claude-opus-4-6').doGenerate(options);
              } else {
                prepareChunksFixtureResponse('anthropic-json-tool.1');
                const result =
                  await provider('claude-opus-4-6').doStream(options);
                await convertReadableStreamToArray(result.stream);
              }

              const body = await server.calls[0].requestBodyJson;
              expect(body.tool_choice).toEqual({
                type: useThinking ? 'auto' : 'any',
                disable_parallel_tool_use: true,
              });
              expect(
                body.tools.map((tool: { name: string }) => tool.name),
              ).toEqual(
                inlineOnly
                  ? ['json']
                  : [providerAlias ? 'web_search' : 'selected', 'json'],
              );
              expect(body.messages[1].content[0]).toMatchObject({
                type: 'tool_addition',
                tool: {
                  type: 'tool_definition',
                  definition: {
                    name: providerAlias ? 'web_search' : inlineTool.name,
                  },
                },
              });
            },
          );
        },
      );
    },
  );

  describe('doGenerate', () => {
    describe('forced tool choice with thinking', () => {
      const tools = ['lookup', 'other'].map(name => ({
        type: 'function' as const,
        name,
        inputSchema: { type: 'object' as const, properties: {} },
      }));

      describe.each([
        { type: 'required' as const },
        { type: 'tool' as const, toolName: 'lookup' },
      ])('$type', toolChoice => {
        it.each(['providerOptions', 'reasoning'] as const)(
          'should fall back to auto for manual thinking set through %s',
          async source => {
            prepareJsonFixtureResponse('anthropic-text');

            const result = await provider('claude-haiku-4-5').doGenerate({
              prompt: TEST_PROMPT,
              tools,
              toolChoice,
              ...(source === 'reasoning'
                ? { reasoning: 'low' as const }
                : {
                    providerOptions: {
                      anthropic: {
                        thinking: { type: 'enabled', budgetTokens: 5000 },
                      },
                    },
                  }),
            });

            const body = await server.calls[0].requestBodyJson;
            expect(body.thinking.type).toBe('enabled');
            expect(body.tool_choice).toEqual({ type: 'auto' });
            expect(
              body.tools.map((tool: { name: string }) => tool.name),
            ).toEqual(
              toolChoice.type === 'tool' ? ['lookup'] : ['lookup', 'other'],
            );
            expect(result.warnings).toEqual([
              {
                type: 'unsupported',
                feature: 'toolChoice',
                details: expect.stringContaining(
                  'not supported with this model or thinking configuration',
                ),
              },
            ]);
          },
        );

        it.each([
          { modelId: 'claude-haiku-4-5', thinkingType: 'disabled' },
          { modelId: 'claude-sonnet-4-6', thinkingType: 'adaptive' },
          // Budget thinking is normalized to adaptive on this model.
          { modelId: 'claude-haiku-5-5', thinkingType: 'enabled' },
        ])(
          'should preserve forced tool choice for $modelId with $thinkingType thinking',
          async ({ modelId, thinkingType }) => {
            prepareJsonFixtureResponse('anthropic-text');

            const result = await provider(modelId).doGenerate({
              prompt: TEST_PROMPT,
              tools,
              toolChoice,
              providerOptions: {
                anthropic: {
                  thinking: { type: thinkingType },
                },
              },
            });

            const body = await server.calls[0].requestBodyJson;
            expect(body.thinking.type).toBe(
              thinkingType === 'disabled' ? 'disabled' : 'adaptive',
            );
            expect(body.tool_choice).toEqual(
              toolChoice.type === 'tool'
                ? { type: 'tool', name: 'lookup' }
                : { type: 'any' },
            );
            expect(body.tools).toHaveLength(2);
            expect(result.warnings).not.toContainEqual(
              expect.objectContaining({ feature: 'toolChoice' }),
            );
          },
        );
      });
    });

    describe('reasoning (thinking enabled)', () => {
      it('should pass thinking config; add budget tokens; clear out temperature, top_p, top_k; and return warnings', async () => {
        prepareJsonFixtureResponse('anthropic-text');

        const result = await provider('claude-sonnet-4-5').doGenerate({
          prompt: TEST_PROMPT,
          maxOutputTokens: 20000,
          temperature: 0.5,
          topP: 0.7,
          topK: 0.1,
          providerOptions: {
            anthropic: {
              thinking: { type: 'enabled', budgetTokens: 1000 },
            } satisfies AnthropicLanguageModelOptions,
          },
        });

        expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(`
          {
            "max_tokens": 21000,
            "messages": [
              {
                "content": [
                  {
                    "text": "Hello",
                    "type": "text",
                  },
                ],
                "role": "user",
              },
            ],
            "model": "claude-sonnet-4-5",
            "thinking": {
              "budget_tokens": 1000,
              "type": "enabled",
            },
          }
        `);

        expect(result.warnings).toMatchInlineSnapshot(`
          [
            {
              "details": "temperature is not supported when thinking is enabled",
              "feature": "temperature",
              "type": "unsupported",
            },
            {
              "details": "topK is not supported when thinking is enabled",
              "feature": "topK",
              "type": "unsupported",
            },
            {
              "details": "topP is not supported when thinking is enabled",
              "feature": "topP",
              "type": "unsupported",
            },
          ]
        `);
      });

      it('should extract reasoning response', async () => {
        server.urls['https://api.anthropic.com/v1/messages'].response = {
          type: 'json-value',
          body: {
            id: 'msg_017TfcQ4AgGxKyBduUpqYPZn',
            type: 'message',
            role: 'assistant',
            content: [
              {
                type: 'thinking',
                thinking: 'I am thinking...',
                signature: '1234567890',
              },
              { type: 'text', text: 'Hello, World!' },
            ],
            model: 'claude-3-haiku-20240307',
            stop_reason: 'end_turn',
            stop_sequence: null,
            usage: { input_tokens: 4, output_tokens: 30 },
          },
        };

        const { content } = await model.doGenerate({
          prompt: TEST_PROMPT,
        });

        expect(content).toMatchInlineSnapshot(`
          [
            {
              "providerMetadata": {
                "anthropic": {
                  "signature": "1234567890",
                },
              },
              "text": "I am thinking...",
              "type": "reasoning",
            },
            {
              "text": "Hello, World!",
              "type": "text",
            },
          ]
        `);
      });

      it('should preserve container upload response blocks as custom content', async () => {
        server.urls['https://api.anthropic.com/v1/messages'].response = {
          type: 'json-value',
          body: {
            id: 'msg_container_upload',
            type: 'message',
            role: 'assistant',
            content: [
              { type: 'text', text: 'Done' },
              { type: 'container_upload', file_id: 'file_123' },
            ],
            model: 'claude-3-haiku-20240307',
            stop_reason: 'end_turn',
            stop_sequence: null,
            usage: { input_tokens: 4, output_tokens: 2 },
          },
        };

        const { content } = await model.doGenerate({ prompt: TEST_PROMPT });

        expect(content).toContainEqual({
          type: 'custom',
          kind: 'anthropic.container_upload',
          providerMetadata: { anthropic: { fileId: 'file_123' } },
        });
      });

      it('should use default budget when thinking type is enabled without budgetTokens', async () => {
        prepareJsonFixtureResponse('anthropic-text');

        const result = await provider('claude-sonnet-4-5').doGenerate({
          prompt: TEST_PROMPT,
          providerOptions: {
            anthropic: {
              thinking: { type: 'enabled' },
            } satisfies AnthropicLanguageModelOptions,
          },
        });

        expect(await server.calls[0].requestBodyJson).toMatchObject({
          thinking: {
            type: 'enabled',
            budget_tokens: 1024,
          },
        });

        expect(result.warnings).toContainEqual({
          type: 'compatibility',
          feature: 'extended thinking',
          details:
            'thinking budget is required when thinking is enabled. using default budget of 1024 tokens.',
        });
      });
    });

    describe('reasoning (adaptive thinking)', () => {
      it('should send adaptive thinking without budget_tokens', async () => {
        prepareJsonFixtureResponse('anthropic-text');

        const result = await provider('claude-opus-4-6').doGenerate({
          prompt: TEST_PROMPT,
          providerOptions: {
            anthropic: {
              thinking: { type: 'adaptive' },
            } satisfies AnthropicLanguageModelOptions,
          },
        });

        const requestBody = await server.calls[0].requestBodyJson;
        expect(requestBody).toMatchObject({
          thinking: {
            type: 'adaptive',
          },
        });
        expect(requestBody.thinking.budget_tokens).toBeUndefined();

        expect(result.warnings).toEqual([]);
      });

      it('should report thinking tokens as reasoning usage', async () => {
        prepareJsonFixtureResponse('anthropic-claude-opus-5-reasoning-high.1');

        const result = await provider('claude-opus-5').doGenerate({
          prompt: TEST_PROMPT,
          reasoning: 'high',
        });

        expect(result.usage.outputTokens).toEqual({
          total: 1699,
          text: 1560,
          reasoning: 139,
        });
      });
    });

    describe('reasoning (thinking disabled)', () => {
      it('should forward thinking { type: "disabled" } to the API instead of stripping it', async () => {
        prepareJsonFixtureResponse('anthropic-text');

        const result = await provider('claude-sonnet-5').doGenerate({
          prompt: TEST_PROMPT,
          maxOutputTokens: 100,
          providerOptions: {
            anthropic: {
              thinking: { type: 'disabled' },
            } satisfies AnthropicLanguageModelOptions,
          },
        });

        const requestBody = await server.calls[0].requestBodyJson;
        expect(requestBody.thinking).toEqual({ type: 'disabled' });
        // disabled thinking must not reserve a thinking budget in max_tokens
        expect(requestBody.max_tokens).toBe(100);
        expect(result.warnings).toEqual([]);
      });

      it('should not strip temperature / topP / topK when thinking is disabled', async () => {
        prepareJsonFixtureResponse('anthropic-text');

        const result = await provider('claude-sonnet-4-5').doGenerate({
          prompt: TEST_PROMPT,
          maxOutputTokens: 100,
          temperature: 0.5,
          topK: 0.1,
          providerOptions: {
            anthropic: {
              thinking: { type: 'disabled' },
            } satisfies AnthropicLanguageModelOptions,
          },
        });

        const requestBody = await server.calls[0].requestBodyJson;
        expect(requestBody.thinking).toEqual({ type: 'disabled' });
        // unlike enabled thinking, disabled thinking keeps sampling params
        expect(requestBody.temperature).toBe(0.5);
        expect(requestBody.top_k).toBe(0.1);
        expect(result.warnings).toEqual([]);
      });
    });

    describe('top-level reasoning (newer models with adaptive thinking)', () => {
      it('should not set thinking config when reasoning is "provider-default"', async () => {
        prepareJsonFixtureResponse('anthropic-text');

        const result = await provider('claude-sonnet-4-6').doGenerate({
          prompt: TEST_PROMPT,
          reasoning: 'provider-default',
        });

        const requestBody = await server.calls[0].requestBodyJson;
        expect(requestBody.thinking).toBeUndefined();
        expect(requestBody.output_config).toBeUndefined();
        expect(result.warnings).toEqual([]);
      });

      it('should map reasoning "none" to thinking disabled', async () => {
        prepareJsonFixtureResponse('anthropic-text');

        const result = await provider('claude-sonnet-4-6').doGenerate({
          prompt: TEST_PROMPT,
          reasoning: 'none',
        });

        const requestBody = await server.calls[0].requestBodyJson;
        expect(requestBody.thinking).toEqual({ type: 'disabled' });
        expect(requestBody.output_config).toBeUndefined();
        expect(result.warnings).toEqual([]);
      });

      it('should map reasoning "low" to adaptive thinking with effort "low"', async () => {
        prepareJsonFixtureResponse('anthropic-text');

        const result = await provider('claude-sonnet-4-6').doGenerate({
          prompt: TEST_PROMPT,
          reasoning: 'low',
        });

        const requestBody = await server.calls[0].requestBodyJson;
        expect(requestBody).toMatchObject({
          thinking: { type: 'adaptive', display: 'summarized' },
          output_config: { effort: 'low' },
        });
        expect(result.warnings).toEqual([]);
      });

      it('should map reasoning "medium" to adaptive thinking with effort "medium"', async () => {
        prepareJsonFixtureResponse('anthropic-text');

        const result = await provider('claude-sonnet-4-6').doGenerate({
          prompt: TEST_PROMPT,
          reasoning: 'medium',
        });

        const requestBody = await server.calls[0].requestBodyJson;
        expect(requestBody).toMatchObject({
          thinking: { type: 'adaptive', display: 'summarized' },
          output_config: { effort: 'medium' },
        });
        expect(result.warnings).toEqual([]);
      });

      it('should map reasoning "high" to adaptive thinking with effort "high"', async () => {
        prepareJsonFixtureResponse('anthropic-text');

        const result = await provider('claude-sonnet-4-6').doGenerate({
          prompt: TEST_PROMPT,
          reasoning: 'high',
        });

        const requestBody = await server.calls[0].requestBodyJson;
        expect(requestBody).toMatchObject({
          thinking: { type: 'adaptive', display: 'summarized' },
          output_config: { effort: 'high' },
        });
        expect(result.warnings).toEqual([]);
      });

      it('should map reasoning "xhigh" to adaptive thinking with effort "high"', async () => {
        prepareJsonFixtureResponse('anthropic-text');

        const result = await provider('claude-sonnet-4-6').doGenerate({
          prompt: TEST_PROMPT,
          reasoning: 'xhigh',
        });

        const requestBody = await server.calls[0].requestBodyJson;
        expect(requestBody).toMatchObject({
          thinking: { type: 'adaptive', display: 'summarized' },
          output_config: { effort: 'high' },
        });
        expect(result.warnings).toContainEqual({
          type: 'compatibility',
          feature: 'reasoning',
          details:
            'reasoning "xhigh" is not directly supported by this model. mapped to effort "high".',
        });
      });

      it('should map reasoning "max" directly to adaptive thinking with effort "max"', async () => {
        prepareJsonFixtureResponse('anthropic-text');

        const result = await provider('claude-sonnet-4-6').doGenerate({
          prompt: TEST_PROMPT,
          reasoning: 'max',
        });

        const requestBody = await server.calls[0].requestBodyJson;
        expect(requestBody).toMatchObject({
          thinking: { type: 'adaptive', display: 'summarized' },
          output_config: { effort: 'max' },
        });
        expect(result.warnings).toEqual([]);
      });

      it('should map reasoning "minimal" to adaptive thinking with effort "low" and emit compatibility warning', async () => {
        prepareJsonFixtureResponse('anthropic-text');

        const result = await provider('claude-opus-4-6').doGenerate({
          prompt: TEST_PROMPT,
          reasoning: 'minimal',
        });

        const requestBody = await server.calls[0].requestBodyJson;
        expect(requestBody).toMatchObject({
          thinking: { type: 'adaptive', display: 'summarized' },
          output_config: { effort: 'low' },
        });
        expect(result.warnings).toContainEqual({
          type: 'compatibility',
          feature: 'reasoning',
          details:
            'reasoning "minimal" is not directly supported by this model. mapped to effort "low".',
        });
      });

      it('should strip temperature, topP, topK when reasoning enables thinking', async () => {
        prepareJsonFixtureResponse('anthropic-text');

        const result = await provider('claude-sonnet-4-6').doGenerate({
          prompt: TEST_PROMPT,
          reasoning: 'high',
          temperature: 0.5,
          topP: 0.7,
          topK: 10,
        });

        const requestBody = await server.calls[0].requestBodyJson;
        expect(requestBody.temperature).toBeUndefined();
        expect(requestBody.top_p).toBeUndefined();
        expect(requestBody.top_k).toBeUndefined();
        expect(result.warnings).toContainEqual({
          type: 'unsupported',
          feature: 'temperature',
          details: 'temperature is not supported when thinking is enabled',
        });
        expect(result.warnings).toContainEqual({
          type: 'unsupported',
          feature: 'topK',
          details: 'topK is not supported when thinking is enabled',
        });
        expect(result.warnings).toContainEqual({
          type: 'unsupported',
          feature: 'topP',
          details: 'topP is not supported when thinking is enabled',
        });
      });
    });

    describe('top-level reasoning (older models with budget-based thinking)', () => {
      it('should not set thinking config when reasoning is "provider-default"', async () => {
        prepareJsonFixtureResponse('anthropic-text');

        const result = await provider('claude-sonnet-4-5').doGenerate({
          prompt: TEST_PROMPT,
          reasoning: 'provider-default',
        });

        const requestBody = await server.calls[0].requestBodyJson;
        expect(requestBody.thinking).toBeUndefined();
        expect(result.warnings).toEqual([]);
      });

      it('should map reasoning "none" to thinking disabled', async () => {
        prepareJsonFixtureResponse('anthropic-text');

        const result = await provider('claude-sonnet-4-5').doGenerate({
          prompt: TEST_PROMPT,
          reasoning: 'none',
        });

        const requestBody = await server.calls[0].requestBodyJson;
        expect(requestBody.thinking).toEqual({ type: 'disabled' });
        expect(result.warnings).toEqual([]);
      });

      it('should map reasoning "minimal" to enabled thinking with ~2% budget', async () => {
        prepareJsonFixtureResponse('anthropic-text');

        await provider('claude-sonnet-4-5').doGenerate({
          prompt: TEST_PROMPT,
          reasoning: 'minimal',
        });

        const requestBody = await server.calls[0].requestBodyJson;
        expect(requestBody).toMatchObject({
          thinking: { type: 'enabled', budget_tokens: 1280 },
        });
      });

      it('should map reasoning "low" to enabled thinking with ~10% budget', async () => {
        prepareJsonFixtureResponse('anthropic-text');

        await provider('claude-sonnet-4-5').doGenerate({
          prompt: TEST_PROMPT,
          reasoning: 'low',
        });

        const requestBody = await server.calls[0].requestBodyJson;
        expect(requestBody).toMatchObject({
          thinking: { type: 'enabled', budget_tokens: 6400 },
        });
      });

      it('should map reasoning "medium" to enabled thinking with ~30% budget', async () => {
        prepareJsonFixtureResponse('anthropic-text');

        await provider('claude-sonnet-4-5').doGenerate({
          prompt: TEST_PROMPT,
          reasoning: 'medium',
        });

        const requestBody = await server.calls[0].requestBodyJson;
        expect(requestBody).toMatchObject({
          thinking: { type: 'enabled', budget_tokens: 19200 },
        });
      });

      it('should map reasoning "high" to enabled thinking with ~60% budget', async () => {
        prepareJsonFixtureResponse('anthropic-text');

        await provider('claude-sonnet-4-5').doGenerate({
          prompt: TEST_PROMPT,
          reasoning: 'high',
        });

        const requestBody = await server.calls[0].requestBodyJson;
        expect(requestBody).toMatchObject({
          thinking: { type: 'enabled', budget_tokens: 38400 },
        });
      });

      it('should map reasoning "xhigh" to enabled thinking with ~90% budget', async () => {
        prepareJsonFixtureResponse('anthropic-text');

        await provider('claude-sonnet-4-5').doGenerate({
          prompt: TEST_PROMPT,
          reasoning: 'xhigh',
        });

        const requestBody = await server.calls[0].requestBodyJson;
        expect(requestBody).toMatchObject({
          thinking: { type: 'enabled', budget_tokens: 57600 },
        });
      });

      it('should clamp budget to minimum 1024 tokens', async () => {
        prepareJsonFixtureResponse('anthropic-text');

        await provider('claude-3-haiku-20240307').doGenerate({
          prompt: TEST_PROMPT,
          reasoning: 'minimal',
        });

        const requestBody = await server.calls[0].requestBodyJson;
        expect(requestBody).toMatchObject({
          thinking: { type: 'enabled', budget_tokens: 1024 },
        });
      });

      it('should adjust max_tokens to include thinking budget', async () => {
        prepareJsonFixtureResponse('anthropic-text');

        await provider('claude-sonnet-4-5').doGenerate({
          prompt: TEST_PROMPT,
          reasoning: 'low',
          maxOutputTokens: 10000,
        });

        const requestBody = await server.calls[0].requestBodyJson;
        expect(requestBody.max_tokens).toBe(16400);
        expect(requestBody.thinking.budget_tokens).toBe(6400);
      });

      it('should strip temperature, topP, topK when reasoning enables thinking', async () => {
        prepareJsonFixtureResponse('anthropic-text');

        const result = await provider('claude-sonnet-4-5').doGenerate({
          prompt: TEST_PROMPT,
          reasoning: 'medium',
          temperature: 0.5,
          topP: 0.7,
          topK: 10,
        });

        const requestBody = await server.calls[0].requestBodyJson;
        expect(requestBody.temperature).toBeUndefined();
        expect(requestBody.top_p).toBeUndefined();
        expect(requestBody.top_k).toBeUndefined();
        expect(result.warnings).toContainEqual({
          type: 'unsupported',
          feature: 'temperature',
          details: 'temperature is not supported when thinking is enabled',
        });
      });
    });

    describe('forward-compatible defaults for unknown Claude models', () => {
      it('should map xhigh reasoning to adaptive thinking with xhigh effort', async () => {
        prepareJsonFixtureResponse('anthropic-text');

        const result = await provider('claude-future-9').doGenerate({
          prompt: TEST_PROMPT,
          maxOutputTokens: 100,
          reasoning: 'xhigh',
        });

        const requestBody = await server.calls[0].requestBodyJson;
        expect(requestBody.thinking).toEqual({
          type: 'adaptive',
          display: 'summarized',
        });
        expect(requestBody.thinking.budget_tokens).toBeUndefined();
        expect(requestBody.output_config).toEqual({ effort: 'xhigh' });
        expect(result.warnings).toEqual([]);
      });

      it('should strip unsupported sampling parameters with warnings', async () => {
        prepareJsonFixtureResponse('anthropic-text');

        const result = await provider('claude-future-9').doGenerate({
          prompt: TEST_PROMPT,
          maxOutputTokens: 100,
          temperature: 0.5,
          topP: 0.7,
          topK: 10,
        });

        const requestBody = await server.calls[0].requestBodyJson;
        expect(requestBody.temperature).toBeUndefined();
        expect(requestBody.top_p).toBeUndefined();
        expect(requestBody.top_k).toBeUndefined();
        expect(result.warnings).toEqual([
          {
            type: 'unsupported',
            feature: 'temperature',
            details:
              'temperature is not supported by claude-future-9 and will be ignored',
          },
          {
            type: 'unsupported',
            feature: 'topK',
            details:
              'topK is not supported by claude-future-9 and will be ignored',
          },
          {
            type: 'unsupported',
            feature: 'topP',
            details:
              'topP is not supported by claude-future-9 and will be ignored',
          },
        ]);
      });

      it('should use native structured output without a JSON tool fallback', async () => {
        prepareJsonFixtureResponse('anthropic-json-output-format.1');

        await provider('claude-future-9').doGenerate({
          prompt: TEST_PROMPT,
          maxOutputTokens: 100,
          responseFormat: {
            type: 'json',
            schema: {
              type: 'object',
              properties: {
                name: { type: 'string' },
              },
              required: ['name'],
              additionalProperties: false,
            },
          },
        });

        const requestBody = await server.calls[0].requestBodyJson;
        expect(requestBody.output_config).toMatchInlineSnapshot(`
          {
            "format": {
              "schema": {
                "additionalProperties": false,
                "properties": {
                  "name": {
                    "type": "string",
                  },
                },
                "required": [
                  "name",
                ],
                "type": "object",
              },
              "type": "json_schema",
            },
          }
        `);
        expect(requestBody.tools).toBeUndefined();
        expect(requestBody.tool_choice).toBeUndefined();
      });
    });

    describe('legacy Claude model defaults', () => {
      it('should retain sampling parameters and the JSON tool fallback', async () => {
        prepareJsonFixtureResponse('anthropic-json-tool.1');

        await provider('claude-3-5-sonnet-20241022').doGenerate({
          prompt: TEST_PROMPT,
          maxOutputTokens: 100,
          temperature: 0.5,
          topK: 10,
          responseFormat: {
            type: 'json',
            schema: {
              type: 'object',
              properties: {
                name: { type: 'string' },
              },
              required: ['name'],
              additionalProperties: false,
            },
          },
        });

        const requestBody = await server.calls[0].requestBodyJson;
        expect(requestBody.temperature).toBe(0.5);
        expect(requestBody.top_k).toBe(10);
        expect(requestBody.output_config).toBeUndefined();
        expect(requestBody.tools).toHaveLength(1);
        expect(requestBody.tools[0].name).toBe('json');
      });
    });

    describe('top-level reasoning (providerOptions precedence)', () => {
      it('should let anthropic.thinking take precedence over top-level reasoning', async () => {
        prepareJsonFixtureResponse('anthropic-text');

        await provider('claude-sonnet-4-6').doGenerate({
          prompt: TEST_PROMPT,
          reasoning: 'high',
          providerOptions: {
            anthropic: {
              thinking: { type: 'disabled' },
            } satisfies AnthropicLanguageModelOptions,
          },
        });

        const requestBody = await server.calls[0].requestBodyJson;
        expect(requestBody.thinking).toEqual({ type: 'disabled' });
        expect(requestBody.output_config).toBeUndefined();
      });

      it('should let anthropic.effort take precedence over top-level reasoning', async () => {
        prepareJsonFixtureResponse('anthropic-text');

        await provider('claude-sonnet-4-6').doGenerate({
          prompt: TEST_PROMPT,
          reasoning: 'high',
          providerOptions: {
            anthropic: {
              effort: 'low',
            } satisfies AnthropicLanguageModelOptions,
          },
        });

        const requestBody = await server.calls[0].requestBodyJson;
        expect(requestBody.thinking).toBeUndefined();
        expect(requestBody).toMatchObject({
          output_config: { effort: 'low' },
        });
      });

      it('should not apply top-level reasoning when anthropic.thinking is set', async () => {
        prepareJsonFixtureResponse('anthropic-text');

        await provider('claude-sonnet-4-5').doGenerate({
          prompt: TEST_PROMPT,
          reasoning: 'xhigh',
          providerOptions: {
            anthropic: {
              thinking: { type: 'enabled', budgetTokens: 5000 },
            } satisfies AnthropicLanguageModelOptions,
          },
        });

        const requestBody = await server.calls[0].requestBodyJson;
        expect(requestBody).toMatchObject({
          thinking: { type: 'enabled', budget_tokens: 5000 },
        });
      });
    });

    describe('json schema response format with json tool response (unsupported model)', () => {
      let result: Awaited<ReturnType<typeof model.doGenerate>>;

      beforeEach(async () => {
        prepareJsonFixtureResponse('anthropic-json-tool.1');

        result = await model.doGenerate({
          prompt: TEST_PROMPT,
          responseFormat: {
            type: 'json',
            schema: {
              type: 'object',
              properties: {
                name: { type: 'string' },
              },
              required: ['name'],
              additionalProperties: false,
              $schema: 'http://json-schema.org/draft-07/schema#',
            },
          },
        });
      });

      it('should pass json schema response format as a tool', async () => {
        expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(`
          {
            "max_tokens": 4096,
            "messages": [
              {
                "content": [
                  {
                    "text": "Hello",
                    "type": "text",
                  },
                ],
                "role": "user",
              },
            ],
            "model": "claude-3-haiku-20240307",
            "tool_choice": {
              "disable_parallel_tool_use": true,
              "type": "any",
            },
            "tools": [
              {
                "description": "Respond with a JSON object.",
                "input_schema": {
                  "$schema": "http://json-schema.org/draft-07/schema#",
                  "additionalProperties": false,
                  "properties": {
                    "name": {
                      "type": "string",
                    },
                  },
                  "required": [
                    "name",
                  ],
                  "type": "object",
                },
                "name": "json",
              },
            ],
          }
        `);
      });

      it('should return the json response', async () => {
        expect(result.content).toMatchInlineSnapshot(`
          [
            {
              "text": "{"elements":[{"location":"San Francisco","temperature":-5,"condition":"snowy"},{"location":"London","temperature":0,"condition":"snowy"},{"location":"Paris","temperature":23,"condition":"cloudy"},{"location":"Berlin","temperature":-9,"condition":"snowy"}]}",
              "type": "text",
            },
          ]
        `);
      });

      it('should send stop finish reason', async () => {
        expect(result.finishReason).toMatchInlineSnapshot(`
          {
            "raw": "tool_use",
            "unified": "stop",
          }
        `);
      });
    });

    describe('json schema response format with json tool response (supported model, tool mode)', () => {
      let result: Awaited<ReturnType<typeof model.doGenerate>>;

      beforeEach(async () => {
        prepareJsonFixtureResponse('anthropic-json-tool.1');

        result = await provider('claude-sonnet-4-5').doGenerate({
          prompt: TEST_PROMPT,
          providerOptions: {
            anthropic: {
              structuredOutputMode: 'jsonTool',
              disableParallelToolUse: false,
            } satisfies AnthropicLanguageModelOptions,
          },
          responseFormat: {
            type: 'json',
            schema: {
              type: 'object',
              properties: {
                name: { type: 'string' },
              },
              required: ['name'],
              additionalProperties: false,
              $schema: 'http://json-schema.org/draft-07/schema#',
            },
          },
        });
      });

      it('should pass json schema response format as a tool', async () => {
        expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(`
          {
            "max_tokens": 64000,
            "messages": [
              {
                "content": [
                  {
                    "text": "Hello",
                    "type": "text",
                  },
                ],
                "role": "user",
              },
            ],
            "model": "claude-sonnet-4-5",
            "tool_choice": {
              "disable_parallel_tool_use": true,
              "type": "any",
            },
            "tools": [
              {
                "description": "Respond with a JSON object.",
                "input_schema": {
                  "$schema": "http://json-schema.org/draft-07/schema#",
                  "additionalProperties": false,
                  "properties": {
                    "name": {
                      "type": "string",
                    },
                  },
                  "required": [
                    "name",
                  ],
                  "type": "object",
                },
                "name": "json",
              },
            ],
          }
        `);
      });

      it('should warn when parallel tool use is requested', () => {
        expect(result.warnings).toEqual([
          {
            type: 'unsupported',
            feature: 'providerOptions.anthropic.disableParallelToolUse',
            details:
              '`disableParallelToolUse: false` is ignored when using the JSON response tool. ' +
              'Parallel tool use is disabled to ensure a single coherent JSON tool call.',
          },
        ]);
      });

      it('should return the json response', async () => {
        expect(result.content).toMatchInlineSnapshot(`
          [
            {
              "text": "{"elements":[{"location":"San Francisco","temperature":-5,"condition":"snowy"},{"location":"London","temperature":0,"condition":"snowy"},{"location":"Paris","temperature":23,"condition":"cloudy"},{"location":"Berlin","temperature":-9,"condition":"snowy"}]}",
              "type": "text",
            },
          ]
        `);
      });

      it('should send stop finish reason', async () => {
        expect(result.finishReason).toMatchInlineSnapshot(`
          {
            "raw": "tool_use",
            "unified": "stop",
          }
        `);
      });
    });

    describe('json schema response format with other tool response (unsupported model)', () => {
      let result: Awaited<ReturnType<typeof model.doGenerate>>;

      beforeEach(async () => {
        prepareJsonFixtureResponse('anthropic-json-other-tool.1');

        result = await model.doGenerate({
          prompt: TEST_PROMPT,
          tools: [
            {
              type: 'function',
              name: 'get-weather',
              description: 'Get the weather in a location',
              inputSchema: {
                type: 'object',
                properties: {
                  location: { type: 'string' },
                },
                required: ['location'],
                additionalProperties: false,
                $schema: 'http://json-schema.org/draft-07/schema#',
              },
            },
          ],
          responseFormat: {
            type: 'json',
            schema: {
              type: 'object',
              properties: {
                weather: { type: 'string' },
                temperature: { type: 'number' },
              },
              required: ['weather', 'temperature'],
              additionalProperties: false,
              $schema: 'http://json-schema.org/draft-07/schema#',
            },
          },
        });
      });

      it('should pass the tool and the json schema response format as tools', async () => {
        expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(`
          {
            "max_tokens": 4096,
            "messages": [
              {
                "content": [
                  {
                    "text": "Hello",
                    "type": "text",
                  },
                ],
                "role": "user",
              },
            ],
            "model": "claude-3-haiku-20240307",
            "tool_choice": {
              "disable_parallel_tool_use": true,
              "type": "any",
            },
            "tools": [
              {
                "description": "Get the weather in a location",
                "input_schema": {
                  "$schema": "http://json-schema.org/draft-07/schema#",
                  "additionalProperties": false,
                  "properties": {
                    "location": {
                      "type": "string",
                    },
                  },
                  "required": [
                    "location",
                  ],
                  "type": "object",
                },
                "name": "get-weather",
              },
              {
                "description": "Respond with a JSON object.",
                "input_schema": {
                  "$schema": "http://json-schema.org/draft-07/schema#",
                  "additionalProperties": false,
                  "properties": {
                    "temperature": {
                      "type": "number",
                    },
                    "weather": {
                      "type": "string",
                    },
                  },
                  "required": [
                    "weather",
                    "temperature",
                  ],
                  "type": "object",
                },
                "name": "json",
              },
            ],
          }
        `);
      });

      it('should return the tool call', async () => {
        expect(result.content).toMatchInlineSnapshot(`
          [
            {
              "input": "{"location":"San Francisco"}",
              "toolCallId": "toolu_01PQjhxo3eirCdKNvCJrKc8f",
              "toolName": "weather",
              "type": "tool-call",
            },
          ]
        `);
      });

      it('should send tool-calls finish reason', async () => {
        expect(result.finishReason).toMatchInlineSnapshot(`
          {
            "raw": "tool_use",
            "unified": "tool-calls",
          }
        `);
      });
    });

    describe('json schema response format with output format (supported model)', () => {
      let result: Awaited<ReturnType<typeof model.doGenerate>>;

      beforeEach(async () => {
        prepareJsonFixtureResponse('anthropic-json-output-format.1');

        result = await provider('claude-sonnet-4-5').doGenerate({
          prompt: TEST_PROMPT,
          responseFormat: {
            type: 'json',
            schema: {
              type: 'object',
              properties: {
                name: { type: 'string' },
              },
              required: ['name'],
              additionalProperties: false,
              $schema: 'http://json-schema.org/draft-07/schema#',
            },
          },
        });
      });

      it('should pass json schema response format as output_config.format', async () => {
        expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(`
          {
            "max_tokens": 64000,
            "messages": [
              {
                "content": [
                  {
                    "text": "Hello",
                    "type": "text",
                  },
                ],
                "role": "user",
              },
            ],
            "model": "claude-sonnet-4-5",
            "output_config": {
              "format": {
                "schema": {
                  "$schema": "http://json-schema.org/draft-07/schema#",
                  "additionalProperties": false,
                  "properties": {
                    "name": {
                      "type": "string",
                    },
                  },
                  "required": [
                    "name",
                  ],
                  "type": "object",
                },
                "type": "json_schema",
              },
            },
          }
        `);
      });

      it('should return the json response', async () => {
        expect(result.content).toMatchInlineSnapshot(`
          [
            {
              "text": "{"recipe":{"name":"Classic Lasagna","ingredients":[{"name":"lasagna noodles","amount":"12 sheets"},{"name":"ground beef","amount":"1 pound"},{"name":"Italian sausage","amount":"1/2 pound"},{"name":"onion","amount":"1 medium, diced"},{"name":"garlic","amount":"3 cloves, minced"},{"name":"crushed tomatoes","amount":"28 oz can"},{"name":"tomato paste","amount":"6 oz can"},{"name":"water","amount":"1/2 cup"},{"name":"sugar","amount":"2 tablespoons"},{"name":"dried basil","amount":"1 1/2 teaspoons"},{"name":"Italian seasoning","amount":"1 teaspoon"},{"name":"salt","amount":"1 teaspoon"},{"name":"black pepper","amount":"1/2 teaspoon"},{"name":"ricotta cheese","amount":"15 oz"},{"name":"egg","amount":"1 large"},{"name":"fresh parsley","amount":"2 tablespoons, chopped"},{"name":"mozzarella cheese","amount":"3 cups, shredded"},{"name":"parmesan cheese","amount":"3/4 cup, grated"}],"steps":["Cook lasagna noodles according to package directions, drain and set aside","In a large skillet, cook ground beef, sausage, onion, and garlic over medium heat until meat is browned, drain excess fat","Add crushed tomatoes, tomato paste, water, sugar, basil, Italian seasoning, salt, and pepper to the meat mixture, simmer for 30 minutes, stirring occasionally","In a bowl, combine ricotta cheese, egg, and parsley, mix well","Preheat oven to 375°F (190°C)","Spread 1 cup of meat sauce in the bottom of a 9x13 inch baking dish","Layer 4 lasagna noodles over the sauce","Spread half of the ricotta mixture over the noodles","Sprinkle with 1 cup mozzarella and 1/4 cup parmesan cheese","Top with 1 1/2 cups meat sauce","Repeat layers once more: 4 noodles, remaining ricotta mixture, 1 cup mozzarella, 1/4 cup parmesan, 1 1/2 cups meat sauce","Add final layer of 4 noodles, remaining meat sauce, remaining mozzarella and parmesan cheese","Cover with aluminum foil and bake for 25 minutes","Remove foil and bake an additional 25 minutes until cheese is golden and bubbly","Let stand for 15 minutes before serving"]}}",
              "type": "text",
            },
          ]
        `);
      });

      it('should send stop finish reason', async () => {
        expect(result.finishReason).toMatchInlineSnapshot(`
          {
            "raw": "end_turn",
            "unified": "stop",
          }
        `);
      });
    });

    it('should use native structured output by default for claude-fable-5', async () => {
      prepareJsonFixtureResponse('anthropic-json-output-format.1');

      await provider('claude-fable-5').doGenerate({
        prompt: TEST_PROMPT,
        responseFormat: {
          type: 'json',
          schema: {
            type: 'object',
            properties: { name: { type: 'string' } },
            required: ['name'],
            additionalProperties: false,
          },
        },
      });

      const requestBody = await server.calls[0].requestBodyJson;
      expect(requestBody.output_config?.format).toEqual({
        type: 'json_schema',
        schema: {
          type: 'object',
          properties: { name: { type: 'string' } },
          required: ['name'],
          additionalProperties: false,
        },
      });
      expect(requestBody.tools).toBeUndefined();
      expect(requestBody.tool_choice).toBeUndefined();
    });

    it('should sanitize unsupported JSON schema keywords for output format', async () => {
      prepareJsonFixtureResponse('anthropic-json-output-format.1');

      await provider('claude-sonnet-4-5').doGenerate({
        prompt: TEST_PROMPT,
        responseFormat: {
          type: 'json',
          schema: {
            type: 'object',
            properties: {
              recurringIntervalMinutes: {
                type: 'number',
                exclusiveMinimum: 0,
              },
              tags: {
                type: 'array',
                minItems: 2,
                maxItems: 4,
                items: {
                  type: 'string',
                  minLength: 1,
                },
              },
            },
            required: ['recurringIntervalMinutes', 'tags'],
            additionalProperties: false,
          },
        },
      });

      const requestBody = await server.calls[0].requestBodyJson;

      expect(requestBody.output_config.format.schema).toMatchInlineSnapshot(`
        {
          "additionalProperties": false,
          "properties": {
            "recurringIntervalMinutes": {
              "description": "exclusive minimum: 0.",
              "type": "number",
            },
            "tags": {
              "description": "min items: 2; max items: 4.",
              "items": {
                "description": "min length: 1.",
                "type": "string",
              },
              "type": "array",
            },
          },
          "required": [
            "recurringIntervalMinutes",
            "tags",
          ],
          "type": "object",
        }
      `);
    });

    it('should pass sanitized zod output schema as output_config.format', async () => {
      prepareJsonFixtureResponse('anthropic-json-output-format.1');

      const schema = asSchema(
        z.object({
          recipe: z.object({
            name: z.string(),
            ingredients: z
              .array(z.object({ name: z.string(), amount: z.string() }))
              .min(10)
              .max(12),
            steps: z.array(z.string()),
          }),
        }),
      );

      await provider('claude-sonnet-4-5').doGenerate({
        prompt: TEST_PROMPT,
        responseFormat: {
          type: 'json',
          schema: await schema.jsonSchema,
        },
      });

      const requestBody = await server.calls[0].requestBodyJson;

      expect(requestBody.output_config).toMatchInlineSnapshot(`
        {
          "format": {
            "schema": {
              "$schema": "http://json-schema.org/draft-07/schema#",
              "additionalProperties": false,
              "properties": {
                "recipe": {
                  "additionalProperties": false,
                  "properties": {
                    "ingredients": {
                      "description": "min items: 10; max items: 12.",
                      "items": {
                        "additionalProperties": false,
                        "properties": {
                          "amount": {
                            "type": "string",
                          },
                          "name": {
                            "type": "string",
                          },
                        },
                        "required": [
                          "name",
                          "amount",
                        ],
                        "type": "object",
                      },
                      "type": "array",
                    },
                    "name": {
                      "type": "string",
                    },
                    "steps": {
                      "items": {
                        "type": "string",
                      },
                      "type": "array",
                    },
                  },
                  "required": [
                    "name",
                    "ingredients",
                    "steps",
                  ],
                  "type": "object",
                },
              },
              "required": [
                "recipe",
              ],
              "type": "object",
            },
            "type": "json_schema",
          },
        }
      `);
    });

    describe('json schema response format with output format (unknown model, forced)', () => {
      let result: Awaited<ReturnType<typeof model.doGenerate>>;

      beforeEach(async () => {
        prepareJsonFixtureResponse('anthropic-json-output-format.1');

        result = await provider('claude-unknown').doGenerate({
          prompt: TEST_PROMPT,
          providerOptions: {
            anthropic: {
              structuredOutputMode: 'outputFormat',
            } satisfies AnthropicLanguageModelOptions,
          },
          responseFormat: {
            type: 'json',
            schema: {
              type: 'object',
              properties: {
                name: { type: 'string' },
              },
              required: ['name'],
              additionalProperties: false,
              $schema: 'http://json-schema.org/draft-07/schema#',
            },
          },
        });
      });

      it('should pass json schema response format as output_config.format', async () => {
        expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(`
          {
            "max_tokens": 128000,
            "messages": [
              {
                "content": [
                  {
                    "text": "Hello",
                    "type": "text",
                  },
                ],
                "role": "user",
              },
            ],
            "model": "claude-unknown",
            "output_config": {
              "format": {
                "schema": {
                  "$schema": "http://json-schema.org/draft-07/schema#",
                  "additionalProperties": false,
                  "properties": {
                    "name": {
                      "type": "string",
                    },
                  },
                  "required": [
                    "name",
                  ],
                  "type": "object",
                },
                "type": "json_schema",
              },
            },
          }
        `);
      });

      it('should return the json response', async () => {
        expect(result.content).toMatchInlineSnapshot(`
          [
            {
              "text": "{"recipe":{"name":"Classic Lasagna","ingredients":[{"name":"lasagna noodles","amount":"12 sheets"},{"name":"ground beef","amount":"1 pound"},{"name":"Italian sausage","amount":"1/2 pound"},{"name":"onion","amount":"1 medium, diced"},{"name":"garlic","amount":"3 cloves, minced"},{"name":"crushed tomatoes","amount":"28 oz can"},{"name":"tomato paste","amount":"6 oz can"},{"name":"water","amount":"1/2 cup"},{"name":"sugar","amount":"2 tablespoons"},{"name":"dried basil","amount":"1 1/2 teaspoons"},{"name":"Italian seasoning","amount":"1 teaspoon"},{"name":"salt","amount":"1 teaspoon"},{"name":"black pepper","amount":"1/2 teaspoon"},{"name":"ricotta cheese","amount":"15 oz"},{"name":"egg","amount":"1 large"},{"name":"fresh parsley","amount":"2 tablespoons, chopped"},{"name":"mozzarella cheese","amount":"3 cups, shredded"},{"name":"parmesan cheese","amount":"3/4 cup, grated"}],"steps":["Cook lasagna noodles according to package directions, drain and set aside","In a large skillet, cook ground beef, sausage, onion, and garlic over medium heat until meat is browned, drain excess fat","Add crushed tomatoes, tomato paste, water, sugar, basil, Italian seasoning, salt, and pepper to the meat mixture, simmer for 30 minutes, stirring occasionally","In a bowl, combine ricotta cheese, egg, and parsley, mix well","Preheat oven to 375°F (190°C)","Spread 1 cup of meat sauce in the bottom of a 9x13 inch baking dish","Layer 4 lasagna noodles over the sauce","Spread half of the ricotta mixture over the noodles","Sprinkle with 1 cup mozzarella and 1/4 cup parmesan cheese","Top with 1 1/2 cups meat sauce","Repeat layers once more: 4 noodles, remaining ricotta mixture, 1 cup mozzarella, 1/4 cup parmesan, 1 1/2 cups meat sauce","Add final layer of 4 noodles, remaining meat sauce, remaining mozzarella and parmesan cheese","Cover with aluminum foil and bake for 25 minutes","Remove foil and bake an additional 25 minutes until cheese is golden and bubbly","Let stand for 15 minutes before serving"]}}",
              "type": "text",
            },
          ]
        `);
      });

      it('should send stop finish reason', async () => {
        expect(result.finishReason).toMatchInlineSnapshot(`
          {
            "raw": "end_turn",
            "unified": "stop",
          }
        `);
      });
    });

    describe('structured-outputs-2025-11-13 beta header', () => {
      it('should NOT include beta header for simple text generation with supported model', async () => {
        prepareJsonFixtureResponse('anthropic-text');

        await provider('claude-sonnet-4-5').doGenerate({
          prompt: TEST_PROMPT,
        });

        expect(server.calls[0].requestHeaders).toMatchInlineSnapshot(`
          {
            "anthropic-version": "2023-06-01",
            "content-type": "application/json",
            "x-api-key": "test-api-key",
          }
        `);
      });

      it('should NOT include beta header when using json schema response format (structured outputs are GA)', async () => {
        prepareJsonFixtureResponse('anthropic-json-output-format.1');

        await provider('claude-sonnet-4-5').doGenerate({
          prompt: TEST_PROMPT,
          responseFormat: {
            type: 'json',
            schema: {
              type: 'object',
              properties: { name: { type: 'string' } },
              required: ['name'],
            },
          },
        });

        expect(server.calls[0].requestHeaders).toMatchInlineSnapshot(`
          {
            "anthropic-version": "2023-06-01",
            "content-type": "application/json",
            "x-api-key": "test-api-key",
          }
        `);
      });

      it('should NOT include beta header when using json schema response format with unsupported model', async () => {
        prepareJsonFixtureResponse('anthropic-text');

        await provider('claude-3-haiku-20240307').doGenerate({
          prompt: TEST_PROMPT,
          responseFormat: {
            type: 'json',
            schema: {
              type: 'object',
              properties: { name: { type: 'string' } },
              required: ['name'],
            },
          },
        });

        expect(server.calls[0].requestHeaders).toMatchInlineSnapshot(`
          {
            "anthropic-version": "2023-06-01",
            "content-type": "application/json",
            "x-api-key": "test-api-key",
          }
        `);
      });

      it('should include beta header when using tools with strict: true on supported model', async () => {
        prepareJsonFixtureResponse('anthropic-text');

        await provider('claude-sonnet-4-5').doGenerate({
          prompt: TEST_PROMPT,
          tools: [
            {
              type: 'function',
              name: 'testTool',
              description: 'A test tool',
              inputSchema: {
                type: 'object',
                properties: { value: { type: 'string' } },
              },
              strict: true,
            },
          ],
        });

        expect(server.calls[0].requestHeaders).toMatchInlineSnapshot(`
          {
            "anthropic-beta": "structured-outputs-2025-11-13",
            "anthropic-version": "2023-06-01",
            "content-type": "application/json",
            "x-api-key": "test-api-key",
          }
        `);
      });

      it('should include beta header when using tools with strict: false on supported model', async () => {
        prepareJsonFixtureResponse('anthropic-text');

        await provider('claude-sonnet-4-5').doGenerate({
          prompt: TEST_PROMPT,
          tools: [
            {
              type: 'function',
              name: 'testTool',
              description: 'A test tool',
              inputSchema: {
                type: 'object',
                properties: { value: { type: 'string' } },
              },
              strict: false,
            },
          ],
        });

        expect(server.calls[0].requestHeaders).toMatchInlineSnapshot(`
          {
            "anthropic-beta": "structured-outputs-2025-11-13",
            "anthropic-version": "2023-06-01",
            "content-type": "application/json",
            "x-api-key": "test-api-key",
          }
        `);
      });

      it('should include beta header when using tools without strict on supported model', async () => {
        prepareJsonFixtureResponse('anthropic-text');

        await provider('claude-sonnet-4-5').doGenerate({
          prompt: TEST_PROMPT,
          tools: [
            {
              type: 'function',
              name: 'testTool',
              description: 'A test tool',
              inputSchema: {
                type: 'object',
                properties: { value: { type: 'string' } },
              },
            },
          ],
        });

        expect(server.calls[0].requestHeaders).toMatchInlineSnapshot(`
          {
            "anthropic-beta": "structured-outputs-2025-11-13",
            "anthropic-version": "2023-06-01",
            "content-type": "application/json",
            "x-api-key": "test-api-key",
          }
        `);
      });

      it('should NOT include beta header when using json response tool (jsonTool mode)', async () => {
        prepareJsonFixtureResponse('anthropic-json-tool.1');

        await provider('claude-sonnet-4-5').doGenerate({
          prompt: TEST_PROMPT,
          providerOptions: {
            anthropic: {
              structuredOutputMode: 'jsonTool',
            } satisfies AnthropicLanguageModelOptions,
          },
          responseFormat: {
            type: 'json',
            schema: {
              type: 'object',
              properties: { name: { type: 'string' } },
              required: ['name'],
            },
          },
        });

        expect(server.calls[0].requestHeaders).toMatchInlineSnapshot(`
          {
            "anthropic-version": "2023-06-01",
            "content-type": "application/json",
            "x-api-key": "test-api-key",
          }
        `);
      });
    });

    it('should extract text response', async () => {
      server.urls['https://api.anthropic.com/v1/messages'].response = {
        type: 'json-value',
        body: {
          id: 'msg_017TfcQ4AgGxKyBduUpqYPZn',
          type: 'message',
          role: 'assistant',
          content: [{ type: 'text', text: 'Hello, World!' }],
          model: 'claude-3-haiku-20240307',
          stop_reason: 'end_turn',
          stop_sequence: null,
          usage: { input_tokens: 4, output_tokens: 30 },
        },
      };

      const { content } = await model.doGenerate({
        prompt: TEST_PROMPT,
      });

      expect(content).toMatchInlineSnapshot(`
        [
          {
            "text": "Hello, World!",
            "type": "text",
          },
        ]
      `);
    });

    it('should extract usage', async () => {
      server.urls['https://api.anthropic.com/v1/messages'].response = {
        type: 'json-value',
        body: {
          id: 'msg_017TfcQ4AgGxKyBduUpqYPZn',
          type: 'message',
          role: 'assistant',
          content: [{ type: 'text', text: '' }],
          model: 'claude-3-haiku-20240307',
          stop_reason: 'end_turn',
          stop_sequence: null,
          usage: { input_tokens: 20, output_tokens: 5 },
        },
      };

      const { usage } = await model.doGenerate({
        prompt: TEST_PROMPT,
      });

      expect(usage).toMatchInlineSnapshot(`
        {
          "inputTokens": {
            "cacheRead": 0,
            "cacheWrite": 0,
            "noCache": 20,
            "total": 20,
          },
          "outputTokens": {
            "reasoning": undefined,
            "text": undefined,
            "total": 5,
          },
          "raw": {
            "input_tokens": 20,
            "output_tokens": 5,
          },
        }
      `);
    });

    it('should send additional response information', async () => {
      server.urls['https://api.anthropic.com/v1/messages'].response = {
        type: 'json-value',
        body: {
          id: 'test-id',
          type: 'message',
          role: 'assistant',
          content: [{ type: 'text', text: '' }],
          model: 'test-model',
          stop_reason: 'end_turn',
          stop_sequence: null,
          usage: { input_tokens: 4, output_tokens: 30 },
        },
      };

      const { response } = await model.doGenerate({
        prompt: TEST_PROMPT,
      });

      expect(response).toMatchInlineSnapshot(`
        {
          "body": {
            "content": [
              {
                "text": "",
                "type": "text",
              },
            ],
            "id": "test-id",
            "model": "test-model",
            "role": "assistant",
            "stop_reason": "end_turn",
            "stop_sequence": null,
            "type": "message",
            "usage": {
              "input_tokens": 4,
              "output_tokens": 30,
            },
          },
          "headers": {
            "content-length": "203",
            "content-type": "application/json",
          },
          "id": "test-id",
          "modelId": "test-model",
        }
      `);
    });

    it('should include stop_sequence in provider metadata', async () => {
      server.urls['https://api.anthropic.com/v1/messages'].response = {
        type: 'json-value',
        body: {
          id: 'msg_017TfcQ4AgGxKyBduUpqYPZn',
          type: 'message',
          role: 'assistant',
          content: [{ type: 'text', text: 'Hello, World!' }],
          model: 'claude-3-haiku-20240307',
          stop_reason: 'stop_sequence',
          stop_sequence: 'STOP',
          usage: {
            input_tokens: 4,
            output_tokens: 30,
          },
        },
      };

      const result = await model.doGenerate({
        prompt: TEST_PROMPT,
        stopSequences: ['STOP'],
      });

      expect(result.providerMetadata).toMatchInlineSnapshot(`
        {
          "anthropic": {
            "container": null,
            "contextManagement": null,
            "iterations": null,
            "stopSequence": "STOP",
            "usage": {
              "input_tokens": 4,
              "output_tokens": 30,
            },
          },
        }
      `);
    });

    it('should omit preserved thinking input transformations when absent', async () => {
      prepareJsonFixtureResponse('anthropic-text');

      const result = await provider('claude-fable-5-1').doGenerate({
        prompt: TEST_PROMPT,
      });

      expect(
        result.providerMetadata?.anthropic?.inputTransformations,
      ).toBeUndefined();
    });

    describe('refusal stop reason', () => {
      it('should map a classifier refusal to content-filter and expose stop details', async () => {
        prepareJsonFixtureResponse('anthropic-refusal');

        const result = await provider('claude-fable-5').doGenerate({
          prompt: TEST_PROMPT,
        });

        expect(result.finishReason).toMatchInlineSnapshot(`
          {
            "raw": "refusal",
            "unified": "content-filter",
          }
        `);
        expect(result.providerMetadata?.anthropic?.stopDetails)
          .toMatchInlineSnapshot(`
          {
            "category": "cyber",
            "explanation": "This request triggered restrictions on violative cyber content and was blocked under Anthropic's Usage Policy.",
            "recommendedModel": "claude-fable-5",
            "type": "refusal",
          }
        `);
      });

      it('should map a refusal without stop details to content-filter and omit stop details', async () => {
        prepareJsonFixtureResponse('anthropic-refusal-no-details');

        const result = await provider('claude-fable-5').doGenerate({
          prompt: TEST_PROMPT,
        });

        expect(result.finishReason).toMatchInlineSnapshot(`
          {
            "raw": "refusal",
            "unified": "content-filter",
          }
        `);
        expect(result.providerMetadata?.anthropic?.stopDetails).toBeUndefined();
      });
    });

    describe('fallbacks', () => {
      it('should pass fallbacks to the request body and add the beta header', async () => {
        prepareJsonFixtureResponse('anthropic-text');

        await provider('claude-fable-5').doGenerate({
          prompt: TEST_PROMPT,
          maxOutputTokens: 1024,
          providerOptions: {
            anthropic: {
              fallbacks: [
                {
                  model: 'claude-opus-4-8',
                  max_tokens: 8192,
                  thinking: { type: 'disabled' },
                  speed: 'fast',
                },
              ],
            } satisfies AnthropicLanguageModelOptions,
          },
        });

        expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(`
          {
            "fallbacks": [
              {
                "max_tokens": 8192,
                "model": "claude-opus-4-8",
                "speed": "fast",
                "thinking": {
                  "type": "disabled",
                },
              },
            ],
            "max_tokens": 1024,
            "messages": [
              {
                "content": [
                  {
                    "text": "Hello",
                    "type": "text",
                  },
                ],
                "role": "user",
              },
            ],
            "model": "claude-fable-5",
          }
        `);

        expect(server.calls[0].requestHeaders['anthropic-beta']).toBe(
          'server-side-fallback-2026-06-01',
        );
      });

      it('should pass fallbacks "default" through and add the 2026-07-01 beta header', async () => {
        prepareJsonFixtureResponse('anthropic-text');

        await provider('claude-fable-5').doGenerate({
          prompt: TEST_PROMPT,
          providerOptions: {
            anthropic: {
              fallbacks: 'default',
            } satisfies AnthropicLanguageModelOptions,
          },
        });

        const body = await server.calls[0].requestBodyJson;
        expect(body.fallbacks).toBe('default');
        expect(server.calls[0].requestHeaders['anthropic-beta']).toBe(
          'server-side-fallback-2026-07-01',
        );
      });

      it('should not add the beta header when fallbacks is an empty array', async () => {
        prepareJsonFixtureResponse('anthropic-text');

        await provider('claude-fable-5').doGenerate({
          prompt: TEST_PROMPT,
          providerOptions: {
            anthropic: {
              fallbacks: [],
            } satisfies AnthropicLanguageModelOptions,
          },
        });

        const body = await server.calls[0].requestBodyJson;
        expect(body.fallbacks).toBeUndefined();
        expect(
          server.calls[0].requestHeaders['anthropic-beta'],
        ).toBeUndefined();
      });

      it('should add the fallback beta when replaying a fallback block without a fallback chain', async () => {
        prepareJsonFixtureResponse('anthropic-text');

        await provider('claude-opus-4-8').doGenerate({
          prompt: [
            {
              role: 'user',
              content: [{ type: 'text', text: 'question' }],
            },
            {
              role: 'assistant',
              content: [
                {
                  type: 'custom',
                  kind: 'anthropic.fallback',
                  providerOptions: {
                    anthropic: {
                      type: 'fallback',
                      from: { model: 'claude-opus-5-5' },
                      to: { model: 'claude-opus-4-8' },
                    },
                  },
                },
                { type: 'text', text: 'the answer' },
              ],
            },
            {
              role: 'user',
              content: [{ type: 'text', text: 'follow-up' }],
            },
          ],
          maxOutputTokens: 16,
        });

        const body = await server.calls[0].requestBodyJson;
        expect(body.fallbacks).toBeUndefined();
        expect(body.messages[1].content[0]).toEqual({
          type: 'fallback',
          from: { model: 'claude-opus-5-5' },
          to: { model: 'claude-opus-4-8' },
        });
        expect(server.calls[0].requestHeaders['anthropic-beta']).toBe(
          'server-side-fallback-2026-06-01',
        );
      });

      it('should preserve the fallback content block and surface the fallback iteration', async () => {
        prepareJsonFixtureResponse('anthropic-fallback');

        const result = await provider('claude-fable-5').doGenerate({
          prompt: TEST_PROMPT,
        });

        expect(result.content).toMatchInlineSnapshot(`
          [
            {
              "kind": "anthropic.fallback",
              "providerMetadata": {
                "anthropic": {
                  "from": {
                    "model": "claude-fable-5",
                  },
                  "to": {
                    "model": "claude-opus-4-8",
                  },
                  "type": "fallback",
                },
              },
              "type": "custom",
            },
            {
              "text": "The printing press was invented by Johannes Gutenberg around 1440.",
              "type": "text",
            },
          ]
        `);

        // The fallback hop is preserved in the Anthropic-specific iterations.
        expect(result.providerMetadata?.anthropic?.iterations)
          .toMatchInlineSnapshot(`
          [
            {
              "inputTokens": 408,
              "model": "claude-fable-5",
              "outputTokens": 0,
              "type": "message",
            },
            {
              "inputTokens": 412,
              "model": "claude-opus-4-8",
              "outputTokens": 264,
              "type": "fallback_message",
            },
          ]
        `);

        // Top-level usage reflects the served (fallback) answer, not the
        // blocked primary attempt (which had 0 output tokens).
        expect(result.usage.inputTokens.total).toBe(412);
        expect(result.usage.outputTokens.total).toBe(264);
      });
    });

    it('should expose the raw response headers', async () => {
      server.urls['https://api.anthropic.com/v1/messages'].response = {
        type: 'json-value',
        headers: { 'test-header': 'test-value' },
        body: {
          id: 'msg_017TfcQ4AgGxKyBduUpqYPZn',
          type: 'message',
          role: 'assistant',
          content: [{ type: 'text', text: '' }],
          model: 'claude-3-haiku-20240307',
          stop_reason: 'end_turn',
          stop_sequence: null,
          usage: { input_tokens: 4, output_tokens: 30 },
        },
      };

      const { response } = await model.doGenerate({
        prompt: TEST_PROMPT,
      });

      expect(response?.headers).toStrictEqual({
        // default headers:
        'content-length': '237',
        'content-type': 'application/json',

        // custom header
        'test-header': 'test-value',
      });
      expect(server.calls[0].requestUserAgent).toContain(
        `ai-sdk-anthropic/0.0.0-test`,
      );
    });

    it('should send the model id and settings', async () => {
      prepareJsonFixtureResponse('anthropic-text');

      const { warnings } = await model.doGenerate({
        prompt: TEST_PROMPT,
        temperature: 0.5,
        maxOutputTokens: 100,
        topK: 0.1,
        stopSequences: ['abc', 'def'],
        frequencyPenalty: 0.15,
      });

      expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(`
        {
          "max_tokens": 100,
          "messages": [
            {
              "content": [
                {
                  "text": "Hello",
                  "type": "text",
                },
              ],
              "role": "user",
            },
          ],
          "model": "claude-3-haiku-20240307",
          "stop_sequences": [
            "abc",
            "def",
          ],
          "temperature": 0.5,
          "top_k": 0.1,
        }
      `);

      expect(warnings).toMatchInlineSnapshot(`
        [
          {
            "feature": "frequencyPenalty",
            "type": "unsupported",
          },
        ]
      `);
    });

    describe('temperature and topP mutual exclusivity', () => {
      it('should only send temperature when both temperature and topP are provided', async () => {
        prepareJsonFixtureResponse('anthropic-text');

        const { warnings } = await model.doGenerate({
          prompt: TEST_PROMPT,
          temperature: 0.7,
          topP: 0.9,
        });

        const requestBody = await server.calls[0].requestBodyJson;
        expect(requestBody.temperature).toBe(0.7);
        expect(requestBody.top_p).toBeUndefined();
        expect(warnings).toContainEqual({
          type: 'unsupported',
          feature: 'topP',
          details:
            'topP is not supported when temperature is set. topP is ignored.',
        });
      });

      it('should send temperature when only temperature is provided', async () => {
        prepareJsonFixtureResponse('anthropic-text');

        await model.doGenerate({
          prompt: TEST_PROMPT,
          temperature: 0.7,
        });

        const requestBody = await server.calls[0].requestBodyJson;
        expect(requestBody.temperature).toBe(0.7);
        expect(requestBody.top_p).toBeUndefined();
      });

      it('should send topP when only topP is provided', async () => {
        prepareJsonFixtureResponse('anthropic-text');

        await model.doGenerate({
          prompt: TEST_PROMPT,
          topP: 0.9,
        });

        const requestBody = await server.calls[0].requestBodyJson;
        expect(requestBody.temperature).toBeUndefined();
        expect(requestBody.top_p).toBe(0.9);
      });

      it('should not send temperature or topP when neither is provided', async () => {
        prepareJsonFixtureResponse('anthropic-text');

        await model.doGenerate({
          prompt: TEST_PROMPT,
        });

        const requestBody = await server.calls[0].requestBodyJson;
        expect(requestBody.temperature).toBeUndefined();
        expect(requestBody.top_p).toBeUndefined();
      });

      it('should send both temperature and topP for non-Anthropic models', async () => {
        prepareJsonFixtureResponse('anthropic-text');

        const nonAnthropicModel = provider('MiniMax-M2.7');
        const { warnings } = await nonAnthropicModel.doGenerate({
          prompt: TEST_PROMPT,
          temperature: 0.7,
          topP: 0.9,
        });

        const requestBody = await server.calls[0].requestBodyJson;
        expect(requestBody.temperature).toBe(0.7);
        expect(requestBody.top_p).toBe(0.9);
        expect(warnings).not.toContainEqual(
          expect.objectContaining({
            feature: 'topP',
          }),
        );
      });
    });

    it('should limit max output tokens to the model max and warn', async () => {
      prepareJsonFixtureResponse('anthropic-text');

      const { warnings } = await provider('claude-haiku-4-5').doGenerate({
        prompt: TEST_PROMPT,
        maxOutputTokens: 999999,
      });

      expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(`
        {
          "max_tokens": 64000,
          "messages": [
            {
              "content": [
                {
                  "text": "Hello",
                  "type": "text",
                },
              ],
              "role": "user",
            },
          ],
          "model": "claude-haiku-4-5",
        }
      `);

      expect(warnings).toMatchInlineSnapshot(`
        [
          {
            "details": "999999 (maxOutputTokens + thinkingBudget) is greater than claude-haiku-4-5 64000 max output tokens. The max output tokens have been limited to 64000.",
            "feature": "maxOutputTokens",
            "type": "unsupported",
          },
        ]
      `);
    });

    it('should not limit max output tokens for unknown models', async () => {
      prepareJsonFixtureResponse('anthropic-text');

      const { warnings } = await provider('future-model').doGenerate({
        prompt: TEST_PROMPT,
        maxOutputTokens: 123456,
      });

      expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(`
        {
          "max_tokens": 123456,
          "messages": [
            {
              "content": [
                {
                  "text": "Hello",
                  "type": "text",
                },
              ],
              "role": "user",
            },
          ],
          "model": "future-model",
        }
      `);

      expect(warnings).toMatchInlineSnapshot(`[]`);
    });

    it('should use default thinking budget when it is not set', async () => {
      prepareJsonFixtureResponse('anthropic-text');

      const { warnings } = await provider('claude-haiku-4-5').doGenerate({
        prompt: TEST_PROMPT,
        providerOptions: {
          anthropic: {
            thinking: { type: 'enabled' },
          } satisfies AnthropicLanguageModelOptions,
        },
      });

      expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(`
        {
          "max_tokens": 64000,
          "messages": [
            {
              "content": [
                {
                  "text": "Hello",
                  "type": "text",
                },
              ],
              "role": "user",
            },
          ],
          "model": "claude-haiku-4-5",
          "thinking": {
            "budget_tokens": 1024,
            "type": "enabled",
          },
        }
      `);

      expect(warnings).toMatchInlineSnapshot(`
        [
          {
            "details": "thinking budget is required when thinking is enabled. using default budget of 1024 tokens.",
            "feature": "extended thinking",
            "type": "compatibility",
          },
        ]
      `);
    });

    it('should pass tools and toolChoice', async () => {
      prepareJsonFixtureResponse('anthropic-text');

      await model.doGenerate({
        tools: [
          {
            type: 'function',
            name: 'test-tool',
            inputSchema: {
              type: 'object',
              properties: { value: { type: 'string' } },
              required: ['value'],
              additionalProperties: false,
              $schema: 'http://json-schema.org/draft-07/schema#',
            },
          },
        ],
        toolChoice: {
          type: 'tool',
          toolName: 'test-tool',
        },
        prompt: TEST_PROMPT,
      });

      expect(await server.calls[0].requestBodyJson).toStrictEqual({
        model: 'claude-3-haiku-20240307',
        messages: [
          { role: 'user', content: [{ type: 'text', text: 'Hello' }] },
        ],
        max_tokens: 4096,
        tools: [
          {
            name: 'test-tool',
            input_schema: {
              type: 'object',
              properties: { value: { type: 'string' } },
              required: ['value'],
              additionalProperties: false,
              $schema: 'http://json-schema.org/draft-07/schema#',
            },
          },
        ],
        tool_choice: {
          type: 'tool',
          name: 'test-tool',
        },
      });
    });

    it('should pass disableParallelToolUse', async () => {
      prepareJsonFixtureResponse('anthropic-text');

      await model.doGenerate({
        tools: [
          {
            type: 'function',
            name: 'test-tool',
            inputSchema: {
              type: 'object',
              properties: { value: { type: 'string' } },
              required: ['value'],
              additionalProperties: false,
              $schema: 'http://json-schema.org/draft-07/schema#',
            },
          },
        ],
        prompt: TEST_PROMPT,
        providerOptions: {
          anthropic: {
            disableParallelToolUse: true,
          },
        },
      });

      expect(await server.calls[0].requestBodyJson).toMatchObject({
        tool_choice: {
          type: 'auto',
          disable_parallel_tool_use: true,
        },
      });
    });

    it('should pass headers', async () => {
      prepareJsonFixtureResponse('anthropic-text');

      const provider = createAnthropic({
        apiKey: 'test-api-key',
        headers: {
          'Custom-Provider-Header': 'provider-header-value',
        },
      });

      await provider('claude-3-haiku-20240307').doGenerate({
        prompt: TEST_PROMPT,
        headers: {
          'Custom-Request-Header': 'request-header-value',
        },
      });

      expect(server.calls[0].requestHeaders).toMatchInlineSnapshot(`
        {
          "anthropic-version": "2023-06-01",
          "content-type": "application/json",
          "custom-provider-header": "provider-header-value",
          "custom-request-header": "request-header-value",
          "x-api-key": "test-api-key",
        }
      `);
    });

    it('should support cache control', async () => {
      server.urls['https://api.anthropic.com/v1/messages'].response = {
        type: 'json-value',
        body: {
          id: 'msg_017TfcQ4AgGxKyBduUpqYPZn',
          type: 'message',
          role: 'assistant',
          content: [{ type: 'text', text: '' }],
          model: 'claude-3-haiku-20240307',
          stop_reason: 'end_turn',
          stop_sequence: null,
          usage: {
            input_tokens: 20,
            output_tokens: 50,
            cache_creation_input_tokens: 10,
            cache_read_input_tokens: 5,
          },
        },
      };

      const model = provider('claude-3-haiku-20240307');

      const result = await model.doGenerate({
        prompt: [
          {
            role: 'user',
            content: [{ type: 'text', text: 'Hello' }],
            providerOptions: {
              anthropic: {
                cacheControl: { type: 'ephemeral' },
              } satisfies AnthropicLanguageModelOptions,
            },
          },
        ],
      });

      expect(await server.calls[0].requestBodyJson).toStrictEqual({
        model: 'claude-3-haiku-20240307',
        messages: [
          {
            role: 'user',
            content: [
              {
                type: 'text',
                text: 'Hello',
                cache_control: { type: 'ephemeral' },
              },
            ],
          },
        ],
        max_tokens: 4096,
      });

      expect(result).toMatchInlineSnapshot(`
        {
          "content": [
            {
              "text": "",
              "type": "text",
            },
          ],
          "finishReason": {
            "raw": "end_turn",
            "unified": "stop",
          },
          "providerMetadata": {
            "anthropic": {
              "container": null,
              "contextManagement": null,
              "iterations": null,
              "stopSequence": null,
              "usage": {
                "cache_creation_input_tokens": 10,
                "cache_read_input_tokens": 5,
                "input_tokens": 20,
                "output_tokens": 50,
              },
            },
          },
          "request": {
            "body": {
              "max_tokens": 4096,
              "messages": [
                {
                  "content": [
                    {
                      "cache_control": {
                        "type": "ephemeral",
                      },
                      "text": "Hello",
                      "type": "text",
                    },
                  ],
                  "role": "user",
                },
              ],
              "model": "claude-3-haiku-20240307",
              "stop_sequences": undefined,
              "stream": undefined,
              "system": undefined,
              "temperature": undefined,
              "tool_choice": undefined,
              "tools": undefined,
              "top_k": undefined,
              "top_p": undefined,
            },
          },
          "response": {
            "body": {
              "content": [
                {
                  "text": "",
                  "type": "text",
                },
              ],
              "id": "msg_017TfcQ4AgGxKyBduUpqYPZn",
              "model": "claude-3-haiku-20240307",
              "role": "assistant",
              "stop_reason": "end_turn",
              "stop_sequence": null,
              "type": "message",
              "usage": {
                "cache_creation_input_tokens": 10,
                "cache_read_input_tokens": 5,
                "input_tokens": 20,
                "output_tokens": 50,
              },
            },
            "headers": {
              "content-length": "299",
              "content-type": "application/json",
            },
            "id": "msg_017TfcQ4AgGxKyBduUpqYPZn",
            "modelId": "claude-3-haiku-20240307",
          },
          "usage": {
            "inputTokens": {
              "cacheRead": 5,
              "cacheWrite": 10,
              "noCache": 20,
              "total": 35,
            },
            "outputTokens": {
              "reasoning": undefined,
              "text": undefined,
              "total": 50,
            },
            "raw": {
              "cache_creation_input_tokens": 10,
              "cache_read_input_tokens": 5,
              "input_tokens": 20,
              "output_tokens": 50,
            },
          },
          "warnings": [],
        }
      `);
    });

    it('should support cache control and return extra fields in provider metadata', async () => {
      server.urls['https://api.anthropic.com/v1/messages'].response = {
        type: 'json-value',
        body: {
          id: 'msg_017TfcQ4AgGxKyBduUpqYPZn',
          type: 'message',
          role: 'assistant',
          content: [{ type: 'text', text: '' }],
          model: 'claude-3-haiku-20240307',
          stop_reason: 'end_turn',
          stop_sequence: null,
          usage: {
            input_tokens: 20,
            output_tokens: 50,
            cache_creation_input_tokens: 10,
            cache_read_input_tokens: 5,
            cache_creation: {
              ephemeral_5m_input_tokens: 0,
              ephemeral_1h_input_tokens: 10,
            },
          },
        },
      };

      const model = provider('claude-3-haiku-20240307');

      const result = await model.doGenerate({
        prompt: [
          {
            role: 'user',
            content: [{ type: 'text', text: 'Hello' }],
            providerOptions: {
              anthropic: {
                cacheControl: { type: 'ephemeral', ttl: '1h' },
              } satisfies AnthropicLanguageModelOptions,
            },
          },
        ],
      });

      expect(await server.calls[0].requestBodyJson).toStrictEqual({
        model: 'claude-3-haiku-20240307',
        messages: [
          {
            role: 'user',
            content: [
              {
                type: 'text',
                text: 'Hello',
                cache_control: { type: 'ephemeral', ttl: '1h' },
              },
            ],
          },
        ],
        max_tokens: 4096,
      });

      expect(result).toMatchInlineSnapshot(`
        {
          "content": [
            {
              "text": "",
              "type": "text",
            },
          ],
          "finishReason": {
            "raw": "end_turn",
            "unified": "stop",
          },
          "providerMetadata": {
            "anthropic": {
              "container": null,
              "contextManagement": null,
              "iterations": null,
              "stopSequence": null,
              "usage": {
                "cache_creation": {
                  "ephemeral_1h_input_tokens": 10,
                  "ephemeral_5m_input_tokens": 0,
                },
                "cache_creation_input_tokens": 10,
                "cache_read_input_tokens": 5,
                "input_tokens": 20,
                "output_tokens": 50,
              },
            },
          },
          "request": {
            "body": {
              "max_tokens": 4096,
              "messages": [
                {
                  "content": [
                    {
                      "cache_control": {
                        "ttl": "1h",
                        "type": "ephemeral",
                      },
                      "text": "Hello",
                      "type": "text",
                    },
                  ],
                  "role": "user",
                },
              ],
              "model": "claude-3-haiku-20240307",
              "stop_sequences": undefined,
              "stream": undefined,
              "system": undefined,
              "temperature": undefined,
              "tool_choice": undefined,
              "tools": undefined,
              "top_k": undefined,
              "top_p": undefined,
            },
          },
          "response": {
            "body": {
              "content": [
                {
                  "text": "",
                  "type": "text",
                },
              ],
              "id": "msg_017TfcQ4AgGxKyBduUpqYPZn",
              "model": "claude-3-haiku-20240307",
              "role": "assistant",
              "stop_reason": "end_turn",
              "stop_sequence": null,
              "type": "message",
              "usage": {
                "cache_creation": {
                  "ephemeral_1h_input_tokens": 10,
                  "ephemeral_5m_input_tokens": 0,
                },
                "cache_creation_input_tokens": 10,
                "cache_read_input_tokens": 5,
                "input_tokens": 20,
                "output_tokens": 50,
              },
            },
            "headers": {
              "content-length": "379",
              "content-type": "application/json",
            },
            "id": "msg_017TfcQ4AgGxKyBduUpqYPZn",
            "modelId": "claude-3-haiku-20240307",
          },
          "usage": {
            "inputTokens": {
              "cacheRead": 5,
              "cacheWrite": 10,
              "noCache": 20,
              "total": 35,
            },
            "outputTokens": {
              "reasoning": undefined,
              "text": undefined,
              "total": 50,
            },
            "raw": {
              "cache_creation": {
                "ephemeral_1h_input_tokens": 10,
                "ephemeral_5m_input_tokens": 0,
              },
              "cache_creation_input_tokens": 10,
              "cache_read_input_tokens": 5,
              "input_tokens": 20,
              "output_tokens": 50,
            },
          },
          "warnings": [],
        }
      `);
    });

    it('should send request body', async () => {
      prepareJsonFixtureResponse('anthropic-text');

      const { request } = await model.doGenerate({
        prompt: TEST_PROMPT,
      });

      expect(request).toMatchInlineSnapshot(`
        {
          "body": {
            "max_tokens": 4096,
            "messages": [
              {
                "content": [
                  {
                    "cache_control": undefined,
                    "text": "Hello",
                    "type": "text",
                  },
                ],
                "role": "user",
              },
            ],
            "model": "claude-3-haiku-20240307",
            "stop_sequences": undefined,
            "stream": undefined,
            "system": undefined,
            "temperature": undefined,
            "tool_choice": undefined,
            "tools": undefined,
            "top_k": undefined,
            "top_p": undefined,
          },
        }
      `);
    });

    it('should process PDF citation responses', async () => {
      server.urls['https://api.anthropic.com/v1/messages'].response = {
        type: 'json-value',
        body: {
          id: 'msg_017TfcQ4AgGxKyBduUpqYPZn',
          type: 'message',
          role: 'assistant',
          content: [
            {
              type: 'text',
              text: 'Based on the document, the results show positive growth.',
              citations: [
                {
                  type: 'page_location',
                  cited_text: 'Revenue increased by 25% year over year',
                  document_index: 0,
                  document_title: 'Financial Report 2023',
                  start_page_number: 5,
                  end_page_number: 6,
                },
              ],
            },
          ],
          model: 'claude-3-haiku-20240307',
          stop_reason: 'end_turn',
          stop_sequence: null,
          usage: { input_tokens: 4, output_tokens: 30 },
        },
      };

      const result = await model.doGenerate({
        prompt: [
          {
            role: 'user',
            content: [
              {
                type: 'file',
                data: { type: 'data' as const, data: 'base64PDFdata' },
                mediaType: 'application/pdf',
                filename: 'financial-report.pdf',
                providerOptions: {
                  anthropic: {
                    citations: { enabled: true },
                  },
                },
              },
              {
                type: 'text',
                text: 'What do the results show?',
              },
            ],
          },
        ],
      });

      expect(result.content).toMatchInlineSnapshot(`
        [
          {
            "citations": [
              {
                "citedText": "Revenue increased by 25% year over year",
                "source": {
                  "filename": "financial-report.pdf",
                  "id": "0",
                  "mediaType": "application/pdf",
                  "providerMetadata": {
                    "anthropic": {
                      "cited_text": "Revenue increased by 25% year over year",
                      "document_index": 0,
                      "document_title": "Financial Report 2023",
                      "end_page_number": 6,
                      "start_page_number": 5,
                      "type": "page_location",
                    },
                  },
                  "sourceType": "document",
                  "title": "Financial Report 2023",
                  "type": "source",
                },
              },
            ],
            "providerMetadata": {
              "anthropic": {
                "citations": [
                  {
                    "cited_text": "Revenue increased by 25% year over year",
                    "document_index": 0,
                    "document_title": "Financial Report 2023",
                    "end_page_number": 6,
                    "start_page_number": 5,
                    "type": "page_location",
                  },
                ],
              },
            },
            "text": "Based on the document, the results show positive growth.",
            "type": "text",
          },
          {
            "filename": "financial-report.pdf",
            "id": "id-0",
            "mediaType": "application/pdf",
            "providerMetadata": {
              "anthropic": {
                "citedText": "Revenue increased by 25% year over year",
                "endPageNumber": 6,
                "startPageNumber": 5,
              },
            },
            "sourceType": "document",
            "title": "Financial Report 2023",
            "type": "source",
          },
        ]
      `);
    });

    it('should process text citation responses', async () => {
      const mockProvider = createAnthropic({
        apiKey: 'test-api-key',
        generateId: () => 'test-text-citation-id',
      });
      const modelWithMockId = mockProvider('claude-3-haiku-20240307');

      server.urls['https://api.anthropic.com/v1/messages'].response = {
        type: 'json-value',
        body: {
          id: 'msg_017TfcQ4AgGxKyBduUpqYPZn',
          type: 'message',
          role: 'assistant',
          content: [
            {
              type: 'text',
              text: 'The text shows important information.',
              citations: [
                {
                  type: 'char_location',
                  cited_text: 'important information',
                  document_index: 0,
                  document_title: 'Test Document',
                  start_char_index: 15,
                  end_char_index: 35,
                },
              ],
            },
          ],
          model: 'claude-3-haiku-20240307',
          stop_reason: 'end_turn',
          stop_sequence: null,
          usage: { input_tokens: 4, output_tokens: 30 },
        },
      };

      const result = await modelWithMockId.doGenerate({
        prompt: [
          {
            role: 'user',
            content: [
              {
                type: 'file',
                data: {
                  type: 'data' as const,
                  data: 'VGVzdCBkb2N1bWVudCBjb250ZW50',
                },
                mediaType: 'text/plain',
                filename: 'test.txt',
                providerOptions: {
                  anthropic: {
                    citations: { enabled: true },
                  },
                },
              },
              {
                type: 'text',
                text: 'What does this say?',
              },
            ],
          },
        ],
      });

      expect(result.content).toMatchInlineSnapshot(`
        [
          {
            "citations": [
              {
                "citedText": "important information",
                "source": {
                  "filename": "test.txt",
                  "id": "0",
                  "mediaType": "text/plain",
                  "providerMetadata": {
                    "anthropic": {
                      "cited_text": "important information",
                      "document_index": 0,
                      "document_title": "Test Document",
                      "end_char_index": 35,
                      "start_char_index": 15,
                      "type": "char_location",
                    },
                  },
                  "sourceType": "document",
                  "title": "Test Document",
                  "type": "source",
                },
              },
            ],
            "providerMetadata": {
              "anthropic": {
                "citations": [
                  {
                    "cited_text": "important information",
                    "document_index": 0,
                    "document_title": "Test Document",
                    "end_char_index": 35,
                    "start_char_index": 15,
                    "type": "char_location",
                  },
                ],
              },
            },
            "text": "The text shows important information.",
            "type": "text",
          },
          {
            "filename": "test.txt",
            "id": "test-text-citation-id",
            "mediaType": "text/plain",
            "providerMetadata": {
              "anthropic": {
                "citedText": "important information",
                "endCharIndex": 35,
                "startCharIndex": 15,
              },
            },
            "sourceType": "document",
            "title": "Test Document",
            "type": "source",
          },
        ]
      `);
    });

    describe('function tool', () => {
      it('should extract tool calls', async () => {
        server.urls['https://api.anthropic.com/v1/messages'].response = {
          type: 'json-value',
          body: {
            id: 'msg_017TfcQ4AgGxKyBduUpqYPZn',
            type: 'message',
            role: 'assistant',
            content: [
              { type: 'text', text: 'Some text\n\n' },
              {
                type: 'tool_use',
                id: 'toolu_1',
                name: 'test-tool',
                input: { value: 'example value' },
              },
            ],
            model: 'claude-3-haiku-20240307',
            stop_reason: 'tool_use',
            stop_sequence: null,
            usage: { input_tokens: 4, output_tokens: 30 },
          },
        };

        const { content, finishReason } = await model.doGenerate({
          tools: [
            {
              type: 'function',
              name: 'test-tool',
              inputSchema: {
                type: 'object',
                properties: { value: { type: 'string' } },
                required: ['value'],
                additionalProperties: false,
                $schema: 'http://json-schema.org/draft-07/schema#',
              },
            },
          ],
          prompt: TEST_PROMPT,
        });

        expect(content).toMatchInlineSnapshot(`
        [
          {
            "text": "Some text

        ",
            "type": "text",
          },
          {
            "input": "{"value":"example value"}",
            "toolCallId": "toolu_1",
            "toolName": "test-tool",
            "type": "tool-call",
          },
        ]
      `);
        expect(finishReason).toMatchInlineSnapshot(`
          {
            "raw": "tool_use",
            "unified": "tool-calls",
          }
        `);
      });

      it('should support tools with empty parameters', async () => {
        prepareJsonFixtureResponse('anthropic-tool-no-args');

        const result = await model.doGenerate({
          tools: [
            {
              type: 'function',
              name: 'test-tool',
              inputSchema: {
                type: 'object',
                properties: {},
                required: [],
                additionalProperties: false,
                $schema: 'http://json-schema.org/draft-07/schema#',
              },
            },
          ],
          prompt: TEST_PROMPT,
        });

        expect(result.content).toMatchInlineSnapshot(`
          [
            {
              "text": "<thinking>
          The updateIssueList tool was provided in the list of available functions. The tool has no required parameters, so it can be called without any additional information needed from the user.
          </thinking>

          Okay, I will update the current issue list:",
              "type": "text",
            },
            {
              "input": "{}",
              "toolCallId": "toolu_01LRmxn9vGM1d2DZSDBowdZ1",
              "toolName": "updateIssueList",
              "type": "tool-call",
            },
          ]
        `);
      });
    });

    describe('programmatic tool calling', () => {
      it('should include caller info when tool_use has caller field from code_execution', async () => {
        server.urls['https://api.anthropic.com/v1/messages'].response = {
          type: 'json-value',
          body: {
            id: 'msg_01Test',
            type: 'message',
            role: 'assistant',
            content: [
              {
                type: 'tool_use',
                id: 'toolu_01Test',
                name: 'query_database',
                input: { sql: 'SELECT * FROM users' },
                caller: {
                  type: 'code_execution_20250825',
                  tool_id: 'srvtoolu_01CodeExec',
                },
              },
            ],
            model: 'claude-3-haiku-20240307',
            stop_reason: 'tool_use',
            usage: { input_tokens: 100, output_tokens: 50 },
          },
        };

        const { content } = await model.doGenerate({
          tools: [
            {
              type: 'function',
              name: 'query_database',
              inputSchema: {
                type: 'object',
                properties: { sql: { type: 'string' } },
              },
            },
          ],
          prompt: TEST_PROMPT,
        });

        expect(content).toMatchInlineSnapshot(`
          [
            {
              "input": "{"sql":"SELECT * FROM users"}",
              "providerMetadata": {
                "anthropic": {
                  "caller": {
                    "toolId": "srvtoolu_01CodeExec",
                    "type": "code_execution_20250825",
                  },
                },
              },
              "toolCallId": "toolu_01Test",
              "toolName": "query_database",
              "type": "tool-call",
            },
          ]
        `);
      });

      it('should include caller info when tool_use has direct caller type', async () => {
        server.urls['https://api.anthropic.com/v1/messages'].response = {
          type: 'json-value',
          body: {
            id: 'msg_01Test',
            type: 'message',
            role: 'assistant',
            content: [
              {
                type: 'tool_use',
                id: 'toolu_01Test',
                name: 'get_weather',
                input: { city: 'Tokyo' },
                caller: { type: 'direct' },
              },
            ],
            model: 'claude-3-haiku-20240307',
            stop_reason: 'tool_use',
            usage: { input_tokens: 100, output_tokens: 50 },
          },
        };

        const { content } = await model.doGenerate({
          tools: [
            {
              type: 'function',
              name: 'get_weather',
              inputSchema: {
                type: 'object',
                properties: { city: { type: 'string' } },
              },
            },
          ],
          prompt: TEST_PROMPT,
        });

        expect(content).toMatchInlineSnapshot(`
          [
            {
              "input": "{"city":"Tokyo"}",
              "providerMetadata": {
                "anthropic": {
                  "caller": {
                    "toolId": undefined,
                    "type": "direct",
                  },
                },
              },
              "toolCallId": "toolu_01Test",
              "toolName": "get_weather",
              "type": "tool-call",
            },
          ]
        `);
      });

      it('should not include caller info when tool_use has no caller field', async () => {
        server.urls['https://api.anthropic.com/v1/messages'].response = {
          type: 'json-value',
          body: {
            id: 'msg_01Test',
            type: 'message',
            role: 'assistant',
            content: [
              {
                type: 'tool_use',
                id: 'toolu_01Test',
                name: 'get_weather',
                input: { city: 'Tokyo' },
                // No caller field
              },
            ],
            model: 'claude-3-haiku-20240307',
            stop_reason: 'tool_use',
            usage: { input_tokens: 100, output_tokens: 50 },
          },
        };

        const { content } = await model.doGenerate({
          tools: [
            {
              type: 'function',
              name: 'get_weather',
              inputSchema: {
                type: 'object',
                properties: { city: { type: 'string' } },
              },
            },
          ],
          prompt: TEST_PROMPT,
        });

        expect(content).toMatchInlineSnapshot(`
          [
            {
              "input": "{"city":"Tokyo"}",
              "toolCallId": "toolu_01Test",
              "toolName": "get_weather",
              "type": "tool-call",
            },
          ]
        `);
      });

      describe('with fixture (multi-turn dice game)', () => {
        let result: LanguageModelV4GenerateResult;

        beforeEach(async () => {
          prepareJsonFixtureResponse('anthropic-programmatic-tool-calling.1');

          result = await model.doGenerate({
            prompt: TEST_PROMPT,
            tools: [
              {
                type: 'provider',
                id: 'anthropic.code_execution_20250825',
                name: 'code_execution',
                args: {},
              },
              {
                type: 'function',
                name: 'rollDie',
                inputSchema: {
                  type: 'object',
                  properties: { player: { type: 'string' } },
                },
              },
            ],
          });
        });

        it('should parse content with text, server_tool_use, tool_use with caller, and code_execution_tool_result', () => {
          expect(result.content).toMatchSnapshot();
        });

        it('should extract caller metadata for programmatic tool calls', () => {
          const toolCalls = result.content.filter(
            part => part.type === 'tool-call',
          );

          // The rollDie calls should have caller metadata pointing to code_execution
          const rollDieCalls = toolCalls.filter(
            tc => tc.toolName === 'rollDie',
          );
          expect(rollDieCalls.length).toBeGreaterThan(0);

          for (const call of rollDieCalls) {
            expect(call.providerMetadata?.anthropic?.caller).toEqual({
              type: 'code_execution_20250825',
              toolId: 'srvtoolu_01CberhXc9TgYXrCZU8bQoks',
            });
          }
        });

        it('should include code_execution as provider-executed tool call', () => {
          const codeExecCall = result.content.find(
            part =>
              part.type === 'tool-call' && part.toolName === 'code_execution',
          );
          expect(codeExecCall).toBeDefined();
          expect(codeExecCall).toMatchObject({
            type: 'tool-call',
            toolName: 'code_execution',
            providerExecuted: true,
          });
        });

        it('should include code_execution_tool_result as provider-executed tool result', () => {
          const codeExecResult = result.content.find(
            part =>
              part.type === 'tool-result' && part.toolName === 'code_execution',
          );
          expect(codeExecResult).toBeDefined();
          expect(codeExecResult).toMatchObject({
            type: 'tool-result',
            toolName: 'code_execution',
            result: {
              stdout: expect.stringContaining('PLAYER 1 WINS THE GAME!'),
              stderr: '',
              return_code: 0,
            },
          });
        });
      });
    });

    describe('web search tool', () => {
      describe('with fixture', () => {
        let result: LanguageModelV4GenerateResult;

        beforeEach(async () => {
          prepareJsonFixtureResponse('anthropic-web-search-tool.1');

          result = await model.doGenerate({
            prompt: TEST_PROMPT,
            tools: [
              {
                type: 'provider',
                id: 'anthropic.web_search_20250305',
                name: 'web_search',
                args: {
                  maxUses: 1,
                  userLocation: {
                    type: 'approximate',
                    country: 'US',
                  },
                },
              },
            ],
          });
        });

        it('should send request body with include and tool', async () => {
          expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(`
            {
              "max_tokens": 4096,
              "messages": [
                {
                  "content": [
                    {
                      "text": "What is the latest news?",
                      "type": "text",
                    },
                  ],
                  "role": "user",
                },
              ],
              "model": "claude-3-haiku-20240307",
              "tools": [
                {
                  "max_uses": 1,
                  "name": "web_search",
                  "type": "web_search_20250305",
                  "user_location": {
                    "country": "US",
                    "type": "approximate",
                  },
                },
              ],
            }
          `);
        });

        it('should include web search tool call and result in content', async () => {
          expect(result.content).toMatchSnapshot();
        });

        it('should expose search results as sources and keep citations in text metadata', () => {
          const sources = result.content.filter(
            part => part.type === 'source' && part.sourceType === 'url',
          );
          const textParts = result.content.filter(part => part.type === 'text');

          expect(
            result.content
              .filter(part => part.type === 'text')
              .flatMap(part => part.citations ?? []),
          ).toHaveLength(3);
          expect(sources).toHaveLength(10);
          expect(new Set(sources.map(source => source.url)).size).toBe(10);
          expect(
            textParts.flatMap(
              part =>
                (
                  part.providerMetadata as
                    | AnthropicTextProviderMetadata
                    | undefined
                )?.anthropic.citations ?? [],
            ),
          ).toHaveLength(3);
        });
      });

      const TEST_PROMPT = [
        {
          role: 'user' as const,
          content: [
            { type: 'text' as const, text: 'What is the latest news?' },
          ],
        },
      ];

      it('should enable server-side web search when using anthropic.tools.webSearch_20250305', async () => {
        server.urls['https://api.anthropic.com/v1/messages'].response = {
          type: 'json-value',
          body: {
            type: 'message',
            id: 'msg_test',
            content: [
              {
                type: 'text',
                text: 'Here are the latest quantum computing breakthroughs.',
              },
            ],
            stop_reason: 'end_turn',
            usage: { input_tokens: 10, output_tokens: 20 },
          },
        };

        await model.doGenerate({
          prompt: TEST_PROMPT,
          tools: [
            {
              type: 'provider',
              id: 'anthropic.web_search_20250305',
              name: 'web_search',
              args: {
                maxUses: 3,
                allowedDomains: ['arxiv.org', 'nature.com', 'mit.edu'],
              },
            },
          ],
        });

        const requestBody = await server.calls[0].requestBodyJson;
        expect(requestBody.tools).toHaveLength(1);

        expect(requestBody.tools[0]).toEqual({
          type: 'web_search_20250305',
          name: 'web_search',
          max_uses: 3,
          allowed_domains: ['arxiv.org', 'nature.com', 'mit.edu'],
        });
      });

      it('should enable server-side web search when using anthropic.tools.webSearch_20260209', async () => {
        server.urls['https://api.anthropic.com/v1/messages'].response = {
          type: 'json-value',
          body: {
            type: 'message',
            id: 'msg_test',
            content: [
              {
                type: 'text',
                text: 'Here are the latest quantum computing breakthroughs.',
              },
            ],
            stop_reason: 'end_turn',
            usage: { input_tokens: 10, output_tokens: 20 },
          },
        };

        await model.doGenerate({
          prompt: TEST_PROMPT,
          tools: [
            {
              type: 'provider',
              id: 'anthropic.web_search_20260209',
              name: 'web_search',
              args: {
                maxUses: 3,
                allowedDomains: ['arxiv.org', 'nature.com', 'mit.edu'],
              },
            },
          ],
        });

        const requestBody = await server.calls[0].requestBodyJson;
        expect(requestBody.tools).toHaveLength(1);

        expect(requestBody.tools[0]).toEqual({
          type: 'web_search_20260209',
          name: 'web_search',
          max_uses: 3,
          allowed_domains: ['arxiv.org', 'nature.com', 'mit.edu'],
        });
        expect(server.calls[0].requestHeaders['anthropic-beta']).toBe(
          'code-execution-web-tools-2026-02-09',
        );
      });

      it('should use web_search_20260318 with response inclusion and map custom tool names', async () => {
        server.urls['https://api.anthropic.com/v1/messages'].response = {
          type: 'json-value',
          body: {
            type: 'message',
            id: 'msg_test',
            content: [
              {
                type: 'server_tool_use',
                id: 'srvtoolu_code',
                name: 'code_execution',
                input: { code: 'search("AI SDK")' },
                caller: { type: 'direct' },
              },
              {
                type: 'server_tool_use',
                id: 'srvtoolu_search',
                name: 'web_search',
                input: { query: 'AI SDK' },
                caller: {
                  type: 'code_execution_20260120',
                  tool_id: 'srvtoolu_code',
                },
              },
            ],
            stop_reason: 'end_turn',
            usage: { input_tokens: 10, output_tokens: 20 },
          },
        };

        const result = await model.doGenerate({
          prompt: TEST_PROMPT,
          tools: [
            {
              type: 'provider',
              id: 'anthropic.web_search_20260318',
              name: 'research',
              args: {
                maxUses: 3,
                responseInclusion: 'excluded',
              },
            },
          ],
        });

        expect((await server.calls[0].requestBodyJson).tools).toEqual([
          {
            type: 'web_search_20260318',
            name: 'web_search',
            max_uses: 3,
            response_inclusion: 'excluded',
          },
        ]);
        expect(
          server.calls[0].requestHeaders['anthropic-beta'],
        ).toBeUndefined();
        expect(result.content).toEqual([
          expect.objectContaining({
            type: 'tool-call',
            toolName: 'code_execution',
            dynamic: true,
          }),
          expect.objectContaining({
            type: 'tool-call',
            toolName: 'research',
          }),
        ]);
      });

      it('should pass web search configuration with blocked domains', async () => {
        server.urls['https://api.anthropic.com/v1/messages'].response = {
          type: 'json-value',
          body: {
            type: 'message',
            id: 'msg_test',
            content: [
              {
                type: 'text',
                text: 'Here are the latest stock market trends.',
              },
            ],
            stop_reason: 'end_turn',
            usage: { input_tokens: 10, output_tokens: 20 },
          },
        };

        await model.doGenerate({
          prompt: TEST_PROMPT,
          tools: [
            {
              type: 'provider',
              id: 'anthropic.web_search_20250305',
              name: 'web_search',
              args: {
                maxUses: 2,
                blockedDomains: ['reddit.com'],
              },
            },
          ],
        });

        const requestBody = await server.calls[0].requestBodyJson;
        expect(requestBody.tools).toHaveLength(1);

        expect(requestBody.tools[0]).toEqual({
          type: 'web_search_20250305',
          name: 'web_search',
          max_uses: 2,
          blocked_domains: ['reddit.com'],
        });
      });

      it('should handle web search with user location', async () => {
        server.urls['https://api.anthropic.com/v1/messages'].response = {
          type: 'json-value',
          body: {
            type: 'message',
            id: 'msg_test',
            content: [{ type: 'text', text: 'Here are local tech events.' }],
            stop_reason: 'end_turn',
            usage: { input_tokens: 10, output_tokens: 20 },
          },
        };

        await model.doGenerate({
          prompt: TEST_PROMPT,
          tools: [
            {
              type: 'provider',
              id: 'anthropic.web_search_20250305',
              name: 'web_search',
              args: {
                maxUses: 1,
                userLocation: {
                  type: 'approximate',
                  city: 'New York',
                  region: 'New York',
                  country: 'US',
                  timezone: 'America/New_York',
                },
              },
            },
          ],
        });

        const requestBody = await server.calls[0].requestBodyJson;
        expect(requestBody.tools).toHaveLength(1);

        expect(requestBody.tools[0]).toEqual({
          type: 'web_search_20250305',
          name: 'web_search',
          max_uses: 1,
          user_location: {
            type: 'approximate',
            city: 'New York',
            region: 'New York',
            country: 'US',
            timezone: 'America/New_York',
          },
        });
      });

      it('should handle web search with partial user location (city + country)', async () => {
        server.urls['https://api.anthropic.com/v1/messages'].response = {
          type: 'json-value',
          body: {
            type: 'message',
            id: 'msg_test',
            content: [{ type: 'text', text: 'Here are local events.' }],
            stop_reason: 'end_turn',
            usage: { input_tokens: 10, output_tokens: 20 },
          },
        };

        await model.doGenerate({
          prompt: TEST_PROMPT,
          tools: [
            {
              type: 'provider',
              id: 'anthropic.web_search_20250305',
              name: 'web_search',
              args: {
                maxUses: 1,
                userLocation: {
                  type: 'approximate',
                  city: 'London',
                  country: 'GB',
                },
              },
            },
          ],
        });

        const requestBody = await server.calls[0].requestBodyJson;
        expect(requestBody.tools).toHaveLength(1);

        expect(requestBody.tools[0]).toEqual({
          type: 'web_search_20250305',
          name: 'web_search',
          max_uses: 1,
          user_location: {
            type: 'approximate',
            city: 'London',
            country: 'GB',
          },
        });
      });

      it('should handle web search with minimal user location (country only)', async () => {
        server.urls['https://api.anthropic.com/v1/messages'].response = {
          type: 'json-value',
          body: {
            type: 'message',
            id: 'msg_test',
            content: [{ type: 'text', text: 'Here are global events.' }],
            stop_reason: 'end_turn',
            usage: { input_tokens: 10, output_tokens: 20 },
          },
        };

        await model.doGenerate({
          prompt: TEST_PROMPT,
          tools: [
            {
              type: 'provider',
              id: 'anthropic.web_search_20250305',
              name: 'web_search',
              args: {
                maxUses: 1,
                userLocation: {
                  type: 'approximate',
                  country: 'US',
                },
              },
            },
          ],
        });

        const requestBody = await server.calls[0].requestBodyJson;
        expect(requestBody.tools).toHaveLength(1);

        expect(requestBody.tools[0]).toEqual({
          type: 'web_search_20250305',
          name: 'web_search',
          max_uses: 1,
          user_location: {
            type: 'approximate',
            country: 'US',
          },
        });
      });

      it('should handle server-side web search results with citations', async () => {
        server.urls['https://api.anthropic.com/v1/messages'].response = {
          type: 'json-value',
          body: {
            type: 'message',
            id: 'msg_test',
            content: [
              {
                type: 'server_tool_use',
                id: 'tool_1',
                name: 'web_search',
                input: { query: 'latest AI news' },
              },
              {
                type: 'web_search_tool_result',
                tool_use_id: 'tool_1',
                content: [
                  {
                    type: 'web_search_result',
                    url: 'https://example.com/ai-news',
                    title: 'Latest AI Developments',
                    encrypted_content: 'encrypted_content_123',
                    page_age: 'January 15, 2025',
                  },
                ],
              },
              {
                type: 'text',
                text: 'Based on recent articles, AI continues to advance rapidly.',
              },
            ],
            stop_reason: 'end_turn',
            usage: {
              input_tokens: 10,
              output_tokens: 20,
              server_tool_use: { web_search_requests: 1 },
            },
          },
        };

        const provider = createAnthropic({
          apiKey: 'test-api-key',
          generateId: mockId(),
        });
        const model = provider('claude-3-5-sonnet-latest');
        const result = await model.doGenerate({
          prompt: TEST_PROMPT,
          tools: [
            {
              type: 'provider',
              id: 'anthropic.web_search_20250305',
              name: 'web_search',
              args: {
                maxUses: 5,
              },
            },
          ],
        });

        expect(result.content).toMatchInlineSnapshot(`
          [
            {
              "input": "{"query":"latest AI news"}",
              "providerExecuted": true,
              "toolCallId": "tool_1",
              "toolName": "web_search",
              "type": "tool-call",
            },
            {
              "result": [
                {
                  "encryptedContent": "encrypted_content_123",
                  "pageAge": "January 15, 2025",
                  "title": "Latest AI Developments",
                  "type": "web_search_result",
                  "url": "https://example.com/ai-news",
                },
              ],
              "toolCallId": "tool_1",
              "toolName": "web_search",
              "type": "tool-result",
            },
            {
              "id": "id-0",
              "providerMetadata": {
                "anthropic": {
                  "pageAge": "January 15, 2025",
                },
              },
              "sourceType": "url",
              "title": "Latest AI Developments",
              "type": "source",
              "url": "https://example.com/ai-news",
            },
            {
              "text": "Based on recent articles, AI continues to advance rapidly.",
              "type": "text",
            },
          ]
        `);
      });

      it('should handle server-side web search errors', async () => {
        server.urls['https://api.anthropic.com/v1/messages'].response = {
          type: 'json-value',
          body: {
            type: 'message',
            id: 'msg_test',
            content: [
              {
                type: 'web_search_tool_result',
                tool_use_id: 'tool_1',
                content: {
                  type: 'web_search_tool_result_error',
                  error_code: 'max_uses_exceeded',
                },
              },
              {
                type: 'text',
                text: 'I cannot search further due to limits.',
              },
            ],
            stop_reason: 'end_turn',
            usage: { input_tokens: 10, output_tokens: 20 },
          },
        };

        const result = await model.doGenerate({
          prompt: TEST_PROMPT,
          tools: [
            {
              type: 'provider',
              id: 'anthropic.web_search_20250305',
              name: 'web_search',
              args: {
                maxUses: 1,
              },
            },
          ],
        });

        expect(result.content).toMatchInlineSnapshot(`
          [
            {
              "isError": true,
              "result": {
                "errorCode": "max_uses_exceeded",
                "type": "web_search_tool_result_error",
              },
              "toolCallId": "tool_1",
              "toolName": "web_search",
              "type": "tool-result",
            },
            {
              "text": "I cannot search further due to limits.",
              "type": "text",
            },
          ]
        `);
      });

      it('should work alongside regular client-side tools', async () => {
        server.urls['https://api.anthropic.com/v1/messages'].response = {
          type: 'json-value',
          body: {
            type: 'message',
            id: 'msg_test',
            content: [{ type: 'text', text: 'I can search and calculate.' }],
            stop_reason: 'end_turn',
            usage: { input_tokens: 10, output_tokens: 20 },
          },
        };

        await model.doGenerate({
          prompt: TEST_PROMPT,
          tools: [
            {
              type: 'function',
              name: 'calculator',
              description: 'Calculate math',
              inputSchema: { type: 'object', properties: {} },
              providerOptions: {
                anthropic: { eagerInputStreaming: true },
              },
            },
            {
              type: 'provider',
              id: 'anthropic.web_search_20250305',
              name: 'web_search',
              args: {
                maxUses: 1,
              },
            },
          ],
        });

        const requestBody = await server.calls[0].requestBodyJson;
        expect(requestBody.tools).toHaveLength(2);

        expect(requestBody.tools[0]).toEqual({
          name: 'calculator',
          description: 'Calculate math',
          input_schema: { type: 'object', properties: {} },
          eager_input_streaming: true,
        });

        expect(requestBody.tools[1]).toEqual({
          type: 'web_search_20250305',
          name: 'web_search',
          max_uses: 1,
        });
      });
    });

    describe('web fetch tool', () => {
      describe('text response', () => {
        let result: LanguageModelV4GenerateResult;

        beforeEach(async () => {
          prepareJsonFixtureResponse('anthropic-web-fetch-tool.1');

          result = await model.doGenerate({
            prompt: TEST_PROMPT,
            tools: [
              {
                type: 'provider',
                id: 'anthropic.web_fetch_20250910',
                name: 'web_fetch',
                args: { maxUses: 1 },
              },
            ],
          });
        });

        it('should send request body with include and tool', async () => {
          expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(`
          {
            "max_tokens": 4096,
            "messages": [
              {
                "content": [
                  {
                    "text": "Hello",
                    "type": "text",
                  },
                ],
                "role": "user",
              },
            ],
            "model": "claude-3-haiku-20240307",
            "tools": [
              {
                "max_uses": 1,
                "name": "web_fetch",
                "type": "web_fetch_20250910",
              },
            ],
          }
        `);
        });

        it('should include web fetch tool call and result in content', async () => {
          expect(result.content).toMatchSnapshot();
        });
      });

      it('should use web_fetch_20260209 for anthropic.tools.webFetch_20260209', async () => {
        server.urls['https://api.anthropic.com/v1/messages'].response = {
          type: 'json-value',
          body: {
            type: 'message',
            id: 'msg_test',
            content: [{ type: 'text', text: 'Fetched result.' }],
            stop_reason: 'end_turn',
            usage: { input_tokens: 10, output_tokens: 20 },
          },
        };

        await model.doGenerate({
          prompt: TEST_PROMPT,
          tools: [
            {
              type: 'provider',
              id: 'anthropic.web_fetch_20260209',
              name: 'web_fetch',
              args: { maxUses: 1 },
            },
          ],
        });

        const requestBody = await server.calls[0].requestBodyJson;
        expect(requestBody.tools).toHaveLength(1);
        expect(requestBody.tools[0]).toEqual({
          type: 'web_fetch_20260209',
          name: 'web_fetch',
          max_uses: 1,
        });
        expect(server.calls[0].requestHeaders['anthropic-beta']).toBe(
          'code-execution-web-tools-2026-02-09',
        );
      });

      describe('20260209 text response', () => {
        let result: LanguageModelV4GenerateResult;

        beforeEach(async () => {
          prepareJsonFixtureResponse('anthropic-web-fetch-tool-20260209.1');

          result = await model.doGenerate({
            prompt: TEST_PROMPT,
            tools: [
              {
                type: 'provider',
                id: 'anthropic.web_fetch_20260209',
                name: 'web_fetch',
                args: {},
              },
              {
                type: 'provider',
                id: 'anthropic.code_execution_20260120',
                name: 'code_execution',
                args: {},
              },
            ],
          });
        });

        it('should include web fetch tool call with input in content', async () => {
          const webFetchToolCall = result.content.find(
            (part: any) =>
              part.type === 'tool-call' && part.toolName === 'web_fetch',
          );
          expect(webFetchToolCall).toBeDefined();
          expect(webFetchToolCall).toMatchObject({
            type: 'tool-call',
            toolName: 'web_fetch',
            input: '{"url":"https://example.com"}',
            providerExecuted: true,
          });
        });

        it('should include web fetch 20260209 tool call and result in content', async () => {
          expect(result.content).toMatchSnapshot();
        });

        it('should preserve dynamic filtering callers', async () => {
          const codeExecutionCall = result.content.find(
            part =>
              part.type === 'tool-call' && part.toolName === 'code_execution',
          );
          const webFetchCall = result.content.find(
            part => part.type === 'tool-call' && part.toolName === 'web_fetch',
          );
          const webFetchResult = result.content.find(
            part =>
              part.type === 'tool-result' && part.toolName === 'web_fetch',
          );

          expect(
            codeExecutionCall?.providerMetadata?.anthropic?.caller,
          ).toEqual({ type: 'direct', toolId: undefined });
          expect(webFetchCall?.providerMetadata?.anthropic?.caller).toEqual({
            type: 'code_execution_20260120',
            toolId: 'srvtoolu_015CSHH7X69AhdK9gNzotEeh',
          });
          expect(webFetchResult?.providerMetadata?.anthropic?.caller).toEqual({
            type: 'code_execution_20260120',
            toolId: 'srvtoolu_015CSHH7X69AhdK9gNzotEeh',
          });
        });
      });

      describe('text response without title', () => {
        let result: LanguageModelV4GenerateResult;

        beforeEach(async () => {
          prepareJsonFixtureResponse('anthropic-web-fetch-tool.2');

          result = await model.doGenerate({
            prompt: TEST_PROMPT,
            tools: [
              {
                type: 'provider',
                id: 'anthropic.web_fetch_20250910',
                name: 'web_fetch',
                args: { maxUses: 1 },
              },
            ],
          });
        });

        it('should include web fetch tool call and result in content', async () => {
          expect(result.content).toMatchSnapshot();
        });
      });

      describe('unavailable error', () => {
        let result: LanguageModelV4GenerateResult;

        beforeEach(async () => {
          prepareJsonFixtureResponse('anthropic-web-fetch-tool.error');

          result = await model.doGenerate({
            prompt: TEST_PROMPT,
            tools: [
              {
                type: 'provider',
                id: 'anthropic.web_fetch_20250910',
                name: 'web_fetch',
                args: { maxUses: 1 },
              },
            ],
          });
        });

        it('should include web fetch tool call and result in content', async () => {
          expect(result.content).toMatchSnapshot();
        });
      });
    });

    describe('tool search tool', () => {
      describe('regex variant', () => {
        let result: LanguageModelV4GenerateResult;

        beforeEach(async () => {
          prepareJsonFixtureResponse('anthropic-tool-search-regex.1');

          result = await provider('claude-sonnet-4-5').doGenerate({
            prompt: [
              {
                role: 'user',
                content: [
                  { type: 'text', text: 'Find out weather data in SF' },
                ],
              },
            ],
            tools: [
              {
                type: 'provider',
                id: 'anthropic.tool_search_regex_20251119',
                name: 'tool_search',
                args: {},
              },
              {
                type: 'function',
                name: 'get_temp_data',
                description: 'For a location',
                inputSchema: {
                  type: 'object',
                  properties: {
                    location: { type: 'string' },
                    unit: { type: 'string', enum: ['celsius', 'fahrenheit'] },
                  },
                },
                providerOptions: {
                  anthropic: { deferLoading: true },
                },
              },
            ],
          });
        });

        it('should send request body with tool search tool and deferred tools', async () => {
          expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(`
            {
              "max_tokens": 64000,
              "messages": [
                {
                  "content": [
                    {
                      "text": "Find out weather data in SF",
                      "type": "text",
                    },
                  ],
                  "role": "user",
                },
              ],
              "model": "claude-sonnet-4-5",
              "tools": [
                {
                  "name": "tool_search_tool_regex",
                  "type": "tool_search_tool_regex_20251119",
                },
                {
                  "defer_loading": true,
                  "description": "For a location",
                  "input_schema": {
                    "properties": {
                      "location": {
                        "type": "string",
                      },
                      "unit": {
                        "enum": [
                          "celsius",
                          "fahrenheit",
                        ],
                        "type": "string",
                      },
                    },
                    "type": "object",
                  },
                  "name": "get_temp_data",
                },
              ],
            }
          `);
        });

        it('should include advanced-tool-use beta header', async () => {
          expect(server.calls[0].requestHeaders).toMatchInlineSnapshot(`
            {
              "anthropic-beta": "structured-outputs-2025-11-13",
              "anthropic-version": "2023-06-01",
              "content-type": "application/json",
              "x-api-key": "test-api-key",
            }
          `);
        });

        it('should include tool search tool call and result in content', async () => {
          expect(result.content).toMatchSnapshot();
        });
      });

      describe('bm25 variant', () => {
        let result: LanguageModelV4GenerateResult;

        beforeEach(async () => {
          prepareJsonFixtureResponse('anthropic-tool-search-bm25.1');

          result = await provider('claude-sonnet-4-5').doGenerate({
            prompt: [
              {
                role: 'user',
                content: [
                  {
                    type: 'text',
                    text: 'What is the weather in San Francisco?',
                  },
                ],
              },
            ],
            tools: [
              {
                type: 'provider',
                id: 'anthropic.tool_search_bm25_20251119',
                name: 'tool_search',
                args: {},
              },
              {
                type: 'function',
                name: 'get_weather',
                description: 'Get the current weather at a specific location',
                inputSchema: {
                  type: 'object',
                  properties: {
                    location: { type: 'string' },
                    unit: { type: 'string', enum: ['celsius', 'fahrenheit'] },
                  },
                },
                providerOptions: {
                  anthropic: { deferLoading: true },
                },
              },
            ],
          });
        });

        it('should send request body with tool search bm25 tool', async () => {
          expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(`
            {
              "max_tokens": 64000,
              "messages": [
                {
                  "content": [
                    {
                      "text": "What is the weather in San Francisco?",
                      "type": "text",
                    },
                  ],
                  "role": "user",
                },
              ],
              "model": "claude-sonnet-4-5",
              "tools": [
                {
                  "name": "tool_search_tool_bm25",
                  "type": "tool_search_tool_bm25_20251119",
                },
                {
                  "defer_loading": true,
                  "description": "Get the current weather at a specific location",
                  "input_schema": {
                    "properties": {
                      "location": {
                        "type": "string",
                      },
                      "unit": {
                        "enum": [
                          "celsius",
                          "fahrenheit",
                        ],
                        "type": "string",
                      },
                    },
                    "type": "object",
                  },
                  "name": "get_weather",
                },
              ],
            }
          `);
        });

        it('should include advanced-tool-use beta header', async () => {
          expect(server.calls[0].requestHeaders).toMatchInlineSnapshot(`
            {
              "anthropic-beta": "structured-outputs-2025-11-13",
              "anthropic-version": "2023-06-01",
              "content-type": "application/json",
              "x-api-key": "test-api-key",
            }
          `);
        });

        it('should include tool search tool call and result in content', async () => {
          expect(result.content).toMatchSnapshot();
        });
      });

      describe('deferred result - bm25 variant', () => {
        it('should correctly map tool_search_tool_result when result comes without server_tool_use in same response', async () => {
          prepareJsonFixtureResponse('anthropic-tool-search-deferred-bm25.2');

          const result = await provider('claude-sonnet-4-5').doGenerate({
            prompt: [
              {
                role: 'user',
                content: [
                  {
                    type: 'text',
                    text: 'What is the weather in San Francisco?',
                  },
                ],
              },
            ],
            tools: [
              {
                type: 'provider',
                id: 'anthropic.tool_search_bm25_20251119',
                name: 'tool_search',
                args: {},
              },
              {
                type: 'function',
                name: 'get_weather',
                description: 'Get the current weather at a specific location',
                inputSchema: {
                  type: 'object',
                  properties: {
                    location: { type: 'string' },
                  },
                },
                providerOptions: {
                  anthropic: { deferLoading: true },
                },
              },
            ],
          });

          // The tool result should be correctly mapped to 'tool_search' (the user's custom name)
          // even though serverToolCalls map is empty (no server_tool_use in this response)
          const toolResult = result.content.find(
            part => part.type === 'tool-result',
          );
          expect(toolResult).toBeDefined();
          expect(toolResult?.toolName).toBe('tool_search');
        });
      });

      describe('deferred result - regex variant', () => {
        it('should correctly map tool_search_tool_result when result comes without server_tool_use in same response', async () => {
          prepareJsonFixtureResponse('anthropic-tool-search-deferred-regex.2');

          const result = await provider('claude-sonnet-4-5').doGenerate({
            prompt: [
              {
                role: 'user',
                content: [
                  {
                    type: 'text',
                    text: 'Find weather data in NYC',
                  },
                ],
              },
            ],
            tools: [
              {
                type: 'provider',
                id: 'anthropic.tool_search_regex_20251119',
                name: 'tool_search',
                args: {},
              },
              {
                type: 'function',
                name: 'get_temp_data',
                description: 'For a location',
                inputSchema: {
                  type: 'object',
                  properties: {
                    location: { type: 'string' },
                  },
                },
                providerOptions: {
                  anthropic: { deferLoading: true },
                },
              },
            ],
          });

          const toolResult = result.content.find(
            part => part.type === 'tool-result',
          );
          expect(toolResult).toBeDefined();
          expect(toolResult?.toolName).toBe('tool_search');
        });
      });
    });

    describe('advisor tool', () => {
      describe('with fixture', () => {
        let result: LanguageModelV4GenerateResult;

        beforeEach(async () => {
          prepareJsonFixtureResponse('anthropic-advisor-20260301.1');

          result = await provider('claude-sonnet-4-6').doGenerate({
            prompt: TEST_PROMPT,
            tools: [
              {
                type: 'provider',
                id: 'anthropic.advisor_20260301',
                name: 'advisor',
                args: {
                  model: 'claude-opus-4-7',
                  maxTokens: 2048,
                },
              },
            ],
          });
        });

        it('should send the advisor tool in the request body', async () => {
          expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(`
            {
              "max_tokens": 128000,
              "messages": [
                {
                  "content": [
                    {
                      "text": "Hello",
                      "type": "text",
                    },
                  ],
                  "role": "user",
                },
              ],
              "model": "claude-sonnet-4-6",
              "tools": [
                {
                  "max_tokens": 2048,
                  "model": "claude-opus-4-7",
                  "name": "advisor",
                  "type": "advisor_20260301",
                },
              ],
            }
          `);
        });

        it('should parse advisor calls and results as provider-executed tool parts', () => {
          const advisorToolCall = result.content.find(
            part => part.type === 'tool-call' && part.toolName === 'advisor',
          );
          expect(advisorToolCall).toMatchInlineSnapshot(`
            {
              "input": "{}",
              "providerExecuted": true,
              "toolCallId": "srvtoolu_01H51YYF9DTtdAHfcxxTs1NV",
              "toolName": "advisor",
              "type": "tool-call",
            }
          `);

          const advisorToolResult = result.content.find(
            part => part.type === 'tool-result' && part.toolName === 'advisor',
          );
          expect(advisorToolResult).toMatchObject({
            type: 'tool-result',
            toolCallId: 'srvtoolu_01H51YYF9DTtdAHfcxxTs1NV',
            toolName: 'advisor',
            result: {
              type: 'advisor_result',
              text: expect.stringContaining('Deliver design outline first'),
            },
          });
        });

        it('should expose advisor usage iterations in provider metadata', () => {
          expect(result.providerMetadata?.anthropic?.iterations)
            .toMatchInlineSnapshot(`
            [
              {
                "inputTokens": 1051,
                "outputTokens": 35,
                "type": "message",
              },
              {
                "inputTokens": 2728,
                "model": "claude-opus-4-7",
                "outputTokens": 874,
                "type": "advisor_message",
              },
              {
                "inputTokens": 1363,
                "outputTokens": 3165,
                "type": "message",
              },
            ]
          `);
        });
      });

      it('should expose stopReason for plaintext and redacted advisor results', async () => {
        prepareJsonFixtureResponse('anthropic-advisor-stop-reasons');

        const result = await provider('claude-sonnet-4-6').doGenerate({
          prompt: TEST_PROMPT,
          tools: [
            {
              type: 'provider',
              id: 'anthropic.advisor_20260301',
              name: 'advisor',
              args: { model: 'claude-opus-4-7', maxTokens: 2048 },
            },
          ],
        });

        expect(result.content.filter(part => part.type === 'tool-result'))
          .toMatchInlineSnapshot(`
          [
            {
              "result": {
                "stopReason": "max_tokens",
                "text": "Partial plaintext advice.",
                "type": "advisor_result",
              },
              "toolCallId": "srvtoolu_advisor_plaintext",
              "toolName": "advisor",
              "type": "tool-result",
            },
            {
              "result": {
                "encryptedContent": "opaque-encrypted-advice",
                "stopReason": "end_turn",
                "type": "advisor_redacted_result",
              },
              "toolCallId": "srvtoolu_advisor_redacted",
              "toolName": "advisor",
              "type": "tool-result",
            },
          ]
        `);
      });

      it('should emit a tool-call for the advisor server_tool_use so it round-trips on follow-up turns', async () => {
        server.urls['https://api.anthropic.com/v1/messages'].response = {
          type: 'json-value',
          body: {
            type: 'message',
            id: 'msg_advisor',
            model: 'claude-sonnet-4-6',
            role: 'assistant',
            content: [
              {
                type: 'server_tool_use',
                id: 'srvtoolu_advisor_1',
                name: 'advisor',
                input: {},
              },
              {
                type: 'advisor_tool_result',
                tool_use_id: 'srvtoolu_advisor_1',
                content: {
                  type: 'advisor_result',
                  text: 'Outline the design first; pick Submit semantics upfront.',
                },
              },
              {
                type: 'text',
                text: 'Here is the design outline...',
              },
            ],
            stop_reason: 'end_turn',
            usage: { input_tokens: 10, output_tokens: 20 },
          },
        };

        const result = await provider('claude-sonnet-4-6').doGenerate({
          prompt: TEST_PROMPT,
          tools: [
            {
              type: 'provider',
              id: 'anthropic.advisor_20260301',
              name: 'advisor',
              args: { model: 'claude-opus-4-7' },
            },
          ],
        });

        expect(result.content).toMatchInlineSnapshot(`
          [
            {
              "input": "{}",
              "providerExecuted": true,
              "toolCallId": "srvtoolu_advisor_1",
              "toolName": "advisor",
              "type": "tool-call",
            },
            {
              "result": {
                "text": "Outline the design first; pick Submit semantics upfront.",
                "type": "advisor_result",
              },
              "toolCallId": "srvtoolu_advisor_1",
              "toolName": "advisor",
              "type": "tool-result",
            },
            {
              "text": "Here is the design outline...",
              "type": "text",
            },
          ]
        `);
      });
    });

    describe('mcp servers', () => {
      it('should send request body with include and tool', async () => {
        prepareJsonFixtureResponse('anthropic-mcp.1');

        await model.doGenerate({
          prompt: TEST_PROMPT,
          providerOptions: {
            anthropic: {
              mcpServers: [
                {
                  type: 'url',
                  name: 'echo',
                  url: 'https://echo.mcp.inevitable.fyi/mcp',
                },
              ],
            } satisfies AnthropicLanguageModelOptions,
          },
        });

        expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(`
          {
            "max_tokens": 4096,
            "mcp_servers": [
              {
                "name": "echo",
                "type": "url",
                "url": "https://echo.mcp.inevitable.fyi/mcp",
              },
            ],
            "messages": [
              {
                "content": [
                  {
                    "text": "Hello",
                    "type": "text",
                  },
                ],
                "role": "user",
              },
            ],
            "model": "claude-3-haiku-20240307",
          }
        `);

        expect(server.calls[0].requestHeaders).toMatchInlineSnapshot(`
          {
            "anthropic-beta": "mcp-client-2025-04-04",
            "anthropic-version": "2023-06-01",
            "content-type": "application/json",
            "x-api-key": "test-api-key",
          }
        `);
      });

      it('should include mcp tool call and result in content', async () => {
        prepareJsonFixtureResponse('anthropic-mcp.1');

        const result = await model.doGenerate({
          prompt: TEST_PROMPT,
          providerOptions: {
            anthropic: {
              mcpServers: [
                {
                  type: 'url',
                  name: 'echo',
                  url: 'https://echo.mcp.inevitable.fyi/mcp',
                },
              ],
            } satisfies AnthropicLanguageModelOptions,
          },
        });

        expect(result.content).toMatchSnapshot();
      });
    });

    describe('code execution file uploads', () => {
      it('should send container upload content with code execution tool and parse results', async () => {
        prepareJsonFixtureResponse('anthropic-code-execution-file-upload.1');

        const result = await model.doGenerate({
          prompt: [
            {
              role: 'user',
              content: [
                {
                  type: 'text',
                  text: 'Analyze this CSV data.',
                },
                {
                  type: 'file',
                  mediaType: 'text/csv',
                  data: {
                    type: 'reference',
                    reference: { anthropic: 'file-csv-12345' },
                  },
                  providerOptions: {
                    anthropic: {
                      containerUpload: true,
                    },
                  },
                },
              ],
            },
          ],
          tools: [
            {
              type: 'provider',
              id: 'anthropic.code_execution_20250825',
              name: 'code_execution',
              args: {},
            },
          ],
        });

        expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(`
          {
            "max_tokens": 4096,
            "messages": [
              {
                "content": [
                  {
                    "text": "Analyze this CSV data.",
                    "type": "text",
                  },
                  {
                    "file_id": "file-csv-12345",
                    "type": "container_upload",
                  },
                ],
                "role": "user",
              },
            ],
            "model": "claude-3-haiku-20240307",
            "tools": [
              {
                "name": "code_execution",
                "type": "code_execution_20250825",
              },
            ],
          }
        `);

        expect(server.calls[0].requestHeaders).toMatchInlineSnapshot(`
          {
            "anthropic-beta": "files-api-2025-04-14,code-execution-2025-08-25",
            "anthropic-version": "2023-06-01",
            "content-type": "application/json",
            "x-api-key": "test-api-key",
          }
        `);

        expect(result.content).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              type: 'tool-call',
              toolCallId: 'srvtoolu_01Bxt8MXPF5wYdD7KH2HLPzR',
              toolName: 'code_execution',
              input:
                '{"type":"text_editor_code_execution","command":"view","path":"$INPUT_DIR/sample.csv"}',
              providerExecuted: true,
            }),
            expect.objectContaining({
              type: 'tool-result',
              toolCallId: 'srvtoolu_01Bxt8MXPF5wYdD7KH2HLPzR',
              toolName: 'code_execution',
              result: expect.objectContaining({
                type: 'text_editor_code_execution_view_result',
                content: expect.stringContaining(
                  'month,revenue,expenses,profit',
                ),
              }),
            }),
            expect.objectContaining({
              type: 'tool-call',
              toolCallId: 'srvtoolu_0142vFu9QyCKuFZ2X14zqBLR',
              toolName: 'code_execution',
              providerExecuted: true,
            }),
            expect.objectContaining({
              type: 'tool-result',
              toolCallId: 'srvtoolu_0142vFu9QyCKuFZ2X14zqBLR',
              toolName: 'code_execution',
              result: expect.objectContaining({
                type: 'bash_code_execution_result',
                stdout: expect.stringContaining('Total Profit: $35400'),
              }),
            }),
          ]),
        );

        expect(result.providerMetadata?.anthropic?.container).toMatchObject({
          id: 'container_011CbJPykM9av9Vj1cQkVu87',
        });
      });

      it('should send container id for a follow-up code execution turn', async () => {
        prepareJsonFixtureResponse('anthropic-text');

        await model.doGenerate({
          prompt: [
            {
              role: 'user',
              content: [
                {
                  type: 'text',
                  text: 'Use the uploaded CSV from the existing container.',
                },
              ],
            },
          ],
          tools: [
            {
              type: 'provider',
              id: 'anthropic.code_execution_20250825',
              name: 'code_execution',
              args: {},
            },
          ],
          providerOptions: {
            anthropic: {
              container: {
                id: 'container_12345',
              },
            } satisfies AnthropicLanguageModelOptions,
          },
        });

        expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(`
          {
            "container": "container_12345",
            "max_tokens": 4096,
            "messages": [
              {
                "content": [
                  {
                    "text": "Use the uploaded CSV from the existing container.",
                    "type": "text",
                  },
                ],
                "role": "user",
              },
            ],
            "model": "claude-3-haiku-20240307",
            "tools": [
              {
                "name": "code_execution",
                "type": "code_execution_20250825",
              },
            ],
          }
        `);
      });
    });

    describe('agent skills', () => {
      it('should send request body with skills in container', async () => {
        prepareJsonFixtureResponse(
          'anthropic-code-execution-20250825.pptx-skill',
        );

        const result = await model.doGenerate({
          prompt: TEST_PROMPT,
          tools: [
            {
              type: 'provider',
              id: 'anthropic.code_execution_20250825',
              name: 'code_execution',
              args: {},
            },
          ],
          providerOptions: {
            anthropic: {
              container: {
                id: 'test-container-id',
                skills: [
                  {
                    type: 'anthropic',
                    skillId: 'pptx',
                    version: 'latest',
                  },
                  {
                    type: 'custom',
                    providerReference: {
                      anthropic: 'skill_01Xud7kLMsjLfc7Aa6RvigZf',
                    },
                    version: '1.0',
                  },
                ],
              },
            } satisfies AnthropicLanguageModelOptions,
          },
        });

        expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(`
          {
            "container": {
              "id": "test-container-id",
              "skills": [
                {
                  "skill_id": "pptx",
                  "type": "anthropic",
                  "version": "latest",
                },
                {
                  "skill_id": "skill_01Xud7kLMsjLfc7Aa6RvigZf",
                  "type": "custom",
                  "version": "1.0",
                },
              ],
            },
            "max_tokens": 4096,
            "messages": [
              {
                "content": [
                  {
                    "text": "Hello",
                    "type": "text",
                  },
                ],
                "role": "user",
              },
            ],
            "model": "claude-3-haiku-20240307",
            "tools": [
              {
                "name": "code_execution",
                "type": "code_execution_20250825",
              },
            ],
          }
        `);

        expect(result.warnings).toMatchInlineSnapshot(`[]`);
      });

      it('should add a warning when the code execution tool is not present', async () => {
        prepareJsonFixtureResponse(
          'anthropic-code-execution-20250825.pptx-skill',
        );

        const result = await model.doGenerate({
          prompt: TEST_PROMPT,
          providerOptions: {
            anthropic: {
              container: {
                id: 'test-container-id',
                skills: [
                  {
                    type: 'anthropic',
                    skillId: 'pptx',
                    version: 'latest',
                  },
                  {
                    type: 'custom',
                    providerReference: {
                      anthropic: 'skill_01Xud7kLMsjLfc7Aa6RvigZf',
                    },
                    version: '1.0',
                  },
                ],
              },
            } satisfies AnthropicLanguageModelOptions,
          },
        });

        expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(`
          {
            "container": {
              "id": "test-container-id",
              "skills": [
                {
                  "skill_id": "pptx",
                  "type": "anthropic",
                  "version": "latest",
                },
                {
                  "skill_id": "skill_01Xud7kLMsjLfc7Aa6RvigZf",
                  "type": "custom",
                  "version": "1.0",
                },
              ],
            },
            "max_tokens": 4096,
            "messages": [
              {
                "content": [
                  {
                    "text": "Hello",
                    "type": "text",
                  },
                ],
                "role": "user",
              },
            ],
            "model": "claude-3-haiku-20240307",
          }
        `);

        expect(result.warnings).toMatchInlineSnapshot(`
          [
            {
              "message": "code execution tool is required when using skills",
              "type": "other",
            },
          ]
        `);
      });

      it('should include beta headers when skills are configured', async () => {
        prepareJsonFixtureResponse(
          'anthropic-code-execution-20250825.pptx-skill',
        );

        await model.doGenerate({
          prompt: TEST_PROMPT,
          tools: [
            {
              type: 'provider',
              id: 'anthropic.code_execution_20250825',
              name: 'code_execution',
              args: {},
            },
          ],
          providerOptions: {
            anthropic: {
              container: {
                skills: [
                  {
                    type: 'anthropic',
                    skillId: 'pptx',
                    version: 'latest',
                  },
                ],
              },
            } satisfies AnthropicLanguageModelOptions,
          },
        });

        expect(server.calls[0].requestHeaders).toMatchInlineSnapshot(`
          {
            "anthropic-beta": "code-execution-2025-08-25,skills-2025-10-02,files-api-2025-04-14",
            "anthropic-version": "2023-06-01",
            "content-type": "application/json",
            "x-api-key": "test-api-key",
          }
        `);
      });

      it('should expose container information as provider metadata', async () => {
        prepareJsonFixtureResponse(
          'anthropic-code-execution-20250825.pptx-skill',
        );

        const result = await model.doGenerate({
          prompt: TEST_PROMPT,
          tools: [
            {
              type: 'provider',
              id: 'anthropic.code_execution_20250825',
              name: 'code_execution',
              args: {},
            },
          ],
          providerOptions: {
            anthropic: {
              container: {
                skills: [
                  {
                    type: 'anthropic',
                    skillId: 'pptx',
                    version: 'latest',
                  },
                ],
              },
            } satisfies AnthropicLanguageModelOptions,
          },
        });

        expect(result.providerMetadata).toMatchSnapshot();
      });

      it('should resolve custom skill provider references at the Anthropic boundary', async () => {
        prepareJsonFixtureResponse(
          'anthropic-code-execution-20250825.pptx-skill',
        );

        await model.doGenerate({
          prompt: TEST_PROMPT,
          tools: [
            {
              type: 'provider',
              id: 'anthropic.code_execution_20250825',
              name: 'code_execution',
              args: {},
            },
          ],
          providerOptions: {
            anthropic: {
              container: {
                skills: [
                  {
                    type: 'custom',
                    providerReference: {
                      anthropic: 'skill_01Xud7kLMsjLfc7Aa6RvigZf',
                    },
                  },
                ],
              },
            } satisfies AnthropicLanguageModelOptions,
          },
        });

        expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(`
          {
            "container": {
              "skills": [
                {
                  "skill_id": "skill_01Xud7kLMsjLfc7Aa6RvigZf",
                  "type": "custom",
                },
              ],
            },
            "max_tokens": 4096,
            "messages": [
              {
                "content": [
                  {
                    "text": "Hello",
                    "type": "text",
                  },
                ],
                "role": "user",
              },
            ],
            "model": "claude-3-haiku-20240307",
            "tools": [
              {
                "name": "code_execution",
                "type": "code_execution_20250825",
              },
            ],
          }
        `);
      });

      it('should throw when a custom skill provider reference does not include anthropic', async () => {
        const anthropicOptions = {
          container: {
            skills: [
              {
                type: 'custom',
                providerReference: {
                  openai: 'skill_abc',
                },
              },
            ],
          },
        } satisfies AnthropicLanguageModelOptions;

        await expect(
          model.doGenerate({
            prompt: TEST_PROMPT,
            providerOptions: {
              anthropic: anthropicOptions,
            },
          }),
        ).rejects.toThrow(NoSuchProviderReferenceError);
      });
    });

    describe('memory 20250818', () => {
      it('should send request body with include and tool', async () => {
        prepareJsonFixtureResponse('anthropic-memory-20250818.1');

        await model.doGenerate({
          prompt: TEST_PROMPT,
          tools: [
            {
              type: 'provider',
              id: 'anthropic.memory_20250818',
              name: 'memory',
              args: {},
            },
          ],
        });

        expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(`
          {
            "max_tokens": 4096,
            "messages": [
              {
                "content": [
                  {
                    "text": "Hello",
                    "type": "text",
                  },
                ],
                "role": "user",
              },
            ],
            "model": "claude-3-haiku-20240307",
            "tools": [
              {
                "name": "memory",
                "type": "memory_20250818",
              },
            ],
          }
        `);

        expect(server.calls[0].requestHeaders).toMatchInlineSnapshot(`
          {
            "anthropic-beta": "context-management-2025-06-27",
            "anthropic-version": "2023-06-01",
            "content-type": "application/json",
            "x-api-key": "test-api-key",
          }
        `);
      });

      it('should include memory tool call and result in content', async () => {
        prepareJsonFixtureResponse('anthropic-memory-20250818.1');

        const result = await model.doGenerate({
          prompt: TEST_PROMPT,
          tools: [
            {
              type: 'provider',
              id: 'anthropic.memory_20250818',
              name: 'memory',
              args: {},
            },
          ],
        });

        expect(result.content).toMatchSnapshot();
      });
    });

    describe('code execution 20250825', () => {
      it('should send request body with include and tool', async () => {
        prepareJsonFixtureResponse('anthropic-code-execution-20250825.1');

        await model.doGenerate({
          prompt: TEST_PROMPT,
          tools: [
            {
              type: 'provider',
              id: 'anthropic.code_execution_20250825',
              name: 'code_execution',
              args: {},
            },
          ],
        });

        expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(`
          {
            "max_tokens": 4096,
            "messages": [
              {
                "content": [
                  {
                    "text": "Hello",
                    "type": "text",
                  },
                ],
                "role": "user",
              },
            ],
            "model": "claude-3-haiku-20240307",
            "tools": [
              {
                "name": "code_execution",
                "type": "code_execution_20250825",
              },
            ],
          }
        `);

        expect(server.calls[0].requestHeaders).toMatchInlineSnapshot(`
          {
            "anthropic-beta": "code-execution-2025-08-25",
            "anthropic-version": "2023-06-01",
            "content-type": "application/json",
            "x-api-key": "test-api-key",
          }
        `);
      });

      it('should include code execution tool call and result in content', async () => {
        prepareJsonFixtureResponse('anthropic-code-execution-20250825.1');

        const result = await model.doGenerate({
          prompt: TEST_PROMPT,
          tools: [
            {
              type: 'provider',
              id: 'anthropic.code_execution_20250825',
              name: 'code_execution',
              args: {},
            },
          ],
        });

        expect(result.content).toMatchSnapshot();
      });

      it('should expose container information as provider metadata', async () => {
        prepareJsonFixtureResponse('anthropic-code-execution-20250825.1');

        const result = await model.doGenerate({
          prompt: TEST_PROMPT,
          tools: [
            {
              type: 'provider',
              id: 'anthropic.code_execution_20250825',
              name: 'code_execution',
              args: {},
            },
          ],
        });

        expect(result.providerMetadata).toMatchSnapshot();
      });

      it('should include file id list in code execution tool generate call result.', async () => {
        prepareJsonFixtureResponse('anthropic-code-execution-20250825.2');

        const result = await model.doGenerate({
          prompt: TEST_PROMPT,
          tools: [
            {
              type: 'provider',
              id: 'anthropic.code_execution_20250825',
              name: 'code_execution',
              args: {},
            },
          ],
        });

        expect(result).toMatchSnapshot();
      });
    });

    describe('code execution 20260120', () => {
      it('should send request body with tool and no beta header', async () => {
        prepareJsonFixtureResponse('anthropic-code-execution-20250825.1');

        await model.doGenerate({
          prompt: TEST_PROMPT,
          tools: [
            {
              type: 'provider',
              id: 'anthropic.code_execution_20260120',
              name: 'code_execution',
              args: {},
            },
          ],
        });

        expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(`
          {
            "max_tokens": 4096,
            "messages": [
              {
                "content": [
                  {
                    "text": "Hello",
                    "type": "text",
                  },
                ],
                "role": "user",
              },
            ],
            "model": "claude-3-haiku-20240307",
            "tools": [
              {
                "name": "code_execution",
                "type": "code_execution_20260120",
              },
            ],
          }
        `);

        expect(server.calls[0].requestHeaders).toMatchInlineSnapshot(`
          {
            "anthropic-version": "2023-06-01",
            "content-type": "application/json",
            "x-api-key": "test-api-key",
          }
        `);
      });

      it('should include code execution tool call and result in content', async () => {
        prepareJsonFixtureResponse('anthropic-code-execution-20250825.1');

        const result = await model.doGenerate({
          prompt: TEST_PROMPT,
          tools: [
            {
              type: 'provider',
              id: 'anthropic.code_execution_20260120',
              name: 'code_execution',
              args: {},
            },
          ],
        });

        expect(result.content).toMatchSnapshot();
      });
    });

    describe('code execution 20250522', () => {
      const TEST_PROMPT = [
        {
          role: 'user' as const,
          content: [
            {
              type: 'text' as const,
              text: 'Write a Python function to calculate factorial',
            },
          ],
        },
      ];

      it('should enable server-side code execution when using anthropic.tools.codeExecution_20250522', async () => {
        server.urls['https://api.anthropic.com/v1/messages'].response = {
          type: 'json-value',
          body: {
            type: 'message',
            id: 'msg_test',
            content: [
              {
                type: 'text',
                text: 'Here is a Python function to calculate factorial',
              },
            ],
            stop_reason: 'end_turn',
            usage: { input_tokens: 10, output_tokens: 20 },
          },
        };

        await model.doGenerate({
          prompt: TEST_PROMPT,
          tools: [
            {
              type: 'provider',
              id: 'anthropic.code_execution_20250522',
              name: 'code_execution',
              args: {},
            },
          ],
        });

        expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(`
          {
            "max_tokens": 4096,
            "messages": [
              {
                "content": [
                  {
                    "text": "Write a Python function to calculate factorial",
                    "type": "text",
                  },
                ],
                "role": "user",
              },
            ],
            "model": "claude-3-haiku-20240307",
            "tools": [
              {
                "name": "code_execution",
                "type": "code_execution_20250522",
              },
            ],
          }
        `);

        expect(server.calls[0].requestHeaders).toMatchInlineSnapshot(`
          {
            "anthropic-beta": "code-execution-2025-05-22",
            "anthropic-version": "2023-06-01",
            "content-type": "application/json",
            "x-api-key": "test-api-key",
          }
        `);
      });

      it('should handle server-side code execution results', async () => {
        server.urls['https://api.anthropic.com/v1/messages'].response = {
          type: 'json-value',
          body: {
            type: 'message',
            id: 'msg_test',
            content: [
              {
                type: 'server_tool_use',
                id: 'tool_1',
                name: 'code_execution',
                input: { code: 'print("Hello, World!")' },
              },
              {
                type: 'code_execution_tool_result',
                tool_use_id: 'tool_1',
                content: {
                  type: 'code_execution_result',
                  stdout: 'Hello, World!\n',
                  stderr: '',
                  return_code: 0,
                },
              },
              {
                type: 'text',
                text: 'The code executed successfully with output: Hello, World!',
              },
            ],
            stop_reason: 'end_turn',
            usage: {
              input_tokens: 15,
              output_tokens: 25,
              server_tool_use: { code_execution_requests: 1 },
            },
          },
        };

        const result = await model.doGenerate({
          prompt: TEST_PROMPT,
          tools: [
            {
              type: 'provider',
              id: 'anthropic.code_execution_20250522',
              name: 'code_execution',
              args: {},
            },
          ],
        });

        expect(result.content).toMatchInlineSnapshot(`
          [
            {
              "input": "{"type":"programmatic-tool-call","code":"print(\\"Hello, World!\\")"}",
              "providerExecuted": true,
              "toolCallId": "tool_1",
              "toolName": "code_execution",
              "type": "tool-call",
            },
            {
              "result": {
                "content": [],
                "return_code": 0,
                "stderr": "",
                "stdout": "Hello, World!
          ",
                "type": "code_execution_result",
              },
              "toolCallId": "tool_1",
              "toolName": "code_execution",
              "type": "tool-result",
            },
            {
              "text": "The code executed successfully with output: Hello, World!",
              "type": "text",
            },
          ]
        `);
      });

      it('should handle server-side code execution errors', async () => {
        server.urls['https://api.anthropic.com/v1/messages'].response = {
          type: 'json-value',
          body: {
            type: 'message',
            id: 'msg_test',
            content: [
              {
                type: 'code_execution_tool_result',
                tool_use_id: 'tool_1',
                content: {
                  type: 'code_execution_tool_result_error',
                  error_code: 'unavailable',
                },
              },
              {
                type: 'text',
                text: 'The code execution service is currently unavailable.',
              },
            ],
            stop_reason: 'end_turn',
            usage: { input_tokens: 10, output_tokens: 20 },
          },
        };

        const result = await model.doGenerate({
          prompt: TEST_PROMPT,
          tools: [
            {
              type: 'provider',
              id: 'anthropic.code_execution_20250522',
              name: 'code_execution',
              args: {},
            },
          ],
        });

        expect(result.content).toMatchInlineSnapshot(`
          [
            {
              "isError": true,
              "result": {
                "errorCode": "unavailable",
                "type": "code_execution_tool_result_error",
              },
              "toolCallId": "tool_1",
              "toolName": "code_execution",
              "type": "tool-result",
            },
            {
              "text": "The code execution service is currently unavailable.",
              "type": "text",
            },
          ]
        `);
      });

      it('should work alongside regular client-side tools', async () => {
        server.urls['https://api.anthropic.com/v1/messages'].response = {
          type: 'json-value',
          body: {
            type: 'message',
            id: 'msg_test',
            content: [
              { type: 'text', text: 'I can execute code and calculate.' },
            ],
            stop_reason: 'end_turn',
            usage: { input_tokens: 10, output_tokens: 20 },
          },
        };

        await model.doGenerate({
          prompt: TEST_PROMPT,
          tools: [
            {
              type: 'function',
              name: 'calculator',
              description: 'Calculate math expressions',
              inputSchema: { type: 'object', properties: {} },
            },
            {
              type: 'provider',
              id: 'anthropic.code_execution_20250522',
              name: 'code_execution',
              args: {},
            },
          ],
        });

        expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(`
          {
            "max_tokens": 4096,
            "messages": [
              {
                "content": [
                  {
                    "text": "Write a Python function to calculate factorial",
                    "type": "text",
                  },
                ],
                "role": "user",
              },
            ],
            "model": "claude-3-haiku-20240307",
            "tools": [
              {
                "description": "Calculate math expressions",
                "input_schema": {
                  "properties": {},
                  "type": "object",
                },
                "name": "calculator",
              },
              {
                "name": "code_execution",
                "type": "code_execution_20250522",
              },
            ],
          }
        `);

        expect(server.calls[0].requestHeaders).toMatchInlineSnapshot(`
          {
            "anthropic-beta": "code-execution-2025-05-22",
            "anthropic-version": "2023-06-01",
            "content-type": "application/json",
            "x-api-key": "test-api-key",
          }
        `);
      });
    });

    it('should throw an api error when the server is returning a 529 overloaded error', async () => {
      server.urls['https://api.anthropic.com/v1/messages'].response = {
        type: 'error',
        status: 529,
        body: '{"type":"error","error":{"details":null,"type":"overloaded_error","message":"Overloaded"}}',
      };

      try {
        await model.doGenerate({ prompt: TEST_PROMPT });
        expect.fail('Expected an error to be thrown');
      } catch (error) {
        expect(error).toBeInstanceOf(APICallError);
        const apiCallError = error as APICallError;
        expect(apiCallError.message).toBe('Overloaded');
        expect(apiCallError.url).toBe('https://api.anthropic.com/v1/messages');
        expect(apiCallError.statusCode).toBe(529);
        expect(apiCallError.responseBody).toBe(
          '{"type":"error","error":{"details":null,"type":"overloaded_error","message":"Overloaded"}}',
        );
        expect(apiCallError.isRetryable).toBe(true);
      }
    });

    describe('temperature clamping', () => {
      it('should clamp temperature above 1 to 1 and add warning', async () => {
        prepareJsonFixtureResponse('anthropic-text');

        const result = await model.doGenerate({
          prompt: TEST_PROMPT,
          temperature: 1.5,
        });

        const requestBody = await server.calls[0].requestBodyJson;

        expect(requestBody.temperature).toBe(1);
        expect(result.warnings).toMatchInlineSnapshot(`
          [
            {
              "details": "1.5 exceeds anthropic maximum of 1.0. clamped to 1.0",
              "feature": "temperature",
              "type": "unsupported",
            },
          ]
        `);
      });

      it('should clamp temperature below 0 to 0 and add warning', async () => {
        prepareJsonFixtureResponse('anthropic-text');

        const result = await model.doGenerate({
          prompt: TEST_PROMPT,
          temperature: -0.5,
        });

        const requestBody = await server.calls[0].requestBodyJson;

        expect(requestBody.temperature).toBe(0);
        expect(result.warnings).toMatchInlineSnapshot(`
          [
            {
              "details": "-0.5 is below anthropic minimum of 0. clamped to 0",
              "feature": "temperature",
              "type": "unsupported",
            },
          ]
        `);
      });

      it('should not clamp valid temperature between 0 and 1', async () => {
        prepareJsonFixtureResponse('anthropic-text');

        const result = await model.doGenerate({
          prompt: TEST_PROMPT,
          temperature: 0.7,
        });

        const requestBody = await server.calls[0].requestBodyJson;

        expect(requestBody.temperature).toBe(0.7);
        expect(result.warnings).toMatchInlineSnapshot(`[]`);
      });
    });

    it('should set effort', async () => {
      prepareJsonFixtureResponse('anthropic-text');

      const result = await model.doGenerate({
        prompt: TEST_PROMPT,
        providerOptions: {
          anthropic: {
            effort: 'medium',
          } satisfies AnthropicLanguageModelOptions,
        },
      });

      expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(`
        {
          "max_tokens": 4096,
          "messages": [
            {
              "content": [
                {
                  "text": "Hello",
                  "type": "text",
                },
              ],
              "role": "user",
            },
          ],
          "model": "claude-3-haiku-20240307",
          "output_config": {
            "effort": "medium",
          },
        }
      `);
      expect(await server.calls[0].requestHeaders).toMatchInlineSnapshot(`
        {
          "anthropic-version": "2023-06-01",
          "content-type": "application/json",
          "x-api-key": "test-api-key",
        }
      `);

      expect(result.warnings).toStrictEqual([]);
    });

    it('should set speed and fast-mode beta header', async () => {
      prepareJsonFixtureResponse('anthropic-text');

      const result = await model.doGenerate({
        prompt: TEST_PROMPT,
        providerOptions: {
          anthropic: {
            speed: 'fast',
          } satisfies AnthropicLanguageModelOptions,
        },
      });

      expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(`
        {
          "max_tokens": 4096,
          "messages": [
            {
              "content": [
                {
                  "text": "Hello",
                  "type": "text",
                },
              ],
              "role": "user",
            },
          ],
          "model": "claude-3-haiku-20240307",
          "speed": "fast",
        }
      `);
      expect(await server.calls[0].requestHeaders).toMatchInlineSnapshot(`
        {
          "anthropic-beta": "fast-mode-2026-02-01",
          "anthropic-version": "2023-06-01",
          "content-type": "application/json",
          "x-api-key": "test-api-key",
        }
      `);

      expect(result.warnings).toStrictEqual([]);
    });

    it('should set speed=standard without fast-mode beta header', async () => {
      prepareJsonFixtureResponse('anthropic-text');

      const result = await model.doGenerate({
        prompt: TEST_PROMPT,
        providerOptions: {
          anthropic: {
            speed: 'standard',
          } satisfies AnthropicLanguageModelOptions,
        },
      });

      expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(`
        {
          "max_tokens": 4096,
          "messages": [
            {
              "content": [
                {
                  "text": "Hello",
                  "type": "text",
                },
              ],
              "role": "user",
            },
          ],
          "model": "claude-3-haiku-20240307",
          "speed": "standard",
        }
      `);
      expect(await server.calls[0].requestHeaders).toMatchInlineSnapshot(`
        {
          "anthropic-version": "2023-06-01",
          "content-type": "application/json",
          "x-api-key": "test-api-key",
        }
      `);

      expect(result.warnings).toStrictEqual([]);
    });

    it('should set inference_geo in request body', async () => {
      prepareJsonFixtureResponse('anthropic-text');

      const result = await model.doGenerate({
        prompt: TEST_PROMPT,
        providerOptions: {
          anthropic: {
            inferenceGeo: 'us',
          } satisfies AnthropicLanguageModelOptions,
        },
      });

      expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(`
        {
          "inference_geo": "us",
          "max_tokens": 4096,
          "messages": [
            {
              "content": [
                {
                  "text": "Hello",
                  "type": "text",
                },
              ],
              "role": "user",
            },
          ],
          "model": "claude-3-haiku-20240307",
        }
      `);
      expect(await server.calls[0].requestHeaders).toMatchInlineSnapshot(`
        {
          "anthropic-version": "2023-06-01",
          "content-type": "application/json",
          "x-api-key": "test-api-key",
        }
      `);

      expect(result.warnings).toStrictEqual([]);
    });

    it('should pass cache_control to request body', async () => {
      prepareJsonFixtureResponse('anthropic-text');

      const result = await model.doGenerate({
        prompt: TEST_PROMPT,
        providerOptions: {
          anthropic: {
            cacheControl: { type: 'ephemeral' },
          } satisfies AnthropicLanguageModelOptions,
        },
      });

      expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(`
        {
          "cache_control": {
            "type": "ephemeral",
          },
          "max_tokens": 4096,
          "messages": [
            {
              "content": [
                {
                  "text": "Hello",
                  "type": "text",
                },
              ],
              "role": "user",
            },
          ],
          "model": "claude-3-haiku-20240307",
        }
      `);

      expect(result.warnings).toStrictEqual([]);
    });

    it('should pass cache_control with ttl to request body', async () => {
      prepareJsonFixtureResponse('anthropic-text');

      const result = await model.doGenerate({
        prompt: TEST_PROMPT,
        providerOptions: {
          anthropic: {
            cacheControl: { type: 'ephemeral', ttl: '1h' },
          } satisfies AnthropicLanguageModelOptions,
        },
      });

      expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(`
        {
          "cache_control": {
            "ttl": "1h",
            "type": "ephemeral",
          },
          "max_tokens": 4096,
          "messages": [
            {
              "content": [
                {
                  "text": "Hello",
                  "type": "text",
                },
              ],
              "role": "user",
            },
          ],
          "model": "claude-3-haiku-20240307",
        }
      `);

      expect(result.warnings).toStrictEqual([]);
    });

    it('should pass metadata with user_id to request body', async () => {
      prepareJsonFixtureResponse('anthropic-text');

      const result = await model.doGenerate({
        prompt: TEST_PROMPT,
        providerOptions: {
          anthropic: {
            metadata: { userId: 'test-user-id' },
          } satisfies AnthropicLanguageModelOptions,
        },
      });

      expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(`
        {
          "max_tokens": 4096,
          "messages": [
            {
              "content": [
                {
                  "text": "Hello",
                  "type": "text",
                },
              ],
              "role": "user",
            },
          ],
          "metadata": {
            "user_id": "test-user-id",
          },
          "model": "claude-3-haiku-20240307",
        }
      `);

      expect(result.warnings).toStrictEqual([]);
    });

    describe('context management', () => {
      it('should send context_management in request body', async () => {
        prepareJsonFixtureResponse('anthropic-text');

        await model.doGenerate({
          prompt: TEST_PROMPT,
          providerOptions: {
            anthropic: {
              contextManagement: {
                edits: [{ type: 'clear_tool_uses_20250919' }],
              },
            },
          },
        });

        expect(await server.calls[0].requestBodyJson).toMatchObject({
          context_management: {
            edits: [{ type: 'clear_tool_uses_20250919' }],
          },
        });
      });

      it('should add context-management beta header', async () => {
        prepareJsonFixtureResponse('anthropic-text');

        await model.doGenerate({
          prompt: TEST_PROMPT,
          providerOptions: {
            anthropic: {
              contextManagement: {
                edits: [{ type: 'clear_tool_uses_20250919' }],
              },
            },
          },
        });

        expect(server.calls[0].requestHeaders['anthropic-beta']).toContain(
          'context-management-2025-06-27',
        );
      });

      it('should parse context_management from response', async () => {
        server.urls['https://api.anthropic.com/v1/messages'].response = {
          type: 'json-value',
          body: {
            id: 'msg_123',
            type: 'message',
            role: 'assistant',
            content: [{ type: 'text', text: 'Hello' }],
            model: 'claude-3-haiku-20240307',
            stop_reason: 'end_turn',
            stop_sequence: null,
            usage: { input_tokens: 100, output_tokens: 50 },
            context_management: {
              applied_edits: [
                {
                  type: 'clear_tool_uses_20250919',
                  cleared_tool_uses: 5,
                  cleared_input_tokens: 10000,
                },
              ],
            },
          },
        };

        const result = await model.doGenerate({
          prompt: TEST_PROMPT,
        });

        expect(result.providerMetadata?.anthropic?.contextManagement).toEqual({
          appliedEdits: [
            {
              type: 'clear_tool_uses_20250919',
              clearedToolUses: 5,
              clearedInputTokens: 10000,
            },
          ],
        });
      });

      it('should map clear_tool_uses_20250919 with all options to request body', async () => {
        prepareJsonFixtureResponse('anthropic-text');

        await model.doGenerate({
          prompt: TEST_PROMPT,
          providerOptions: {
            anthropic: {
              contextManagement: {
                edits: [
                  {
                    type: 'clear_tool_uses_20250919',
                    trigger: { type: 'input_tokens', value: 50000 },
                    keep: { type: 'tool_uses', value: 5 },
                    clearAtLeast: { type: 'input_tokens', value: 10000 },
                    clearToolInputs: true,
                    excludeTools: ['important_tool'],
                  },
                ],
              },
            },
          },
        });

        expect(await server.calls[0].requestBodyJson).toMatchObject({
          context_management: {
            edits: [
              {
                type: 'clear_tool_uses_20250919',
                trigger: { type: 'input_tokens', value: 50000 },
                keep: { type: 'tool_uses', value: 5 },
                clear_at_least: { type: 'input_tokens', value: 10000 },
                clear_tool_inputs: true,
                exclude_tools: ['important_tool'],
              },
            ],
          },
        });
      });

      it('should map clear_thinking_20251015 with keep option to request body', async () => {
        prepareJsonFixtureResponse('anthropic-text');

        await model.doGenerate({
          prompt: TEST_PROMPT,
          providerOptions: {
            anthropic: {
              contextManagement: {
                edits: [
                  {
                    type: 'clear_thinking_20251015',
                    keep: { type: 'thinking_turns', value: 3 },
                  },
                ],
              },
            },
          },
        });

        expect(await server.calls[0].requestBodyJson).toMatchObject({
          context_management: {
            edits: [
              {
                type: 'clear_thinking_20251015',
                keep: { type: 'thinking_turns', value: 3 },
              },
            ],
          },
        });
      });

      it('should map multiple context management edits to request body', async () => {
        prepareJsonFixtureResponse('anthropic-text');

        await model.doGenerate({
          prompt: TEST_PROMPT,
          providerOptions: {
            anthropic: {
              contextManagement: {
                edits: [
                  { type: 'clear_tool_uses_20250919' },
                  { type: 'clear_thinking_20251015' },
                ],
              },
            },
          },
        });

        expect(await server.calls[0].requestBodyJson).toMatchObject({
          context_management: {
            edits: [
              { type: 'clear_tool_uses_20250919' },
              { type: 'clear_thinking_20251015' },
            ],
          },
        });
      });

      it('should map compact_20260112 to request body', async () => {
        prepareJsonFixtureResponse('anthropic-text');

        await model.doGenerate({
          prompt: TEST_PROMPT,
          providerOptions: {
            anthropic: {
              contextManagement: {
                edits: [
                  {
                    type: 'compact_20260112',
                    trigger: { type: 'input_tokens', value: 50000 },
                  },
                ],
              },
            },
          },
        });

        expect(await server.calls[0].requestBodyJson).toMatchObject({
          context_management: {
            edits: [
              {
                type: 'compact_20260112',
                trigger: { type: 'input_tokens', value: 50000 },
              },
            ],
          },
        });
      });

      it('should map compact_20260112 with all options to request body', async () => {
        prepareJsonFixtureResponse('anthropic-text');

        await model.doGenerate({
          prompt: TEST_PROMPT,
          providerOptions: {
            anthropic: {
              contextManagement: {
                edits: [
                  {
                    type: 'compact_20260112',
                    trigger: { type: 'input_tokens', value: 50000 },
                    pauseAfterCompaction: true,
                    instructions: 'Summarize the conversation concisely.',
                  },
                ],
              },
            },
          },
        });

        expect(await server.calls[0].requestBodyJson).toMatchObject({
          context_management: {
            edits: [
              {
                type: 'compact_20260112',
                trigger: { type: 'input_tokens', value: 50000 },
                pause_after_compaction: true,
                instructions: 'Summarize the conversation concisely.',
              },
            ],
          },
        });
      });

      it('should add compact beta header when using compact edit', async () => {
        prepareJsonFixtureResponse('anthropic-text');

        await model.doGenerate({
          prompt: TEST_PROMPT,
          providerOptions: {
            anthropic: {
              contextManagement: {
                edits: [{ type: 'compact_20260112' }],
              },
            },
          },
        });

        expect(server.calls[0].requestHeaders['anthropic-beta']).toContain(
          'compact-2026-01-12',
        );
        expect(server.calls[0].requestHeaders['anthropic-beta']).toContain(
          'context-management-2025-06-27',
        );
      });

      it('should parse compaction response with iterations and compaction content', async () => {
        prepareJsonFixtureResponse('anthropic-compaction.1');

        const result = await model.doGenerate({
          prompt: TEST_PROMPT,
        });

        expect(result.content).toEqual([
          {
            type: 'text',
            text: expect.stringContaining('## Summary of Conversation'),
            providerMetadata: {
              anthropic: {
                type: 'compaction',
              },
            },
          },
          {
            type: 'text',
            text: expect.stringContaining(
              'Based on our conversation history, you had asked me',
            ),
          },
        ]);

        expect(result.providerMetadata?.anthropic?.iterations).toEqual([
          {
            type: 'compaction',
            inputTokens: 60385,
            outputTokens: 592,
          },
          {
            type: 'message',
            inputTokens: 682,
            outputTokens: 1320,
          },
        ]);

        expect(result.usage).toMatchObject({
          inputTokens: {
            total: 60385 + 682,
          },
          outputTokens: {
            total: 592 + 1320,
          },
        });
      });

      it.each([
        ['empty', ''],
        ['null', null],
      ])(
        'should omit compaction response with %s content',
        async (_, content) => {
          server.urls['https://api.anthropic.com/v1/messages'].response = {
            type: 'json-value',
            body: {
              id: 'msg_123',
              type: 'message',
              role: 'assistant',
              content: [
                { type: 'compaction', content },
                { type: 'text', text: 'Hello' },
              ],
              model: 'claude-3-haiku-20240307',
              stop_reason: 'end_turn',
              stop_sequence: null,
              usage: { input_tokens: 100, output_tokens: 50 },
            },
          };

          const result = await model.doGenerate({
            prompt: TEST_PROMPT,
          });

          expect(result.content).toEqual([{ type: 'text', text: 'Hello' }]);
        },
      );

      it('should parse context_management with compact_20260112 from response', async () => {
        server.urls['https://api.anthropic.com/v1/messages'].response = {
          type: 'json-value',
          body: {
            id: 'msg_123',
            type: 'message',
            role: 'assistant',
            content: [{ type: 'text', text: 'Hello' }],
            model: 'claude-3-haiku-20240307',
            stop_reason: 'end_turn',
            stop_sequence: null,
            usage: { input_tokens: 100, output_tokens: 50 },
            context_management: {
              applied_edits: [
                {
                  type: 'compact_20260112',
                },
              ],
            },
          },
        };

        const result = await model.doGenerate({
          prompt: TEST_PROMPT,
        });

        expect(result.providerMetadata?.anthropic?.contextManagement).toEqual({
          appliedEdits: [
            {
              type: 'compact_20260112',
            },
          ],
        });
      });

      it('should parse clear_tool_uses response with context_management', async () => {
        prepareJsonFixtureResponse('anthropic-clear-tool-uses.1');

        const result = await model.doGenerate({
          prompt: TEST_PROMPT,
        });

        expect(result.content).toEqual([
          {
            type: 'text',
            text: expect.stringContaining(
              "Here's a comparison of the weather in both cities",
            ),
          },
        ]);

        expect(result.providerMetadata?.anthropic?.contextManagement).toEqual({
          appliedEdits: [],
        });

        expect(result.usage).toMatchInlineSnapshot(
          {
            inputTokens: { total: 859 },
            outputTokens: { total: 132 },
          },
          `
          {
            "inputTokens": {
              "cacheRead": 0,
              "cacheWrite": 0,
              "noCache": 859,
              "total": 859,
            },
            "outputTokens": {
              "reasoning": undefined,
              "text": undefined,
              "total": 132,
            },
            "raw": {
              "cache_creation": {
                "ephemeral_1h_input_tokens": 0,
                "ephemeral_5m_input_tokens": 0,
              },
              "cache_creation_input_tokens": 0,
              "cache_read_input_tokens": 0,
              "inference_geo": "not_available",
              "input_tokens": 859,
              "output_tokens": 132,
              "service_tier": "standard",
            },
          }
        `,
        );
      });

      it('should parse clear_thinking response with thinking and context_management', async () => {
        prepareJsonFixtureResponse('anthropic-clear-thinking.1');

        const result = await model.doGenerate({
          prompt: TEST_PROMPT,
        });

        expect(result.content).toEqual([
          {
            type: 'reasoning',
            text: '925 divided by 5 = 185',
            providerMetadata: {
              anthropic: {
                signature: expect.any(String),
              },
            },
          },
          {
            type: 'text',
            text: '925 ÷ 5 = 185',
          },
        ]);

        expect(result.providerMetadata?.anthropic?.contextManagement).toEqual({
          appliedEdits: [],
        });

        expect(result.usage).toMatchInlineSnapshot(
          {
            inputTokens: { total: 69 },
            outputTokens: { total: 33 },
          },
          `
          {
            "inputTokens": {
              "cacheRead": 0,
              "cacheWrite": 0,
              "noCache": 69,
              "total": 69,
            },
            "outputTokens": {
              "reasoning": undefined,
              "text": undefined,
              "total": 33,
            },
            "raw": {
              "cache_creation": {
                "ephemeral_1h_input_tokens": 0,
                "ephemeral_5m_input_tokens": 0,
              },
              "cache_creation_input_tokens": 0,
              "cache_read_input_tokens": 0,
              "inference_geo": "not_available",
              "input_tokens": 69,
              "output_tokens": 33,
              "service_tier": "standard",
            },
          }
        `,
        );
      });

      it('should parse combined clear_thinking and clear_tool_uses response', async () => {
        prepareJsonFixtureResponse('anthropic-combined-context-editing.1');

        const result = await model.doGenerate({
          prompt: TEST_PROMPT,
          providerOptions: {
            anthropic: {
              thinking: { type: 'enabled', budgetTokens: 5000 },
              contextManagement: {
                edits: [
                  {
                    type: 'clear_thinking_20251015',
                    keep: { type: 'thinking_turns', value: 1 },
                  },
                  {
                    type: 'clear_tool_uses_20250919',
                    trigger: { type: 'tool_uses', value: 4 },
                    keep: { type: 'tool_uses', value: 1 },
                  },
                ],
              },
            },
          },
        });

        expect(result.content).toEqual([
          {
            type: 'reasoning',
            text: expect.stringContaining('25 * 37'),
            providerMetadata: {
              anthropic: {
                signature: expect.any(String),
              },
            },
          },
          {
            type: 'text',
            text: expect.stringContaining('925'),
          },
        ]);

        expect(result.providerMetadata?.anthropic?.contextManagement).toEqual({
          appliedEdits: [],
        });

        expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(
          {
            context_management: {
              edits: [
                {
                  type: 'clear_thinking_20251015',
                  keep: { type: 'thinking_turns', value: 1 },
                },
                {
                  type: 'clear_tool_uses_20250919',
                  trigger: { type: 'tool_uses', value: 4 },
                  keep: { type: 'tool_uses', value: 1 },
                },
              ],
            },
          },
          `
          {
            "context_management": {
              "edits": [
                {
                  "keep": {
                    "type": "thinking_turns",
                    "value": 1,
                  },
                  "type": "clear_thinking_20251015",
                },
                {
                  "keep": {
                    "type": "tool_uses",
                    "value": 1,
                  },
                  "trigger": {
                    "type": "tool_uses",
                    "value": 4,
                  },
                  "type": "clear_tool_uses_20250919",
                },
              ],
            },
            "max_tokens": 4096,
            "messages": [
              {
                "content": [
                  {
                    "text": "Hello",
                    "type": "text",
                  },
                ],
                "role": "user",
              },
            ],
            "model": "claude-3-haiku-20240307",
            "thinking": {
              "budget_tokens": 5000,
              "type": "enabled",
            },
          }
        `,
        );
      });

      it('should return compaction stop reason as other', async () => {
        server.urls['https://api.anthropic.com/v1/messages'].response = {
          type: 'json-value',
          body: {
            id: 'msg_123',
            type: 'message',
            role: 'assistant',
            content: [{ type: 'compaction', content: 'Compaction summary...' }],
            model: 'claude-3-haiku-20240307',
            stop_reason: 'compaction',
            stop_sequence: null,
            usage: { input_tokens: 100, output_tokens: 50 },
          },
        };

        const result = await model.doGenerate({
          prompt: TEST_PROMPT,
        });

        expect(result.finishReason).toEqual({
          unified: 'other',
          raw: 'compaction',
        });
      });
    });

    describe('on-demand compaction', () => {
      it('should send compaction in the request body and add the beta header', async () => {
        prepareJsonFixtureResponse('anthropic-text');

        await model.doGenerate({
          prompt: TEST_PROMPT,
          providerOptions: {
            anthropic: {
              compaction: {
                type: 'summarize',
                instructions: 'Preserve decisions and unresolved questions.',
              },
            } satisfies AnthropicLanguageModelOptions,
          },
        });

        expect(await server.calls[0].requestBodyJson).toMatchObject({
          compaction: {
            type: 'summarize',
            instructions: 'Preserve decisions and unresolved questions.',
          },
        });
        expect(server.calls[0].requestHeaders['anthropic-beta']).toContain(
          'compact-2026-09-04',
        );
      });

      it('should reject compaction together with context management', async () => {
        await expect(
          model.doGenerate({
            prompt: TEST_PROMPT,
            providerOptions: {
              anthropic: {
                compaction: { type: 'summarize' },
                contextManagement: {
                  edits: [{ type: 'clear_tool_uses_20250919' }],
                },
              } satisfies AnthropicLanguageModelOptions,
            },
          }),
        ).rejects.toMatchObject({
          name: 'AI_InvalidArgumentError',
          argument: 'providerOptions',
          message:
            'Anthropic provider options `compaction` and `contextManagement` cannot be used together.',
        });
        expect(server.calls).toHaveLength(0);
      });

      it('should preserve the signature on compaction responses', async () => {
        server.urls['https://api.anthropic.com/v1/messages'].response = {
          type: 'json-value',
          body: {
            id: 'msg_compaction',
            type: 'message',
            role: 'assistant',
            content: [
              {
                type: 'compaction',
                content: 'Summary of the conversation.',
                signature: 'compaction-signature',
              },
            ],
            model: 'claude-opus-5',
            stop_reason: 'compaction',
            stop_sequence: null,
            usage: {
              input_tokens: 0,
              output_tokens: 0,
              iterations: [
                {
                  type: 'compaction',
                  input_tokens: 120,
                  output_tokens: 30,
                },
              ],
            },
          },
        };

        const result = await model.doGenerate({
          prompt: TEST_PROMPT,
        });

        expect(result.content).toEqual([
          {
            type: 'text',
            text: 'Summary of the conversation.',
            providerMetadata: {
              anthropic: {
                type: 'compaction',
                signature: 'compaction-signature',
              },
            },
          },
        ]);
        expect(result.finishReason).toEqual({
          unified: 'other',
          raw: 'compaction',
        });
      });

      it('should replay signed compaction blocks and add the beta header', async () => {
        prepareJsonFixtureResponse('anthropic-text');

        await model.doGenerate({
          prompt: [
            {
              role: 'assistant',
              content: [
                {
                  type: 'text',
                  text: 'Summary of the conversation.',
                  providerOptions: {
                    anthropic: {
                      type: 'compaction',
                      signature: 'compaction-signature',
                    },
                  },
                },
              ],
            },
            {
              role: 'user',
              content: [{ type: 'text', text: 'Continue the conversation.' }],
            },
          ],
        });

        expect(await server.calls[0].requestBodyJson).toMatchObject({
          messages: [
            {
              role: 'assistant',
              content: [
                {
                  type: 'compaction',
                  content: 'Summary of the conversation.',
                  signature: 'compaction-signature',
                },
              ],
            },
            {
              role: 'user',
              content: [
                {
                  type: 'text',
                  text: 'Continue the conversation.',
                },
              ],
            },
          ],
        });
        expect(server.calls[0].requestHeaders['anthropic-beta']).toContain(
          'compact-2026-09-04',
        );
      });
    });

    describe('safeguards', () => {
      it('should send safeguards in request body and add the beta', async () => {
        prepareJsonFixtureResponse('anthropic-text');

        await model.doGenerate({
          prompt: TEST_PROMPT,
          providerOptions: {
            anthropic: {
              safeguards: [
                {
                  type: 'dangerous_tool_use',
                  classifierContext: { v: 1, permission_mode: 'auto' },
                },
              ],
            },
          },
        });

        expect(await server.calls[0].requestBodyJson).toMatchObject({
          safeguards: [
            {
              type: 'dangerous_tool_use',
              classifier_context: { v: 1, permission_mode: 'auto' },
            },
          ],
        });
        expect(server.calls[0].requestHeaders['anthropic-beta']).toContain(
          'dangerous-tool-use-2026-09-03',
        );
      });

      it('should not send safeguards or the beta when the option is absent', async () => {
        prepareJsonFixtureResponse('anthropic-text');

        await model.doGenerate({ prompt: TEST_PROMPT });

        expect(await server.calls[0].requestBodyJson).not.toHaveProperty(
          'safeguards',
        );
        expect(
          server.calls[0].requestHeaders['anthropic-beta'] ?? '',
        ).not.toContain('dangerous-tool-use');
      });

      it('should expose safeguard_results as provider metadata', async () => {
        server.urls['https://api.anthropic.com/v1/messages'].response = {
          type: 'json-value',
          body: {
            id: 'msg_123',
            type: 'message',
            role: 'assistant',
            content: [
              {
                type: 'tool_use',
                id: 'toolu_01',
                name: 'Bash',
                input: { command: 'echo hello' },
              },
            ],
            model: 'claude-3-haiku-20240307',
            stop_reason: 'tool_use',
            stop_sequence: null,
            usage: { input_tokens: 100, output_tokens: 50 },
            safeguard_results: [
              {
                type: 'dangerous_tool_use',
                status: {
                  type: 'available',
                  tool_uses: {
                    toolu_01: {
                      type: 'evaluated',
                      outcome: 'flagged',
                      explanation: '[Data Exfiltration]',
                    },
                  },
                },
              },
            ],
          },
        };

        const result = await model.doGenerate({ prompt: TEST_PROMPT });

        expect(result.providerMetadata?.anthropic?.safeguardResults).toEqual([
          {
            type: 'dangerous_tool_use',
            status: {
              type: 'available',
              tool_uses: {
                toolu_01: {
                  type: 'evaluated',
                  outcome: 'flagged',
                  explanation: '[Data Exfiltration]',
                },
              },
            },
          },
        ]);
      });

      it('should omit safeguardResults when the response has none', async () => {
        prepareJsonFixtureResponse('anthropic-text');

        const result = await model.doGenerate({ prompt: TEST_PROMPT });

        expect(result.providerMetadata?.anthropic).not.toHaveProperty(
          'safeguardResults',
        );
      });
    });
  });

  describe('doStream', () => {
    it.each(['', '{"city":'])(
      'reports a tool input cut off at max_tokens (%s)',
      async partial => {
        const events = [
          {
            type: 'message_start',
            message: {
              id: 'msg-1',
              type: 'message',
              role: 'assistant',
              content: [],
              model: 'claude-3-haiku-20240307',
              stop_reason: null,
              usage: { input_tokens: 1, output_tokens: 1 },
            },
          },
          {
            type: 'content_block_start',
            index: 0,
            content_block: {
              type: 'tool_use',
              id: 'call-1',
              name: 'weather',
              input: {},
            },
          },
          {
            type: 'content_block_delta',
            index: 0,
            delta: { type: 'input_json_delta', partial_json: partial },
          },
          {
            type: 'message_delta',
            delta: { stop_reason: 'max_tokens', stop_sequence: null },
            usage: { output_tokens: 5 },
          },
          { type: 'message_stop' },
        ];
        server.urls['https://api.anthropic.com/v1/messages'].response = {
          type: 'stream-chunks',
          chunks: events.map(event => `data: ${JSON.stringify(event)}\n\n`),
        };
        const { stream } = await model.doStream({ prompt: TEST_PROMPT });
        const parts = await convertReadableStreamToArray(stream);
        expect(
          parts.filter(
            part =>
              part.type === 'tool-input-end' ||
              part.type === 'tool-call' ||
              part.type === 'finish',
          ),
        ).toMatchObject([
          { type: 'tool-input-end', id: 'call-1' },
          {
            type: 'tool-call',
            toolCallId: 'call-1',
            toolName: 'weather',
            input: partial || '{}',
          },
          {
            type: 'finish',
            finishReason: { unified: 'length', raw: 'max_tokens' },
          },
        ]);
      },
    );

    it.each([
      'empty',
      'metadata-only',
      'empty-text',
      'empty-reasoning',
      'empty-tool-input',
      'later-message',
      'partial-text',
      'partial-reasoning',
      'partial-tool-input',
      'tool-call',
    ] as const)(
      'only emits an interrupted finish after output (%s)',
      async scenario => {
        const messageStart = (id: string, content: unknown[] = []) => ({
          type: 'message_start',
          message: {
            id,
            type: 'message',
            role: 'assistant',
            content,
            model: 'claude-3-haiku-20240307',
            stop_reason: null,
            usage: { input_tokens: 10, output_tokens: 1 },
          },
        });
        const textStart = {
          type: 'content_block_start',
          index: 0,
          content_block: { type: 'text', text: '' },
        };
        const textDelta = (text: string) => ({
          type: 'content_block_delta',
          index: 0,
          delta: { type: 'text_delta', text },
        });
        const events: unknown[] = [];
        if (scenario === 'later-message') {
          events.push(
            messageStart('msg-previous'),
            textStart,
            textDelta('Previous answer'),
            { type: 'content_block_stop', index: 0 },
            {
              type: 'message_delta',
              delta: { stop_reason: 'end_turn', stop_sequence: null },
              usage: { output_tokens: 3 },
            },
            { type: 'message_stop' },
          );
        }
        if (scenario !== 'empty') {
          events.push(
            messageStart(
              'msg-current',
              scenario === 'tool-call'
                ? [
                    {
                      type: 'tool_use',
                      id: 'tool-1',
                      name: 'test-tool',
                      input: {},
                    },
                  ]
                : [],
            ),
          );
        }
        if (scenario === 'empty-text' || scenario === 'partial-text') {
          events.push(
            textStart,
            textDelta(scenario === 'partial-text' ? 'Partial' : ''),
          );
        }
        if (
          scenario === 'empty-reasoning' ||
          scenario === 'partial-reasoning'
        ) {
          events.push(
            {
              type: 'content_block_start',
              index: 0,
              content_block: { type: 'thinking', thinking: '' },
            },
            {
              type: 'content_block_delta',
              index: 0,
              delta: {
                type: 'thinking_delta',
                thinking: scenario === 'partial-reasoning' ? 'Thinking' : '',
              },
            },
          );
        }
        if (
          scenario === 'empty-tool-input' ||
          scenario === 'partial-tool-input'
        ) {
          events.push(
            {
              type: 'content_block_start',
              index: 0,
              content_block: {
                type: 'tool_use',
                id: 'tool-1',
                name: 'test-tool',
                input: {},
              },
            },
            {
              type: 'content_block_delta',
              index: 0,
              delta: {
                type: 'input_json_delta',
                partial_json: scenario === 'partial-tool-input' ? '{' : '',
              },
            },
          );
        }
        server.urls['https://api.anthropic.com/v1/messages'].response = {
          type: 'stream-chunks',
          chunks: events.map(event => `data: ${JSON.stringify(event)}\n\n`),
        };

        const { stream } = await model.doStream({
          prompt: TEST_PROMPT,
          includeRawChunks: true,
        });
        const parts = await convertReadableStreamToArray(stream);
        expect(parts.filter(part => part.type === 'error')).toEqual([]);
        expect(
          parts
            .filter(part => part.type === 'finish')
            .map(part => part.finishReason),
        ).toEqual(
          scenario === 'later-message'
            ? [{ unified: 'stop', raw: 'end_turn' }]
            : [
                  'partial-text',
                  'partial-reasoning',
                  'partial-tool-input',
                  'tool-call',
                ].includes(scenario)
              ? [{ unified: 'interrupted', raw: undefined }]
              : [],
        );
      },
    );

    it('reports interruption for a later message even when an earlier message completed', async () => {
      const messageStart = (id: string) => ({
        type: 'message_start',
        message: {
          id,
          type: 'message',
          role: 'assistant',
          content: [],
          model: 'claude-3-haiku-20240307',
          stop_reason: null,
          usage: { input_tokens: 10, output_tokens: 1 },
        },
      });
      const events = [
        messageStart('msg1'),
        {
          type: 'message_delta',
          delta: { stop_reason: 'end_turn', stop_sequence: null },
          usage: { output_tokens: 3 },
        },
        { type: 'message_stop' },
        messageStart('msg2'),
        {
          type: 'content_block_start',
          index: 0,
          content_block: { type: 'text', text: '' },
        },
        {
          type: 'content_block_delta',
          index: 0,
          delta: { type: 'text_delta', text: 'Partial answer' },
        },
      ];
      server.urls['https://api.anthropic.com/v1/messages'].response = {
        type: 'stream-chunks',
        chunks: events.map(event => `data: ${JSON.stringify(event)}\n\n`),
      };
      const { stream } = await model.doStream({ prompt: TEST_PROMPT });
      const parts = await convertReadableStreamToArray(stream);
      expect(parts.filter(part => part.type === 'error')).toEqual([]);
      expect(
        parts
          .filter(part => part.type === 'finish')
          .map(part => part.finishReason),
      ).toEqual([
        { unified: 'stop', raw: 'end_turn' },
        { unified: 'interrupted', raw: undefined },
      ]);
      const finishes = parts.filter(part => part.type === 'finish');
      expect(finishes[1].usage).toEqual(finishes[0].usage);
      expect(finishes[1].providerMetadata).toEqual(
        finishes[0].providerMetadata,
      );
    });

    it.each([
      [undefined, false, 'interrupted'],
      [null, false, 'interrupted'],
      ['end_turn', false, 'interrupted'],
      ['end_turn', true, 'stop'],
      [undefined, true, 'other'],
      ['unknown_reason', true, 'other'],
    ] as const)(
      'maps stop_reason %j and message_stop %s to %s',
      async (stopReason, messageStop, unified) => {
        const events = [
          {
            type: 'message_start',
            message: {
              id: 'msg1',
              type: 'message',
              role: 'assistant',
              content: [],
              model: 'claude-3-haiku-20240307',
              stop_reason: null,
              usage: { input_tokens: 10, output_tokens: 1 },
            },
          },
          {
            type: 'content_block_start',
            index: 0,
            content_block: { type: 'text', text: '' },
          },
          {
            type: 'content_block_delta',
            index: 0,
            delta: { type: 'text_delta', text: 'Partial answer' },
          },
          ...(stopReason === undefined
            ? []
            : [
                {
                  type: 'message_delta',
                  delta: { stop_reason: stopReason, stop_sequence: null },
                  usage: { output_tokens: 3 },
                },
              ]),
          ...(messageStop ? [{ type: 'message_stop' }] : []),
        ];
        server.urls['https://api.anthropic.com/v1/messages'].response = {
          type: 'stream-chunks',
          chunks: events.map(event => `data: ${JSON.stringify(event)}\n\n`),
        };
        const { stream } = await model.doStream({ prompt: TEST_PROMPT });
        const parts = await convertReadableStreamToArray(stream);
        expect(parts).toContainEqual(
          expect.objectContaining({
            type: 'text-delta',
            delta: 'Partial answer',
          }),
        );
        expect(parts.filter(part => part.type === 'error')).toEqual([]);
        expect(parts.filter(part => part.type === 'finish')).toEqual([
          expect.objectContaining({
            finishReason: {
              unified,
              raw: messageStop ? stopReason : undefined,
            },
            usage: expect.objectContaining({
              inputTokens: expect.objectContaining({
                total: messageStop ? 10 : undefined,
              }),
            }),
          }),
        ]);
        if (!messageStop) {
          expect(parts.find(part => part.type === 'finish')).not.toHaveProperty(
            'providerMetadata',
          );
        }
      },
    );

    it.each([
      {
        type: 'page_location',
        cited_text: 'Supporting passage',
        document_index: 0,
        document_title: 'Report',
        start_page_number: 1,
        end_page_number: 2,
      },
      {
        type: 'char_location',
        cited_text: 'Supporting passage',
        document_index: 0,
        document_title: 'Report',
        start_char_index: 0,
        end_char_index: 18,
      },
      {
        type: 'content_block_location',
        cited_text: 'Supporting passage',
        document_index: 0,
        document_title: 'Report',
        start_block_index: 0,
        end_block_index: 1,
        file_id: null,
      },
      {
        type: 'web_search_result_location',
        cited_text: 'Supporting passage',
        title: 'Report',
        url: 'https://example.com/report',
        encrypted_index: 'opaque',
      },
      {
        type: 'search_result_location',
        cited_text: 'Supporting passage',
        title: 'Report',
        source: 'https://example.com/report',
        search_result_index: 0,
        start_block_index: 0,
        end_block_index: 1,
      },
    ])(
      'preserves $type citations on streamed text with generation parity',
      async citation => {
        const prompt: LanguageModelV4Prompt = [
          {
            role: 'user',
            content: [
              {
                type: 'file',
                data: { type: 'data', data: 'base64PDFdata' },
                mediaType: 'application/pdf',
                filename: 'report.pdf',
                providerOptions: {
                  anthropic: { citations: { enabled: true } },
                },
              },
            ],
          },
        ];
        server.urls['https://api.anthropic.com/v1/messages'].response = {
          type: 'json-value',
          body: {
            id: 'msg_citations',
            type: 'message',
            role: 'assistant',
            model: 'claude-3-haiku-20240307',
            content: [{ type: 'text', text: 'Answer', citations: [citation] }],
            stop_reason: 'end_turn',
            stop_sequence: null,
            usage: { input_tokens: 1, output_tokens: 1 },
          },
        };
        const generated = await model.doGenerate({ prompt });
        server.urls['https://api.anthropic.com/v1/messages'].response = {
          type: 'stream-chunks',
          chunks: [
            {
              type: 'message_start',
              message: {
                id: 'msg_citations',
                model: 'claude-3-haiku-20240307',
                usage: { input_tokens: 1, output_tokens: 0 },
              },
            },
            {
              type: 'content_block_start',
              index: 0,
              content_block: { type: 'text', text: '' },
            },
            {
              type: 'content_block_delta',
              index: 0,
              delta: { type: 'text_delta', text: 'Answer' },
            },
            {
              type: 'content_block_delta',
              index: 0,
              delta: { type: 'citations_delta', citation },
            },
            { type: 'content_block_stop', index: 0 },
            {
              type: 'message_delta',
              delta: { stop_reason: 'end_turn', stop_sequence: null },
              usage: { output_tokens: 1 },
            },
            { type: 'message_stop' },
          ].map(event => `data: ${JSON.stringify(event)}\n\n`),
        };
        const { stream } = await model.doStream({ prompt });
        const events = await convertReadableStreamToArray(stream);
        expect(events.filter(event => event.type === 'error')).toEqual([]);
        const end = events.find(event => event.type === 'text-end');
        const text = generated.content.find(part => part.type === 'text');
        expect(end?.citations).toEqual(text?.citations);
        expect(end?.citations).toEqual([
          expect.objectContaining({
            citedText: 'Supporting passage',
            source: expect.objectContaining({ title: 'Report' }),
          }),
        ]);
        expect(end?.providerMetadata).toEqual({
          anthropic: { citations: [citation] },
        });
        if (citation.type === 'web_search_result_location') {
          const expectedMetadata = {
            anthropic: {
              citedText: 'Supporting passage',
              encryptedIndex: 'opaque',
            },
          };
          expect(
            events.find(event => event.type === 'source')?.providerMetadata,
          ).toEqual(expectedMetadata);
          expect(
            generated.content.find(part => part.type === 'source')
              ?.providerMetadata,
          ).toEqual(expectedMetadata);
        }
      },
    );

    describe('json schema response format (unsupported model)', () => {
      let result: Array<LanguageModelV4StreamPart>;

      beforeEach(async () => {
        prepareChunksFixtureResponse('anthropic-json-tool.1');

        const { stream } = await model.doStream({
          prompt: TEST_PROMPT,
          responseFormat: {
            type: 'json',
            schema: {
              type: 'object',
              properties: {
                name: { type: 'string' },
              },
              required: ['name'],
              additionalProperties: false,
              $schema: 'http://json-schema.org/draft-07/schema#',
            },
          },
        });

        result = await convertReadableStreamToArray(stream);
      });

      it('should pass json schema response format as a tool', async () => {
        expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(`
          {
            "max_tokens": 4096,
            "messages": [
              {
                "content": [
                  {
                    "text": "Hello",
                    "type": "text",
                  },
                ],
                "role": "user",
              },
            ],
            "model": "claude-3-haiku-20240307",
            "stream": true,
            "tool_choice": {
              "disable_parallel_tool_use": true,
              "type": "any",
            },
            "tools": [
              {
                "description": "Respond with a JSON object.",
                "eager_input_streaming": true,
                "input_schema": {
                  "$schema": "http://json-schema.org/draft-07/schema#",
                  "additionalProperties": false,
                  "properties": {
                    "name": {
                      "type": "string",
                    },
                  },
                  "required": [
                    "name",
                  ],
                  "type": "object",
                },
                "name": "json",
              },
            ],
          }
        `);
      });

      it('should stream the response', async () => {
        expect(result).toMatchInlineSnapshot(`
          [
            {
              "type": "stream-start",
              "warnings": [],
            },
            {
              "id": "msg_01K2JbSUMYhez5RHoK9ZCj9U",
              "modelId": "claude-haiku-4-5-20251001",
              "type": "response-metadata",
              "usage": {
                "inputTokens": {
                  "cacheRead": 0,
                  "cacheWrite": 0,
                  "noCache": 849,
                  "total": 849,
                },
                "outputTokens": {
                  "reasoning": undefined,
                  "text": undefined,
                  "total": 10,
                },
                "raw": {
                  "cache_creation": {
                    "ephemeral_1h_input_tokens": 0,
                    "ephemeral_5m_input_tokens": 0,
                  },
                  "cache_creation_input_tokens": 0,
                  "cache_read_input_tokens": 0,
                  "input_tokens": 849,
                  "output_tokens": 10,
                  "service_tier": "standard",
                },
              },
            },
            {
              "kind": "anthropic.message_start",
              "providerMetadata": {
                "anthropic": {
                  "id": "msg_01K2JbSUMYhez5RHoK9ZCj9U",
                  "model": "claude-haiku-4-5-20251001",
                  "usage": {
                    "cache_creation": {
                      "ephemeral_1h_input_tokens": 0,
                      "ephemeral_5m_input_tokens": 0,
                    },
                    "cache_creation_input_tokens": 0,
                    "cache_read_input_tokens": 0,
                    "input_tokens": 849,
                    "output_tokens": 10,
                    "service_tier": "standard",
                  },
                },
              },
              "type": "custom",
            },
            {
              "id": "0",
              "type": "text-start",
            },
            {
              "delta": "{"elements": [{"location": "San Francisco", "temperature": 58, "condition": "sunny"}]",
              "id": "0",
              "type": "text-delta",
            },
            {
              "delta": "}",
              "id": "0",
              "type": "text-delta",
            },
            {
              "id": "0",
              "type": "text-end",
            },
            {
              "finishReason": {
                "raw": "tool_use",
                "unified": "stop",
              },
              "providerMetadata": {
                "anthropic": {
                  "container": null,
                  "contextManagement": null,
                  "iterations": null,
                  "serviceTier": "standard",
                  "stopSequence": null,
                  "usage": {
                    "cache_creation": {
                      "ephemeral_1h_input_tokens": 0,
                      "ephemeral_5m_input_tokens": 0,
                    },
                    "cache_creation_input_tokens": 0,
                    "cache_read_input_tokens": 0,
                    "input_tokens": 849,
                    "output_tokens": 47,
                    "service_tier": "standard",
                  },
                },
              },
              "type": "finish",
              "usage": {
                "inputTokens": {
                  "cacheRead": 0,
                  "cacheWrite": 0,
                  "noCache": 849,
                  "total": 849,
                },
                "outputTokens": {
                  "reasoning": undefined,
                  "text": undefined,
                  "total": 47,
                },
                "raw": {
                  "cache_creation": {
                    "ephemeral_1h_input_tokens": 0,
                    "ephemeral_5m_input_tokens": 0,
                  },
                  "cache_creation_input_tokens": 0,
                  "cache_read_input_tokens": 0,
                  "input_tokens": 849,
                  "output_tokens": 47,
                  "service_tier": "standard",
                },
              },
            },
          ]
        `);
      });
    });

    describe('json schema response format with text content prefix', () => {
      let result: Array<LanguageModelV4StreamPart>;

      beforeEach(async () => {
        prepareChunksFixtureResponse('anthropic-json-tool.2');

        const { stream } = await model.doStream({
          prompt: TEST_PROMPT,
          responseFormat: {
            type: 'json',
            schema: {
              type: 'object',
              properties: {
                name: { type: 'string' },
              },
              required: ['name'],
              additionalProperties: false,
              $schema: 'http://json-schema.org/draft-07/schema#',
            },
          },
        });

        result = await convertReadableStreamToArray(stream);
      });

      it('should pass json schema response format as a tool', async () => {
        expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(`
          {
            "max_tokens": 4096,
            "messages": [
              {
                "content": [
                  {
                    "text": "Hello",
                    "type": "text",
                  },
                ],
                "role": "user",
              },
            ],
            "model": "claude-3-haiku-20240307",
            "stream": true,
            "tool_choice": {
              "disable_parallel_tool_use": true,
              "type": "any",
            },
            "tools": [
              {
                "description": "Respond with a JSON object.",
                "eager_input_streaming": true,
                "input_schema": {
                  "$schema": "http://json-schema.org/draft-07/schema#",
                  "additionalProperties": false,
                  "properties": {
                    "name": {
                      "type": "string",
                    },
                  },
                  "required": [
                    "name",
                  ],
                  "type": "object",
                },
                "name": "json",
              },
            ],
          }
        `);
      });

      it('should stream the response', async () => {
        expect(result).toMatchInlineSnapshot(`
          [
            {
              "type": "stream-start",
              "warnings": [],
            },
            {
              "id": "msg_01K2JbSUMYhez5RHoK9ZCj9U",
              "modelId": "claude-haiku-4-5-20251001",
              "type": "response-metadata",
              "usage": {
                "inputTokens": {
                  "cacheRead": 0,
                  "cacheWrite": 0,
                  "noCache": 849,
                  "total": 849,
                },
                "outputTokens": {
                  "reasoning": undefined,
                  "text": undefined,
                  "total": 10,
                },
                "raw": {
                  "cache_creation": {
                    "ephemeral_1h_input_tokens": 0,
                    "ephemeral_5m_input_tokens": 0,
                  },
                  "cache_creation_input_tokens": 0,
                  "cache_read_input_tokens": 0,
                  "input_tokens": 849,
                  "output_tokens": 10,
                  "service_tier": "standard",
                },
              },
            },
            {
              "kind": "anthropic.message_start",
              "providerMetadata": {
                "anthropic": {
                  "id": "msg_01K2JbSUMYhez5RHoK9ZCj9U",
                  "model": "claude-haiku-4-5-20251001",
                  "usage": {
                    "cache_creation": {
                      "ephemeral_1h_input_tokens": 0,
                      "ephemeral_5m_input_tokens": 0,
                    },
                    "cache_creation_input_tokens": 0,
                    "cache_read_input_tokens": 0,
                    "input_tokens": 849,
                    "output_tokens": 10,
                    "service_tier": "standard",
                  },
                },
              },
              "type": "custom",
            },
            {
              "id": "1",
              "type": "text-start",
            },
            {
              "delta": "{"elements": [{"location": "San Francisco", "temperature": 58, "condition": "sunny"}]",
              "id": "1",
              "type": "text-delta",
            },
            {
              "delta": "}",
              "id": "1",
              "type": "text-delta",
            },
            {
              "id": "1",
              "type": "text-end",
            },
            {
              "finishReason": {
                "raw": "tool_use",
                "unified": "stop",
              },
              "providerMetadata": {
                "anthropic": {
                  "container": null,
                  "contextManagement": null,
                  "iterations": null,
                  "serviceTier": "standard",
                  "stopSequence": null,
                  "usage": {
                    "cache_creation": {
                      "ephemeral_1h_input_tokens": 0,
                      "ephemeral_5m_input_tokens": 0,
                    },
                    "cache_creation_input_tokens": 0,
                    "cache_read_input_tokens": 0,
                    "input_tokens": 849,
                    "output_tokens": 47,
                    "service_tier": "standard",
                  },
                },
              },
              "type": "finish",
              "usage": {
                "inputTokens": {
                  "cacheRead": 0,
                  "cacheWrite": 0,
                  "noCache": 849,
                  "total": 849,
                },
                "outputTokens": {
                  "reasoning": undefined,
                  "text": undefined,
                  "total": 47,
                },
                "raw": {
                  "cache_creation": {
                    "ephemeral_1h_input_tokens": 0,
                    "ephemeral_5m_input_tokens": 0,
                  },
                  "cache_creation_input_tokens": 0,
                  "cache_read_input_tokens": 0,
                  "input_tokens": 849,
                  "output_tokens": 47,
                  "service_tier": "standard",
                },
              },
            },
          ]
        `);
      });
    });

    describe('json schema response format with other tool response (unsupported model)', () => {
      let result: Awaited<ReturnType<typeof model.doStream>>;

      beforeEach(async () => {
        prepareChunksFixtureResponse('anthropic-json-other-tool.1');

        result = await model.doStream({
          prompt: TEST_PROMPT,
          tools: [
            {
              type: 'function',
              name: 'weather',
              description: 'Get the weather in a location',
              inputSchema: {
                type: 'object',
                properties: {
                  location: { type: 'string' },
                },
                required: ['location'],
                additionalProperties: false,
                $schema: 'http://json-schema.org/draft-07/schema#',
              },
            },
          ],
          responseFormat: {
            type: 'json',
            schema: {
              type: 'object',
              properties: {
                weather: { type: 'string' },
                temperature: { type: 'number' },
              },
              required: ['weather', 'temperature'],
              additionalProperties: false,
              $schema: 'http://json-schema.org/draft-07/schema#',
            },
          },
        });
      });

      it('should pass json schema response format as a tool', async () => {
        expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(`
          {
            "max_tokens": 4096,
            "messages": [
              {
                "content": [
                  {
                    "text": "Hello",
                    "type": "text",
                  },
                ],
                "role": "user",
              },
            ],
            "model": "claude-3-haiku-20240307",
            "stream": true,
            "tool_choice": {
              "disable_parallel_tool_use": true,
              "type": "any",
            },
            "tools": [
              {
                "description": "Get the weather in a location",
                "eager_input_streaming": true,
                "input_schema": {
                  "$schema": "http://json-schema.org/draft-07/schema#",
                  "additionalProperties": false,
                  "properties": {
                    "location": {
                      "type": "string",
                    },
                  },
                  "required": [
                    "location",
                  ],
                  "type": "object",
                },
                "name": "weather",
              },
              {
                "description": "Respond with a JSON object.",
                "eager_input_streaming": true,
                "input_schema": {
                  "$schema": "http://json-schema.org/draft-07/schema#",
                  "additionalProperties": false,
                  "properties": {
                    "temperature": {
                      "type": "number",
                    },
                    "weather": {
                      "type": "string",
                    },
                  },
                  "required": [
                    "weather",
                    "temperature",
                  ],
                  "type": "object",
                },
                "name": "json",
              },
            ],
          }
        `);
      });

      it('should stream the tool call', async () => {
        expect(await convertReadableStreamToArray(result.stream))
          .toMatchInlineSnapshot(`
            [
              {
                "type": "stream-start",
                "warnings": [],
              },
              {
                "id": "msg_01CD3XaZfhNabxRt1SG5ybtK",
                "modelId": "claude-haiku-4-5-20251001",
                "type": "response-metadata",
                "usage": {
                  "inputTokens": {
                    "cacheRead": 0,
                    "cacheWrite": 0,
                    "noCache": 843,
                    "total": 843,
                  },
                  "outputTokens": {
                    "reasoning": undefined,
                    "text": undefined,
                    "total": 16,
                  },
                  "raw": {
                    "cache_creation": {
                      "ephemeral_1h_input_tokens": 0,
                      "ephemeral_5m_input_tokens": 0,
                    },
                    "cache_creation_input_tokens": 0,
                    "cache_read_input_tokens": 0,
                    "input_tokens": 843,
                    "output_tokens": 16,
                    "service_tier": "standard",
                  },
                },
              },
              {
                "kind": "anthropic.message_start",
                "providerMetadata": {
                  "anthropic": {
                    "id": "msg_01CD3XaZfhNabxRt1SG5ybtK",
                    "model": "claude-haiku-4-5-20251001",
                    "usage": {
                      "cache_creation": {
                        "ephemeral_1h_input_tokens": 0,
                        "ephemeral_5m_input_tokens": 0,
                      },
                      "cache_creation_input_tokens": 0,
                      "cache_read_input_tokens": 0,
                      "input_tokens": 843,
                      "output_tokens": 16,
                      "service_tier": "standard",
                    },
                  },
                },
                "type": "custom",
              },
              {
                "id": "toolu_019Zvehfe1XQWweT1pm7okyt",
                "toolName": "weather",
                "type": "tool-input-start",
              },
              {
                "delta": "{"location": "San Francisco",
                "id": "toolu_019Zvehfe1XQWweT1pm7okyt",
                "type": "tool-input-delta",
              },
              {
                "delta": ""}",
                "id": "toolu_019Zvehfe1XQWweT1pm7okyt",
                "type": "tool-input-delta",
              },
              {
                "id": "toolu_019Zvehfe1XQWweT1pm7okyt",
                "type": "tool-input-end",
              },
              {
                "input": "{"location": "San Francisco"}",
                "providerExecuted": undefined,
                "toolCallId": "toolu_019Zvehfe1XQWweT1pm7okyt",
                "toolName": "weather",
                "type": "tool-call",
              },
              {
                "finishReason": {
                  "raw": "tool_use",
                  "unified": "tool-calls",
                },
                "providerMetadata": {
                  "anthropic": {
                    "container": null,
                    "contextManagement": null,
                    "iterations": null,
                    "serviceTier": "standard",
                    "stopSequence": null,
                    "usage": {
                      "cache_creation": {
                        "ephemeral_1h_input_tokens": 0,
                        "ephemeral_5m_input_tokens": 0,
                      },
                      "cache_creation_input_tokens": 0,
                      "cache_read_input_tokens": 0,
                      "input_tokens": 843,
                      "output_tokens": 28,
                      "service_tier": "standard",
                    },
                  },
                },
                "type": "finish",
                "usage": {
                  "inputTokens": {
                    "cacheRead": 0,
                    "cacheWrite": 0,
                    "noCache": 843,
                    "total": 843,
                  },
                  "outputTokens": {
                    "reasoning": undefined,
                    "text": undefined,
                    "total": 28,
                  },
                  "raw": {
                    "cache_creation": {
                      "ephemeral_1h_input_tokens": 0,
                      "ephemeral_5m_input_tokens": 0,
                    },
                    "cache_creation_input_tokens": 0,
                    "cache_read_input_tokens": 0,
                    "input_tokens": 843,
                    "output_tokens": 28,
                    "service_tier": "standard",
                  },
                },
              },
            ]
          `);
      });
    });

    describe('json schema response format with output format (supported model)', () => {
      let result: Awaited<ReturnType<typeof model.doStream>>;

      beforeEach(async () => {
        prepareChunksFixtureResponse('anthropic-json-output-format.1');

        result = await provider('claude-sonnet-4-5').doStream({
          prompt: TEST_PROMPT,
          responseFormat: {
            type: 'json',
            schema: {
              type: 'object',
              properties: {
                characters: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      name: { type: 'string' },
                      class: { type: 'string' },
                      description: { type: 'string' },
                    },
                    required: ['name', 'class', 'description'],
                    additionalProperties: false,
                  },
                },
              },
              required: ['characters'],
              additionalProperties: false,
              $schema: 'http://json-schema.org/draft-07/schema#',
            },
          },
        });
      });

      it('should pass json schema response format as output_config.format', async () => {
        expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(`
          {
            "max_tokens": 64000,
            "messages": [
              {
                "content": [
                  {
                    "text": "Hello",
                    "type": "text",
                  },
                ],
                "role": "user",
              },
            ],
            "model": "claude-sonnet-4-5",
            "output_config": {
              "format": {
                "schema": {
                  "$schema": "http://json-schema.org/draft-07/schema#",
                  "additionalProperties": false,
                  "properties": {
                    "characters": {
                      "items": {
                        "additionalProperties": false,
                        "properties": {
                          "class": {
                            "type": "string",
                          },
                          "description": {
                            "type": "string",
                          },
                          "name": {
                            "type": "string",
                          },
                        },
                        "required": [
                          "name",
                          "class",
                          "description",
                        ],
                        "type": "object",
                      },
                      "type": "array",
                    },
                  },
                  "required": [
                    "characters",
                  ],
                  "type": "object",
                },
                "type": "json_schema",
              },
            },
            "stream": true,
          }
        `);
      });

      it('should stream the text output', async () => {
        expect(
          await convertReadableStreamToArray(result.stream),
        ).toMatchSnapshot();
      });
    });

    describe('provisional usage on response-metadata', () => {
      it('should include input and cache token usage from message_start', async () => {
        server.urls['https://api.anthropic.com/v1/messages'].response = {
          type: 'stream-chunks',
          chunks: [
            `data: {"type":"message_start","message":{"id":"msg_01","type":"message","role":"assistant","content":[],"model":"claude-3-haiku-20240307","stop_reason":null,"stop_sequence":null,"usage":{"input_tokens":17,"cache_creation_input_tokens":200,"cache_read_input_tokens":1000,"output_tokens":1}}}\n\n`,
            `data: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}\n\n`,
            `data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Hello"}}\n\n`,
            `data: {"type":"content_block_stop","index":0}\n\n`,
            `data: {"type":"message_delta","delta":{"stop_reason":"end_turn","stop_sequence":null},"usage":{"output_tokens":42}}\n\n`,
            `data: {"type":"message_stop"}\n\n`,
          ],
        };

        const { stream } = await model.doStream({ prompt: TEST_PROMPT });
        const parts = await convertReadableStreamToArray(stream);

        expect(parts.filter(part => part.type === 'response-metadata'))
          .toMatchInlineSnapshot(`
            [
              {
                "id": "msg_01",
                "modelId": "claude-3-haiku-20240307",
                "type": "response-metadata",
                "usage": {
                  "inputTokens": {
                    "cacheRead": 1000,
                    "cacheWrite": 200,
                    "noCache": 17,
                    "total": 1217,
                  },
                  "outputTokens": {
                    "reasoning": undefined,
                    "text": undefined,
                    "total": 1,
                  },
                  "raw": {
                    "cache_creation_input_tokens": 200,
                    "cache_read_input_tokens": 1000,
                    "input_tokens": 17,
                    "output_tokens": 1,
                  },
                },
              },
            ]
          `);
        expect(parts.find(part => part.type === 'finish'))
          .toMatchInlineSnapshot(`
            {
              "finishReason": {
                "raw": "end_turn",
                "unified": "stop",
              },
              "providerMetadata": {
                "anthropic": {
                  "container": null,
                  "contextManagement": null,
                  "iterations": null,
                  "stopSequence": null,
                  "usage": {
                    "cache_creation_input_tokens": 200,
                    "cache_read_input_tokens": 1000,
                    "input_tokens": 17,
                    "output_tokens": 42,
                  },
                },
              },
              "type": "finish",
              "usage": {
                "inputTokens": {
                  "cacheRead": 1000,
                  "cacheWrite": 200,
                  "noCache": 17,
                  "total": 1217,
                },
                "outputTokens": {
                  "reasoning": undefined,
                  "text": undefined,
                  "total": 42,
                },
                "raw": {
                  "cache_creation_input_tokens": 200,
                  "cache_read_input_tokens": 1000,
                  "input_tokens": 17,
                  "output_tokens": 42,
                },
              },
            }
          `);
      });

      it('should not emit response-metadata again when message_start is replayed', async () => {
        const messageStart = `data: {"type":"message_start","message":{"id":"msg_01","type":"message","role":"assistant","content":[],"model":"claude-3-haiku-20240307","stop_reason":null,"stop_sequence":null,"usage":{"input_tokens":17,"output_tokens":1}}}\n\n`;
        server.urls['https://api.anthropic.com/v1/messages'].response = {
          type: 'stream-chunks',
          chunks: [
            messageStart,
            `data: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}\n\n`,
            messageStart,
            `data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Hello"}}\n\n`,
            `data: {"type":"content_block_stop","index":0}\n\n`,
            `data: {"type":"message_delta","delta":{"stop_reason":"end_turn","stop_sequence":null},"usage":{"output_tokens":42}}\n\n`,
            `data: {"type":"message_stop"}\n\n`,
          ],
        };

        const { stream } = await model.doStream({ prompt: TEST_PROMPT });
        const parts = await convertReadableStreamToArray(stream);

        expect(
          parts.filter(part => part.type === 'response-metadata'),
        ).toHaveLength(1);
        expect(parts.filter(part => part.type === 'error')).toHaveLength(0);
      });

      it('should default the initial output count to 0 when message_start omits it', async () => {
        server.urls['https://api.anthropic.com/v1/messages'].response = {
          type: 'stream-chunks',
          chunks: [
            `data: {"type":"message_start","message":{"id":"msg_01","type":"message","role":"assistant","content":[],"model":"claude-3-haiku-20240307","stop_reason":null,"stop_sequence":null,"usage":{"input_tokens":17}}}\n\n`,
            `data: {"type":"message_delta","delta":{"stop_reason":"end_turn","stop_sequence":null},"usage":{"output_tokens":42}}\n\n`,
            `data: {"type":"message_stop"}\n\n`,
          ],
        };

        const { stream } = await model.doStream({ prompt: TEST_PROMPT });
        const parts = await convertReadableStreamToArray(stream);

        expect(
          parts.find(part => part.type === 'response-metadata'),
        ).toMatchObject({
          usage: {
            inputTokens: {
              total: 17,
              noCache: 17,
              cacheRead: 0,
              cacheWrite: 0,
            },
            outputTokens: { total: 0 },
          },
        });
      });

      it('should only report the current message usage when a stream contains multiple messages', async () => {
        server.urls['https://api.anthropic.com/v1/messages'].response = {
          type: 'stream-chunks',
          chunks: [
            `data: {"type":"message_start","message":{"id":"msg_01","type":"message","role":"assistant","content":[],"model":"claude-3-haiku-20240307","stop_reason":null,"stop_sequence":null,"usage":{"input_tokens":100,"output_tokens":1}}}\n\n`,
            `data: {"type":"message_delta","delta":{"stop_reason":"end_turn","stop_sequence":null},"usage":{"output_tokens":42,"iterations":[{"type":"compaction","input_tokens":500,"output_tokens":50},{"type":"message","input_tokens":100,"output_tokens":42}]}}\n\n`,
            `data: {"type":"message_stop"}\n\n`,
            `data: {"type":"message_start","message":{"id":"msg_02","type":"message","role":"assistant","content":[],"model":"claude-3-haiku-20240307","stop_reason":null,"stop_sequence":null,"usage":{"input_tokens":20,"cache_read_input_tokens":5,"output_tokens":1}}}\n\n`,
            `data: {"type":"message_delta","delta":{"stop_reason":"end_turn","stop_sequence":null},"usage":{"output_tokens":7}}\n\n`,
            `data: {"type":"message_stop"}\n\n`,
          ],
        };

        const { stream } = await model.doStream({ prompt: TEST_PROMPT });
        const parts = await convertReadableStreamToArray(stream);
        const responseMetadata = parts.filter(
          part => part.type === 'response-metadata',
        );

        expect(responseMetadata).toHaveLength(2);
        expect(responseMetadata[1]).toMatchObject({
          id: 'msg_02',
          usage: {
            inputTokens: {
              total: 25,
              noCache: 20,
              cacheRead: 5,
              cacheWrite: 0,
            },
            outputTokens: { total: 1 },
          },
        });
        expect(responseMetadata[1].usage?.raw).not.toHaveProperty('iterations');
      });

      it('should not emit response-metadata for a conflicting message_start while a message is open', async () => {
        server.urls['https://api.anthropic.com/v1/messages'].response = {
          type: 'stream-chunks',
          chunks: [
            `data: {"type":"message_start","message":{"id":"msg_01","type":"message","role":"assistant","content":[],"model":"claude-3-haiku-20240307","stop_reason":null,"stop_sequence":null,"usage":{"input_tokens":17,"output_tokens":1}}}\n\n`,
            `data: {"type":"message_start","message":{"id":"msg_02","type":"message","role":"assistant","content":[],"model":"claude-3-haiku-20240307","stop_reason":null,"stop_sequence":null,"usage":{"input_tokens":99,"output_tokens":1}}}\n\n`,
          ],
        };

        const { stream } = await model.doStream({ prompt: TEST_PROMPT });
        const parts = await convertReadableStreamToArray(stream);

        expect(
          parts.filter(part => part.type === 'response-metadata'),
        ).toMatchObject([{ id: 'msg_01' }]);
        expect(parts.some(part => part.type === 'error')).toBe(true);
      });
    });

    it('should stream text deltas', async () => {
      server.urls['https://api.anthropic.com/v1/messages'].response = {
        type: 'stream-chunks',
        chunks: [
          `data: {"type":"message_start","message":{"id":"msg_01KfpJoAEabmH2iHRRFjQMAG","type":"message","role":"assistant","content":[],"model":"claude-3-haiku-20240307","stop_reason":null,"stop_sequence":null,"usage":{"input_tokens":17,"output_tokens":1}}}\n\n`,
          `data: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}\n\n`,
          `data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Hello"}}\n\n`,
          `data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":", "}}\n\n`,
          `data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"World!"}}\n\n`,
          `data: {"type":"content_block_stop","index":0}\n\n`,
          `data: {"type":"message_delta","delta":{"stop_reason":"end_turn","stop_sequence":null},"usage":{"output_tokens":227}}\n\n`,
          `data: {"type":"message_stop"}\n\n`,
        ],
      };

      const { stream } = await model.doStream({
        prompt: TEST_PROMPT,
      });

      expect(await convertReadableStreamToArray(stream)).toMatchInlineSnapshot(`
        [
          {
            "type": "stream-start",
            "warnings": [],
          },
          {
            "id": "msg_01KfpJoAEabmH2iHRRFjQMAG",
            "modelId": "claude-3-haiku-20240307",
            "type": "response-metadata",
            "usage": {
              "inputTokens": {
                "cacheRead": 0,
                "cacheWrite": 0,
                "noCache": 17,
                "total": 17,
              },
              "outputTokens": {
                "reasoning": undefined,
                "text": undefined,
                "total": 1,
              },
              "raw": {
                "input_tokens": 17,
                "output_tokens": 1,
              },
            },
          },
          {
            "kind": "anthropic.message_start",
            "providerMetadata": {
              "anthropic": {
                "id": "msg_01KfpJoAEabmH2iHRRFjQMAG",
                "model": "claude-3-haiku-20240307",
                "usage": {
                  "input_tokens": 17,
                  "output_tokens": 1,
                },
              },
            },
            "type": "custom",
          },
          {
            "id": "0",
            "type": "text-start",
          },
          {
            "delta": "Hello",
            "id": "0",
            "type": "text-delta",
          },
          {
            "delta": ", ",
            "id": "0",
            "type": "text-delta",
          },
          {
            "delta": "World!",
            "id": "0",
            "type": "text-delta",
          },
          {
            "id": "0",
            "type": "text-end",
          },
          {
            "finishReason": {
              "raw": "end_turn",
              "unified": "stop",
            },
            "providerMetadata": {
              "anthropic": {
                "container": null,
                "contextManagement": null,
                "iterations": null,
                "stopSequence": null,
                "usage": {
                  "input_tokens": 17,
                  "output_tokens": 227,
                },
              },
            },
            "type": "finish",
            "usage": {
              "inputTokens": {
                "cacheRead": 0,
                "cacheWrite": 0,
                "noCache": 17,
                "total": 17,
              },
              "outputTokens": {
                "reasoning": undefined,
                "text": undefined,
                "total": 227,
              },
              "raw": {
                "input_tokens": 17,
                "output_tokens": 227,
              },
            },
          },
        ]
      `);
    });

    it.each([2, 0, undefined])(
      'should emit raw message-start usage with output tokens %s by default',
      async outputTokens => {
        const initialUsage = {
          input_tokens: 10,
          output_tokens: outputTokens,
          cache_read_input_tokens: 20,
          cache_creation_input_tokens: 30,
          service_tier: 'standard',
        };
        server.urls['https://api.anthropic.com/v1/messages'].response = {
          type: 'stream-chunks',
          chunks: [
            {
              type: 'message_start',
              message: {
                id: 'msg_initial_usage',
                model: 'claude-haiku-4-5',
                usage: initialUsage,
              },
            },
            {
              type: 'message_delta',
              delta: { stop_reason: 'end_turn', stop_sequence: null },
              usage: {
                input_tokens: 12,
                output_tokens: 7,
                cache_read_input_tokens: 22,
                cache_creation_input_tokens: 32,
              },
            },
            { type: 'message_stop' },
          ].map(chunk => `data: ${JSON.stringify(chunk)}\n\n`),
        };

        const { stream } = await model.doStream({
          prompt: TEST_PROMPT,
        });
        const reader = stream.getReader();
        try {
          expect((await reader.read()).value?.type).toBe('stream-start');
          const expectedUsage = {
            input_tokens: 10,
            ...(outputTokens != null ? { output_tokens: outputTokens } : {}),
            cache_read_input_tokens: 20,
            cache_creation_input_tokens: 30,
            service_tier: 'standard',
          };
          const metadata = (await reader.read()).value;
          expect(metadata).toEqual({
            type: 'response-metadata',
            id: 'msg_initial_usage',
            modelId: 'claude-haiku-4-5',
            usage: {
              inputTokens: {
                total: 60,
                noCache: 10,
                cacheRead: 20,
                cacheWrite: 30,
              },
              outputTokens: {
                total: outputTokens ?? 0,
                text: undefined,
                reasoning: undefined,
              },
              raw: expectedUsage,
            },
          });
          const start = (await reader.read()).value;
          expect(start).toEqual({
            type: 'custom',
            kind: 'anthropic.message_start',
            providerMetadata: {
              anthropic: {
                id: 'msg_initial_usage',
                model: 'claude-haiku-4-5',
                usage: expectedUsage,
              },
            },
          });
          expect((await reader.read()).value).toMatchObject({
            type: 'finish',
            usage: {
              inputTokens: {
                total: 66,
                noCache: 12,
                cacheRead: 22,
                cacheWrite: 32,
              },
              outputTokens: { total: 7 },
            },
          });
          expect((await reader.read()).done).toBe(true);
          // Terminal deltas must not mutate either initial snapshot.
          expect(
            metadata?.type === 'response-metadata' && metadata.usage?.raw,
          ).toEqual(expectedUsage);
          expect(
            start?.type === 'custom' &&
              start.providerMetadata?.anthropic?.usage,
          ).toEqual(expectedUsage);
        } finally {
          reader.releaseLock();
        }
      },
    );

    it('should use input_tokens from message_delta when different from message_start', async () => {
      // Fixture has message_start.usage.input_tokens=43, message_delta.usage.input_tokens=61
      // The final usage should use the value from message_delta (61)
      prepareChunksFixtureResponse('anthropic-message-delta-input-tokens');

      const { stream } = await model.doStream({
        prompt: TEST_PROMPT,
      });

      const result = await convertReadableStreamToArray(stream);
      const finishPart = result.find(part => part.type === 'finish');

      expect(finishPart).toMatchObject({
        type: 'finish',
        usage: {
          inputTokens: {
            total: 61,
          },
          outputTokens: {
            total: 2,
          },
        },
      });
    });

    it('should map a streamed classifier refusal to content-filter and expose stop details', async () => {
      prepareChunksFixtureResponse('anthropic-refusal');

      const { stream } = await provider('claude-fable-5').doStream({
        prompt: TEST_PROMPT,
      });

      const result = await convertReadableStreamToArray(stream);
      const finishPart = result.find(part => part.type === 'finish');

      expect(finishPart).toMatchObject({
        type: 'finish',
        finishReason: {
          unified: 'content-filter',
          raw: 'refusal',
        },
      });
      expect(
        finishPart?.type === 'finish'
          ? finishPart.providerMetadata?.anthropic?.stopDetails
          : undefined,
      ).toMatchInlineSnapshot(`
        {
          "category": "cyber",
          "explanation": "This request triggered restrictions on violative cyber content and was blocked under Anthropic's Usage Policy.",
          "recommendedModel": "claude-fable-5",
          "type": "refusal",
        }
      `);
    });

    it('should preserve the streamed fallback content block and surface the fallback iteration', async () => {
      prepareChunksFixtureResponse('anthropic-fallback');

      const { stream } = await provider('claude-fable-5').doStream({
        prompt: TEST_PROMPT,
      });

      const result = await convertReadableStreamToArray(stream);

      expect(result).toContainEqual({
        type: 'custom',
        kind: 'anthropic.fallback',
        providerMetadata: {
          anthropic: {
            type: 'fallback',
            from: { model: 'claude-fable-5' },
            to: { model: 'claude-opus-4-8' },
          },
        },
      });

      const textDeltas = result
        .filter(part => part.type === 'text-delta')
        .map(part => (part.type === 'text-delta' ? part.delta : ''))
        .join('');
      expect(textDeltas).toBe(
        'The printing press was invented by Johannes Gutenberg around 1440.',
      );

      const finishPart = result.find(part => part.type === 'finish');
      expect(
        finishPart?.type === 'finish'
          ? finishPart.providerMetadata?.anthropic?.iterations
          : undefined,
      ).toMatchInlineSnapshot(`
        [
          {
            "inputTokens": 408,
            "model": "claude-fable-5",
            "outputTokens": 0,
            "type": "message",
          },
          {
            "inputTokens": 412,
            "model": "claude-opus-4-8",
            "outputTokens": 264,
            "type": "fallback_message",
          },
        ]
      `);
    });

    it('should preserve a mid-output fallback boundary between reasoning blocks', async () => {
      prepareChunksFixtureResponse('anthropic-fallback-mid-output');

      const { stream } = await provider('claude-opus-5-5').doStream({
        prompt: TEST_PROMPT,
      });

      const result = await convertReadableStreamToArray(stream);
      const firstReasoningEnd = result.findIndex(
        part => part.type === 'reasoning-end' && part.id === '0',
      );
      const fallback = result.findIndex(
        part => part.type === 'custom' && part.kind === 'anthropic.fallback',
      );
      const secondReasoningStart = result.findIndex(
        part => part.type === 'reasoning-start' && part.id === '2',
      );

      expect(firstReasoningEnd).toBeGreaterThan(-1);
      expect(fallback).toBeGreaterThan(firstReasoningEnd);
      expect(secondReasoningStart).toBeGreaterThan(fallback);
      expect(result[fallback]).toEqual({
        type: 'custom',
        kind: 'anthropic.fallback',
        providerMetadata: {
          anthropic: {
            type: 'fallback',
            from: { model: 'claude-opus-5-5' },
            to: { model: 'claude-opus-4-8' },
          },
        },
      });
    });

    it('should stream reasoning deltas', async () => {
      server.urls['https://api.anthropic.com/v1/messages'].response = {
        type: 'stream-chunks',
        chunks: [
          `data: {"type":"message_start","message":{"id":"msg_01KfpJoAEabmH2iHRRFjQMAG","type":"message","role":"assistant","content":[],"model":"claude-3-haiku-20240307","stop_reason":null,"stop_sequence":null,"usage":{"input_tokens":17,"output_tokens":1}}}\n\n`,
          `data: {"type":"content_block_start","index":0,"content_block":{"type":"thinking","thinking":""}}\n\n`,
          `data: {"type":"content_block_delta","index":0,"delta":{"type":"thinking_delta","thinking":"I am"}}\n\n`,
          `data: {"type":"content_block_delta","index":0,"delta":{"type":"thinking_delta","thinking":"thinking..."}}\n\n`,
          `data: {"type":"content_block_delta","index":0,"delta":{"type":"signature_delta","signature":"1234567890"}}\n\n`,
          `data: {"type":"content_block_stop","index":0}\n\n`,
          `data: {"type":"content_block_start","index":1,"content_block":{"type":"text","text":""}}\n\n`,
          `data: {"type":"content_block_delta","index":1,"delta":{"type":"text_delta","text":"Hello, World!"}}\n\n`,
          `data: {"type":"content_block_stop","index":1}\n\n`,
          `data: {"type":"message_delta","delta":{"stop_reason":"end_turn","stop_sequence":null},"usage":{"output_tokens":227}}\n\n`,
          `data: {"type":"message_stop"}\n\n`,
        ],
      };

      const { stream } = await model.doStream({
        prompt: TEST_PROMPT,
      });

      expect(await convertReadableStreamToArray(stream)).toMatchInlineSnapshot(`
        [
          {
            "type": "stream-start",
            "warnings": [],
          },
          {
            "id": "msg_01KfpJoAEabmH2iHRRFjQMAG",
            "modelId": "claude-3-haiku-20240307",
            "type": "response-metadata",
            "usage": {
              "inputTokens": {
                "cacheRead": 0,
                "cacheWrite": 0,
                "noCache": 17,
                "total": 17,
              },
              "outputTokens": {
                "reasoning": undefined,
                "text": undefined,
                "total": 1,
              },
              "raw": {
                "input_tokens": 17,
                "output_tokens": 1,
              },
            },
          },
          {
            "kind": "anthropic.message_start",
            "providerMetadata": {
              "anthropic": {
                "id": "msg_01KfpJoAEabmH2iHRRFjQMAG",
                "model": "claude-3-haiku-20240307",
                "usage": {
                  "input_tokens": 17,
                  "output_tokens": 1,
                },
              },
            },
            "type": "custom",
          },
          {
            "id": "0",
            "type": "reasoning-start",
          },
          {
            "delta": "I am",
            "id": "0",
            "type": "reasoning-delta",
          },
          {
            "delta": "thinking...",
            "id": "0",
            "type": "reasoning-delta",
          },
          {
            "delta": "",
            "id": "0",
            "providerMetadata": {
              "anthropic": {
                "signature": "1234567890",
              },
            },
            "type": "reasoning-delta",
          },
          {
            "id": "0",
            "type": "reasoning-end",
          },
          {
            "id": "1",
            "type": "text-start",
          },
          {
            "delta": "Hello, World!",
            "id": "1",
            "type": "text-delta",
          },
          {
            "id": "1",
            "type": "text-end",
          },
          {
            "finishReason": {
              "raw": "end_turn",
              "unified": "stop",
            },
            "providerMetadata": {
              "anthropic": {
                "container": null,
                "contextManagement": null,
                "iterations": null,
                "stopSequence": null,
                "usage": {
                  "input_tokens": 17,
                  "output_tokens": 227,
                },
              },
            },
            "type": "finish",
            "usage": {
              "inputTokens": {
                "cacheRead": 0,
                "cacheWrite": 0,
                "noCache": 17,
                "total": 17,
              },
              "outputTokens": {
                "reasoning": undefined,
                "text": undefined,
                "total": 227,
              },
              "raw": {
                "input_tokens": 17,
                "output_tokens": 227,
              },
            },
          },
        ]
      `);
    });

    it('should stream thinking updates between tool calls', async () => {
      server.urls['https://api.anthropic.com/v1/messages'].response = {
        type: 'stream-chunks',
        chunks: [
          `data: {"type":"message_start","message":{"id":"msg_updates","type":"message","role":"assistant","content":[],"model":"claude-fable-5","stop_reason":null,"stop_sequence":null,"usage":{"input_tokens":10,"output_tokens":1}}}\n\n`,
          `data: {"type":"content_block_start","index":0,"content_block":{"type":"thinking","thinking":""}}\n\n`,
          `data: {"type":"content_block_delta","index":0,"delta":{"type":"thinking_delta","thinking":"First update"}}\n\n`,
          `data: {"type":"content_block_delta","index":0,"delta":{"type":"signature_delta","signature":"sig-1"}}\n\n`,
          `data: {"type":"content_block_stop","index":0}\n\n`,
          `data: {"type":"content_block_start","index":1,"content_block":{"type":"tool_use","id":"tool-1","name":"lookup","input":{}}}\n\n`,
          `data: {"type":"content_block_delta","index":1,"delta":{"type":"input_json_delta","partial_json":"{}"}}\n\n`,
          `data: {"type":"content_block_stop","index":1}\n\n`,
          `data: {"type":"content_block_start","index":2,"content_block":{"type":"thinking","thinking":""}}\n\n`,
          `data: {"type":"content_block_delta","index":2,"delta":{"type":"thinking_delta","thinking":"Second update"}}\n\n`,
          `data: {"type":"content_block_delta","index":2,"delta":{"type":"signature_delta","signature":"sig-2"}}\n\n`,
          `data: {"type":"content_block_stop","index":2}\n\n`,
          `data: {"type":"content_block_start","index":3,"content_block":{"type":"text","text":""}}\n\n`,
          `data: {"type":"content_block_delta","index":3,"delta":{"type":"text_delta","text":"Done"}}\n\n`,
          `data: {"type":"content_block_stop","index":3}\n\n`,
          `data: {"type":"message_delta","delta":{"stop_reason":"end_turn","stop_sequence":null},"usage":{"output_tokens":20}}\n\n`,
          `data: {"type":"message_stop"}\n\n`,
        ],
      };

      const { stream } = await provider('claude-fable-5').doStream({
        prompt: TEST_PROMPT,
        tools: [
          {
            type: 'function',
            name: 'lookup',
            inputSchema: { type: 'object', properties: {} },
          },
        ],
        providerOptions: {
          anthropic: {
            thinking: { type: 'adaptive', display: 'updates' },
          } satisfies AnthropicLanguageModelOptions,
        },
      });

      const result = await convertReadableStreamToArray(stream);
      expect(
        result.flatMap<{
          type: 'reasoning-start' | 'reasoning-delta';
          id: string;
          delta?: string;
        }>(part => {
          if (part.type === 'reasoning-start') {
            return [{ type: part.type, id: part.id }];
          }
          if (part.type === 'reasoning-delta' && part.delta !== '') {
            return [{ type: part.type, id: part.id, delta: part.delta }];
          }
          return [];
        }),
      ).toEqual([
        { type: 'reasoning-start', id: '0' },
        { type: 'reasoning-delta', id: '0', delta: 'First update' },
        { type: 'reasoning-start', id: '2' },
        { type: 'reasoning-delta', id: '2', delta: 'Second update' },
      ]);
    });

    it('should stream redacted reasoning', async () => {
      server.urls['https://api.anthropic.com/v1/messages'].response = {
        type: 'stream-chunks',
        chunks: [
          `data: {"type":"message_start","message":{"id":"msg_01KfpJoAEabmH2iHRRFjQMAG","type":"message","role":"assistant","content":[],"model":"claude-3-haiku-20240307","stop_reason":null,"stop_sequence":null,"usage":{"input_tokens":17,"output_tokens":1}}}\n\n`,
          `data: {"type":"content_block_start","index":0,"content_block":{"type":"redacted_thinking","data":"redacted-thinking-data"}}\n\n`,
          `data: {"type":"content_block_stop","index":0}\n\n`,
          `data: {"type":"content_block_start","index":1,"content_block":{"type":"text","text":""}}\n\n`,
          `data: {"type":"content_block_delta","index":1,"delta":{"type":"text_delta","text":"Hello, World!"}}\n\n`,
          `data: {"type":"content_block_stop","index":1}\n\n`,
          `data: {"type":"message_delta","delta":{"stop_reason":"end_turn","stop_sequence":null},"usage":{"output_tokens":227}}\n\n`,
          `data: {"type":"message_stop"}\n\n`,
        ],
      };

      const { stream } = await model.doStream({
        prompt: TEST_PROMPT,
      });

      expect(await convertReadableStreamToArray(stream)).toMatchInlineSnapshot(`
        [
          {
            "type": "stream-start",
            "warnings": [],
          },
          {
            "id": "msg_01KfpJoAEabmH2iHRRFjQMAG",
            "modelId": "claude-3-haiku-20240307",
            "type": "response-metadata",
            "usage": {
              "inputTokens": {
                "cacheRead": 0,
                "cacheWrite": 0,
                "noCache": 17,
                "total": 17,
              },
              "outputTokens": {
                "reasoning": undefined,
                "text": undefined,
                "total": 1,
              },
              "raw": {
                "input_tokens": 17,
                "output_tokens": 1,
              },
            },
          },
          {
            "kind": "anthropic.message_start",
            "providerMetadata": {
              "anthropic": {
                "id": "msg_01KfpJoAEabmH2iHRRFjQMAG",
                "model": "claude-3-haiku-20240307",
                "usage": {
                  "input_tokens": 17,
                  "output_tokens": 1,
                },
              },
            },
            "type": "custom",
          },
          {
            "id": "0",
            "providerMetadata": {
              "anthropic": {
                "redactedData": "redacted-thinking-data",
              },
            },
            "type": "reasoning-start",
          },
          {
            "id": "0",
            "type": "reasoning-end",
          },
          {
            "id": "1",
            "type": "text-start",
          },
          {
            "delta": "Hello, World!",
            "id": "1",
            "type": "text-delta",
          },
          {
            "id": "1",
            "type": "text-end",
          },
          {
            "finishReason": {
              "raw": "end_turn",
              "unified": "stop",
            },
            "providerMetadata": {
              "anthropic": {
                "container": null,
                "contextManagement": null,
                "iterations": null,
                "stopSequence": null,
                "usage": {
                  "input_tokens": 17,
                  "output_tokens": 227,
                },
              },
            },
            "type": "finish",
            "usage": {
              "inputTokens": {
                "cacheRead": 0,
                "cacheWrite": 0,
                "noCache": 17,
                "total": 17,
              },
              "outputTokens": {
                "reasoning": undefined,
                "text": undefined,
                "total": 227,
              },
              "raw": {
                "input_tokens": 17,
                "output_tokens": 227,
              },
            },
          },
        ]
      `);
    });

    it('should ignore signatures on text deltas', async () => {
      server.urls['https://api.anthropic.com/v1/messages'].response = {
        type: 'stream-chunks',
        chunks: [
          `data: {"type":"message_start","message":{"id":"msg_01KfpJoAEabmH2iHRRFjQMAG","type":"message","role":"assistant","content":[],"model":"claude-3-haiku-20240307","stop_reason":null,"stop_sequence":null,"usage":{"input_tokens":17,"output_tokens":1}}}\n\n`,
          `data: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}\n\n`,
          `data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Hello, World!"}}\n\n`,
          `data: {"type":"content_block_delta","index":0,"delta":{"type":"signature_delta","signature":"1234567890"}}\n\n`,
          `data: {"type":"content_block_stop","index":0}\n\n`,
          `data: {"type":"message_delta","delta":{"stop_reason":"end_turn","stop_sequence":null},"usage":{"output_tokens":227}}\n\n`,
          `data: {"type":"message_stop"}\n\n`,
        ],
      };

      const { stream } = await model.doStream({
        prompt: TEST_PROMPT,
      });

      expect(await convertReadableStreamToArray(stream)).toMatchInlineSnapshot(`
        [
          {
            "type": "stream-start",
            "warnings": [],
          },
          {
            "id": "msg_01KfpJoAEabmH2iHRRFjQMAG",
            "modelId": "claude-3-haiku-20240307",
            "type": "response-metadata",
            "usage": {
              "inputTokens": {
                "cacheRead": 0,
                "cacheWrite": 0,
                "noCache": 17,
                "total": 17,
              },
              "outputTokens": {
                "reasoning": undefined,
                "text": undefined,
                "total": 1,
              },
              "raw": {
                "input_tokens": 17,
                "output_tokens": 1,
              },
            },
          },
          {
            "kind": "anthropic.message_start",
            "providerMetadata": {
              "anthropic": {
                "id": "msg_01KfpJoAEabmH2iHRRFjQMAG",
                "model": "claude-3-haiku-20240307",
                "usage": {
                  "input_tokens": 17,
                  "output_tokens": 1,
                },
              },
            },
            "type": "custom",
          },
          {
            "id": "0",
            "type": "text-start",
          },
          {
            "delta": "Hello, World!",
            "id": "0",
            "type": "text-delta",
          },
          {
            "id": "0",
            "type": "text-end",
          },
          {
            "finishReason": {
              "raw": "end_turn",
              "unified": "stop",
            },
            "providerMetadata": {
              "anthropic": {
                "container": null,
                "contextManagement": null,
                "iterations": null,
                "stopSequence": null,
                "usage": {
                  "input_tokens": 17,
                  "output_tokens": 227,
                },
              },
            },
            "type": "finish",
            "usage": {
              "inputTokens": {
                "cacheRead": 0,
                "cacheWrite": 0,
                "noCache": 17,
                "total": 17,
              },
              "outputTokens": {
                "reasoning": undefined,
                "text": undefined,
                "total": 227,
              },
              "raw": {
                "input_tokens": 17,
                "output_tokens": 227,
              },
            },
          },
        ]
      `);
    });

    it('should parse context_management from streaming response', async () => {
      server.urls['https://api.anthropic.com/v1/messages'].response = {
        type: 'stream-chunks',
        chunks: [
          `data: {"type":"message_start","message":{"id":"msg_01KfpJoAEabmH2iHRRFjQMAG","type":"message","role":"assistant","content":[],"model":"claude-3-haiku-20240307","stop_reason":null,"stop_sequence":null,"usage":{"input_tokens":17,"output_tokens":1}}}\n\n`,
          `data: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}\n\n`,
          `data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Hello"}}\n\n`,
          `data: {"type":"content_block_stop","index":0}\n\n`,
          `data: {"type":"message_delta","delta":{"stop_reason":"end_turn","stop_sequence":null},"usage":{"output_tokens":50},"context_management":{"applied_edits":[{"type":"clear_tool_uses_20250919","cleared_tool_uses":5,"cleared_input_tokens":10000}]}}\n\n`,
          `data: {"type":"message_stop"}\n\n`,
        ],
      };

      const { stream } = await model.doStream({
        prompt: TEST_PROMPT,
      });

      const result = await convertReadableStreamToArray(stream);
      const finishPart = result.find(part => part.type === 'finish');

      expect(
        finishPart?.providerMetadata?.anthropic?.contextManagement,
      ).toEqual({
        appliedEdits: [
          {
            type: 'clear_tool_uses_20250919',
            clearedToolUses: 5,
            clearedInputTokens: 10000,
          },
        ],
      });
    });

    it('should expose the last non-null safeguard_results from message_delta', async () => {
      const safeguardResults = [
        {
          type: 'dangerous_tool_use',
          status: {
            type: 'available',
            tool_uses: {
              toolu_01: { type: 'evaluated', outcome: 'not_flagged' },
            },
          },
        },
      ];
      server.urls['https://api.anthropic.com/v1/messages'].response = {
        type: 'stream-chunks',
        chunks: [
          `data: {"type":"message_start","message":{"id":"msg_01KfpJoAEabmH2iHRRFjQMAG","type":"message","role":"assistant","content":[],"model":"claude-3-haiku-20240307","stop_reason":null,"stop_sequence":null,"usage":{"input_tokens":17,"output_tokens":1}}}\n\n`,
          `data: {"type":"content_block_start","index":0,"content_block":{"type":"tool_use","id":"toolu_01","name":"Bash","input":{}}}\n\n`,
          `data: {"type":"content_block_delta","index":0,"delta":{"type":"input_json_delta","partial_json":"{\\"command\\":\\"echo hello\\"}"}}\n\n`,
          `data: {"type":"content_block_stop","index":0}\n\n`,
          `data: {"type":"message_delta","delta":{"stop_reason":"tool_use","stop_sequence":null,"safeguard_results":null},"usage":{"output_tokens":50}}\n\n`,
          `data: {"type":"message_delta","delta":{"stop_reason":"tool_use","stop_sequence":null,"safeguard_results":${JSON.stringify(safeguardResults)}},"usage":{"output_tokens":50}}\n\n`,
          `data: {"type":"message_stop"}\n\n`,
        ],
      };

      const { stream } = await model.doStream({
        prompt: TEST_PROMPT,
        providerOptions: {
          anthropic: { safeguards: [{ type: 'dangerous_tool_use' }] },
        },
      });

      const result = await convertReadableStreamToArray(stream);
      const finishPart = result.find(part => part.type === 'finish');

      expect(await server.calls[0].requestBodyJson).toMatchObject({
        safeguards: [{ type: 'dangerous_tool_use' }],
      });
      expect(finishPart?.finishReason).toEqual({
        unified: 'tool-calls',
        raw: 'tool_use',
      });
      expect(finishPart?.providerMetadata?.anthropic?.safeguardResults).toEqual(
        safeguardResults,
      );
    });

    it('should omit safeguardResults when no message_delta carries them', async () => {
      server.urls['https://api.anthropic.com/v1/messages'].response = {
        type: 'stream-chunks',
        chunks: [
          `data: {"type":"message_start","message":{"id":"msg_01KfpJoAEabmH2iHRRFjQMAG","type":"message","role":"assistant","content":[],"model":"claude-3-haiku-20240307","stop_reason":null,"stop_sequence":null,"usage":{"input_tokens":17,"output_tokens":1}}}\n\n`,
          `data: {"type":"message_delta","delta":{"stop_reason":"end_turn","stop_sequence":null,"safeguard_results":null},"usage":{"output_tokens":50}}\n\n`,
          `data: {"type":"message_stop"}\n\n`,
        ],
      };

      const { stream } = await model.doStream({ prompt: TEST_PROMPT });

      const result = await convertReadableStreamToArray(stream);
      const finishPart = result.find(part => part.type === 'finish');

      expect(finishPart?.providerMetadata?.anthropic).not.toHaveProperty(
        'safeguardResults',
      );
    });

    it('should stream compaction content blocks with provider metadata', async () => {
      prepareChunksFixtureResponse('anthropic-compaction.1');

      const { stream } = await model.doStream({
        prompt: TEST_PROMPT,
      });

      const result = await convertReadableStreamToArray(stream);

      const compactionTextStart = result.find(
        part =>
          part.type === 'text-start' &&
          part.id === '0' &&
          (part as { providerMetadata?: { anthropic?: { type?: string } } })
            .providerMetadata?.anthropic?.type === 'compaction',
      );
      expect(compactionTextStart).toBeDefined();
      expect(
        (compactionTextStart as { providerMetadata?: unknown })
          .providerMetadata,
      ).toEqual({
        anthropic: {
          type: 'compaction',
        },
      });

      const compactionDeltas = result.filter(
        part => part.type === 'text-delta' && part.id === '0',
      );
      expect(compactionDeltas.length).toBeGreaterThan(0);

      const allCompactionText = compactionDeltas
        .map(d => (d as { delta: string }).delta)
        .join('');
      expect(allCompactionText).toContain('## Summary of Conversation');
      expect(allCompactionText).toContain('React vs Vue.js');

      const regularTextStart = result.find(
        part =>
          part.type === 'text-start' &&
          part.id === '1' &&
          !(part as { providerMetadata?: unknown }).providerMetadata,
      );
      expect(regularTextStart).toBeDefined();
    });

    it('should stream complete signed on-demand compaction blocks', async () => {
      server.urls['https://api.anthropic.com/v1/messages'].response = {
        type: 'stream-chunks',
        chunks: [
          'data: {"type":"message_start","message":{"id":"msg_compaction","type":"message","role":"assistant","content":[],"model":"claude-opus-5","stop_reason":null,"stop_sequence":null,"usage":{"input_tokens":0,"output_tokens":0}}}\n\n',
          'data: {"type":"content_block_start","index":0,"content_block":{"type":"compaction","content":"Summary of the conversation.","signature":"compaction-signature"}}\n\n',
          'data: {"type":"content_block_stop","index":0}\n\n',
          'data: {"type":"message_delta","delta":{"stop_reason":"compaction","stop_sequence":null},"usage":{"output_tokens":0,"iterations":[{"type":"compaction","input_tokens":120,"output_tokens":30}]}}\n\n',
          'data: {"type":"message_stop"}\n\n',
        ],
      };

      const { stream } = await model.doStream({ prompt: TEST_PROMPT });
      const result = await convertReadableStreamToArray(stream);

      expect(result).toContainEqual({
        type: 'text-start',
        id: '0',
        providerMetadata: {
          anthropic: {
            type: 'compaction',
            signature: 'compaction-signature',
          },
        },
      });
      expect(result).toContainEqual({
        type: 'text-delta',
        id: '0',
        delta: 'Summary of the conversation.',
      });
      expect(result).toContainEqual({
        type: 'text-end',
        id: '0',
      });
      expect(result).toContainEqual(
        expect.objectContaining({
          type: 'finish',
          finishReason: {
            unified: 'other',
            raw: 'compaction',
          },
        }),
      );
    });

    it('should parse iterations from streaming compaction response', async () => {
      prepareChunksFixtureResponse('anthropic-compaction.1');

      const { stream } = await model.doStream({
        prompt: TEST_PROMPT,
      });

      const result = await convertReadableStreamToArray(stream);
      const finishPart = result.find(part => part.type === 'finish');

      expect(finishPart?.providerMetadata?.anthropic?.iterations).toEqual([
        {
          type: 'compaction',
          inputTokens: 60385,
          outputTokens: 522,
        },
        {
          type: 'message',
          inputTokens: 612,
          outputTokens: 2819,
        },
      ]);

      expect(finishPart?.usage).toMatchObject({
        inputTokens: {
          total: 60385 + 612,
        },
        outputTokens: {
          total: 522 + 2819,
        },
      });
    });

    it('should handle compaction_delta with null content', async () => {
      server.urls['https://api.anthropic.com/v1/messages'].response = {
        type: 'stream-chunks',
        chunks: [
          `data: {"type":"message_start","message":{"id":"msg_test","type":"message","role":"assistant","model":"claude-3-haiku-20240307","stop_sequence":null,"usage":{"input_tokens":100,"output_tokens":0},"content":[],"stop_reason":null}}\n\n`,
          `data: {"type":"content_block_start","index":0,"content_block":{"type":"compaction","content":null}}\n\n`,
          `data: {"type":"content_block_delta","index":0,"delta":{"type":"compaction_delta","content":null}}\n\n`,
          `data: {"type":"content_block_delta","index":0,"delta":{"type":"compaction_delta","content":"Summary of conversation."}}\n\n`,
          `data: {"type":"content_block_stop","index":0}\n\n`,
          `data: {"type":"message_delta","delta":{"stop_reason":"end_turn","stop_sequence":null},"usage":{"output_tokens":10}}\n\n`,
          `data: {"type":"message_stop"}\n\n`,
        ],
      };

      const { stream } = await model.doStream({
        prompt: TEST_PROMPT,
      });

      const result = await convertReadableStreamToArray(stream);

      // No parsing errors should occur (schema must accept null content)
      const errors = result.filter(part => part.type === 'error');
      expect(errors).toHaveLength(0);

      const compactionDeltas = result.filter(
        part => part.type === 'text-delta' && part.id === '0',
      );
      // null content delta should be skipped, only the string delta comes through
      expect(compactionDeltas).toHaveLength(1);
      expect((compactionDeltas[0] as { delta: string }).delta).toBe(
        'Summary of conversation.',
      );
    });

    it('should stream clear_tool_uses response with context_management', async () => {
      prepareChunksFixtureResponse('anthropic-clear-tool-uses.1');

      const { stream } = await model.doStream({
        prompt: TEST_PROMPT,
      });

      const result = await convertReadableStreamToArray(stream);

      const textDeltas = result.filter(
        part => part.type === 'text-delta' && part.id === '0',
      );
      expect(textDeltas.length).toBeGreaterThan(0);

      const fullText = textDeltas
        .map(d => (d as { delta: string }).delta)
        .join('');
      expect(fullText).toContain(
        "Here's a comparison of the weather in both cities",
      );

      const finishPart = result.find(part => part.type === 'finish');
      expect(
        finishPart?.providerMetadata?.anthropic?.contextManagement,
      ).toEqual({
        appliedEdits: [],
      });

      expect(finishPart?.usage).toMatchInlineSnapshot(
        {
          inputTokens: { total: 859 },
          outputTokens: { total: 122 },
        },
        `
        {
          "inputTokens": {
            "cacheRead": 0,
            "cacheWrite": 0,
            "noCache": 859,
            "total": 859,
          },
          "outputTokens": {
            "reasoning": undefined,
            "text": undefined,
            "total": 122,
          },
          "raw": {
            "cache_creation": {
              "ephemeral_1h_input_tokens": 0,
              "ephemeral_5m_input_tokens": 0,
            },
            "cache_creation_input_tokens": 0,
            "cache_read_input_tokens": 0,
            "inference_geo": "not_available",
            "input_tokens": 859,
            "output_tokens": 122,
            "service_tier": "standard",
          },
        }
      `,
      );
    });

    it('should stream clear_thinking response with thinking and text blocks', async () => {
      prepareChunksFixtureResponse('anthropic-clear-thinking.1');

      const { stream } = await model.doStream({
        prompt: TEST_PROMPT,
      });

      const result = await convertReadableStreamToArray(stream);

      const reasoningStart = result.find(
        part => part.type === 'reasoning-start',
      );
      expect(reasoningStart).toBeDefined();

      const reasoningDeltas = result.filter(
        part => part.type === 'reasoning-delta',
      );
      expect(reasoningDeltas.length).toBeGreaterThan(0);
      const fullReasoning = reasoningDeltas
        .map(d => (d as { delta: string }).delta)
        .join('');
      expect(fullReasoning).toContain('925');
      expect(fullReasoning).toContain('185');

      const signatureParts = result.filter(
        (
          part,
        ): part is LanguageModelV4StreamPart & {
          type: 'reasoning-delta';
        } =>
          part.type === 'reasoning-delta' &&
          part.providerMetadata?.anthropic != null,
      );
      expect(signatureParts).toHaveLength(1);
      expect(
        signatureParts[0].providerMetadata?.anthropic?.signature,
      ).toBeTruthy();

      const textDeltas = result.filter(
        part => part.type === 'text-delta' && part.id === '1',
      );
      expect(textDeltas.length).toBeGreaterThan(0);
      const fullText = textDeltas
        .map(d => (d as { delta: string }).delta)
        .join('');
      expect(fullText).toBe('925 ÷ 5 = 185');

      const finishPart = result.find(part => part.type === 'finish');
      expect(
        finishPart?.providerMetadata?.anthropic?.contextManagement,
      ).toEqual({
        appliedEdits: [],
      });

      expect(finishPart?.usage).toMatchInlineSnapshot(
        {
          inputTokens: { total: 69 },
          outputTokens: { total: 53 },
        },
        `
        {
          "inputTokens": {
            "cacheRead": 0,
            "cacheWrite": 0,
            "noCache": 69,
            "total": 69,
          },
          "outputTokens": {
            "reasoning": undefined,
            "text": undefined,
            "total": 53,
          },
          "raw": {
            "cache_creation": {
              "ephemeral_1h_input_tokens": 0,
              "ephemeral_5m_input_tokens": 0,
            },
            "cache_creation_input_tokens": 0,
            "cache_read_input_tokens": 0,
            "inference_geo": "not_available",
            "input_tokens": 69,
            "output_tokens": 53,
            "service_tier": "standard",
          },
        }
      `,
      );
    });

    it('should stream combined clear_thinking and clear_tool_uses response', async () => {
      prepareChunksFixtureResponse('anthropic-combined-context-editing.1');

      const { stream } = await model.doStream({
        prompt: TEST_PROMPT,
      });

      const result = await convertReadableStreamToArray(stream);

      const reasoningDeltas = result.filter(
        part =>
          part.type === 'reasoning-delta' &&
          (part as { providerMetadata?: Record<string, unknown> })
            .providerMetadata?.anthropic == null,
      );
      expect(reasoningDeltas.length).toBeGreaterThan(0);
      const fullReasoning = reasoningDeltas
        .map(d => (d as { delta: string }).delta)
        .join('');
      expect(fullReasoning).toContain('25 * 37');
      expect(fullReasoning).toContain('925');

      const signatureParts = result.filter(
        part =>
          part.type === 'reasoning-delta' &&
          (part as { providerMetadata?: Record<string, unknown> })
            .providerMetadata?.anthropic != null,
      );
      expect(signatureParts).toHaveLength(1);

      const textDeltas = result.filter(
        part => part.type === 'text-delta' && part.id === '1',
      );
      expect(textDeltas.length).toBeGreaterThan(0);
      const fullText = textDeltas
        .map(d => (d as { delta: string }).delta)
        .join('');
      expect(fullText).toContain('925');

      const finishPart = result.find(part => part.type === 'finish');
      expect(
        finishPart?.providerMetadata?.anthropic?.contextManagement,
      ).toEqual({
        appliedEdits: [],
      });
    });

    it('should stream tool deltas', async () => {
      server.urls['https://api.anthropic.com/v1/messages'].response = {
        type: 'stream-chunks',
        chunks: [
          `data: {"type":"message_start","message":{"id":"msg_01GouTqNCGXzrj5LQ5jEkw67","type":"message","role":"assistant","model":"claude-3-haiku-20240307","stop_sequence":null,"usage":{"input_tokens":441,"output_tokens":2},"content":[],"stop_reason":null}            }\n\n`,
          `data: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}      }\n\n`,
          `data: {"type": "ping"}\n\n`,
          `data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Okay"}    }\n\n`,
          `data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"!"}   }\n\n`,
          `data: {"type":"content_block_stop","index":0    }\n\n`,
          `data: {"type":"content_block_start","index":1,"content_block":{"type":"tool_use","id":"toolu_01DBsB4vvYLnBDzZ5rBSxSLs","name":"test-tool","input":{}}      }\n\n`,
          `data: {"type":"content_block_delta","index":1,"delta":{"type":"input_json_delta","partial_json":""}           }\n\n`,
          `data: {"type":"content_block_delta","index":1,"delta":{"type":"input_json_delta","partial_json":"{\\"value"}              }\n\n`,
          `data: {"type":"content_block_delta","index":1,"delta":{"type":"input_json_delta","partial_json":"\\":"}      }\n\n`,
          `data: {"type":"content_block_delta","index":1,"delta":{"type":"input_json_delta","partial_json":"\\"Spark"}          }\n\n`,
          `data: {"type":"content_block_delta","index":1,"delta":{"type":"input_json_delta","partial_json":"le"}          }\n\n`,
          `data: {"type":"content_block_delta","index":1,"delta":{"type":"input_json_delta","partial_json":" Day\\"}"}               }\n\n`,
          `data: {"type":"content_block_stop","index":1              }\n\n`,
          `data: {"type":"message_delta","delta":{"stop_reason":"tool_use","stop_sequence":null},"usage":{"output_tokens":65}           }\n\n`,
          `data: {"type":"message_stop"           }\n\n`,
        ],
      };

      const { stream } = await model.doStream({
        tools: [
          {
            type: 'function',
            name: 'test-tool',
            inputSchema: {
              type: 'object',
              properties: { value: { type: 'string' } },
              required: ['value'],
              additionalProperties: false,
              $schema: 'http://json-schema.org/draft-07/schema#',
            },
          },
        ],
        prompt: TEST_PROMPT,
      });

      expect(await convertReadableStreamToArray(stream)).toMatchInlineSnapshot(`
        [
          {
            "type": "stream-start",
            "warnings": [],
          },
          {
            "id": "msg_01GouTqNCGXzrj5LQ5jEkw67",
            "modelId": "claude-3-haiku-20240307",
            "type": "response-metadata",
            "usage": {
              "inputTokens": {
                "cacheRead": 0,
                "cacheWrite": 0,
                "noCache": 441,
                "total": 441,
              },
              "outputTokens": {
                "reasoning": undefined,
                "text": undefined,
                "total": 2,
              },
              "raw": {
                "input_tokens": 441,
                "output_tokens": 2,
              },
            },
          },
          {
            "kind": "anthropic.message_start",
            "providerMetadata": {
              "anthropic": {
                "id": "msg_01GouTqNCGXzrj5LQ5jEkw67",
                "model": "claude-3-haiku-20240307",
                "usage": {
                  "input_tokens": 441,
                  "output_tokens": 2,
                },
              },
            },
            "type": "custom",
          },
          {
            "id": "0",
            "type": "text-start",
          },
          {
            "delta": "Okay",
            "id": "0",
            "type": "text-delta",
          },
          {
            "delta": "!",
            "id": "0",
            "type": "text-delta",
          },
          {
            "id": "0",
            "type": "text-end",
          },
          {
            "id": "toolu_01DBsB4vvYLnBDzZ5rBSxSLs",
            "toolName": "test-tool",
            "type": "tool-input-start",
          },
          {
            "delta": "{"value",
            "id": "toolu_01DBsB4vvYLnBDzZ5rBSxSLs",
            "type": "tool-input-delta",
          },
          {
            "delta": "":",
            "id": "toolu_01DBsB4vvYLnBDzZ5rBSxSLs",
            "type": "tool-input-delta",
          },
          {
            "delta": ""Spark",
            "id": "toolu_01DBsB4vvYLnBDzZ5rBSxSLs",
            "type": "tool-input-delta",
          },
          {
            "delta": "le",
            "id": "toolu_01DBsB4vvYLnBDzZ5rBSxSLs",
            "type": "tool-input-delta",
          },
          {
            "delta": " Day"}",
            "id": "toolu_01DBsB4vvYLnBDzZ5rBSxSLs",
            "type": "tool-input-delta",
          },
          {
            "id": "toolu_01DBsB4vvYLnBDzZ5rBSxSLs",
            "type": "tool-input-end",
          },
          {
            "input": "{"value":"Sparkle Day"}",
            "providerExecuted": undefined,
            "toolCallId": "toolu_01DBsB4vvYLnBDzZ5rBSxSLs",
            "toolName": "test-tool",
            "type": "tool-call",
          },
          {
            "finishReason": {
              "raw": "tool_use",
              "unified": "tool-calls",
            },
            "providerMetadata": {
              "anthropic": {
                "container": null,
                "contextManagement": null,
                "iterations": null,
                "stopSequence": null,
                "usage": {
                  "input_tokens": 441,
                  "output_tokens": 65,
                },
              },
            },
            "type": "finish",
            "usage": {
              "inputTokens": {
                "cacheRead": 0,
                "cacheWrite": 0,
                "noCache": 441,
                "total": 441,
              },
              "outputTokens": {
                "reasoning": undefined,
                "text": undefined,
                "total": 65,
              },
              "raw": {
                "input_tokens": 441,
                "output_tokens": 65,
              },
            },
          },
        ]
      `);
    });

    it('should forward error chunks', async () => {
      server.urls['https://api.anthropic.com/v1/messages'].response = {
        type: 'stream-chunks',
        chunks: [
          `data: {"type":"message_start","message":{"id":"msg_01KfpJoAEabmH2iHRRFjQMAG","type":"message","role":"assistant","content":[],"model":"claude-3-haiku-20240307","stop_reason":null,"stop_sequence":null,"usage":{"input_tokens":17,"output_tokens":1}}      }\n\n`,
          `data: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}          }\n\n`,
          `data: {"type": "ping"}\n\n`,
          `data: {"type":"error","error":{"type":"error","message":"test error"}}\n\n`,
        ],
      };

      const { stream } = await model.doStream({
        prompt: TEST_PROMPT,
      });

      expect(await convertReadableStreamToArray(stream)).toMatchInlineSnapshot(`
        [
          {
            "type": "stream-start",
            "warnings": [],
          },
          {
            "id": "msg_01KfpJoAEabmH2iHRRFjQMAG",
            "modelId": "claude-3-haiku-20240307",
            "type": "response-metadata",
            "usage": {
              "inputTokens": {
                "cacheRead": 0,
                "cacheWrite": 0,
                "noCache": 17,
                "total": 17,
              },
              "outputTokens": {
                "reasoning": undefined,
                "text": undefined,
                "total": 1,
              },
              "raw": {
                "input_tokens": 17,
                "output_tokens": 1,
              },
            },
          },
          {
            "kind": "anthropic.message_start",
            "providerMetadata": {
              "anthropic": {
                "id": "msg_01KfpJoAEabmH2iHRRFjQMAG",
                "model": "claude-3-haiku-20240307",
                "usage": {
                  "input_tokens": 17,
                  "output_tokens": 1,
                },
              },
            },
            "type": "custom",
          },
          {
            "id": "0",
            "type": "text-start",
          },
          {
            "error": {
              "code": undefined,
              "data": {
                "message": "test error",
                "type": "error",
              },
              "isRetryable": undefined,
              "message": "test error",
              "statusCode": undefined,
              "type": "error",
            },
            "type": "error",
          },
        ]
      `);
    });

    it('should expose the raw response headers', async () => {
      server.urls['https://api.anthropic.com/v1/messages'].response = {
        type: 'stream-chunks',
        headers: { 'test-header': 'test-value' },
        chunks: [
          `data: {"type":"message_start","message":{"id":"msg_01KfpJoAEabmH2iHRRFjQMAG","type":"message","role":"assistant","content":[],"model":"claude-3-haiku-20240307","stop_reason":null,"stop_sequence":null,"usage":{"input_tokens":17,"output_tokens":1}}}\n\n`,
          `data: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}\n\n`,
          `data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Hello, World!"}}\n\n`,
          `data: {"type":"content_block_stop","index":0}\n\n`,
          `data: {"type":"message_delta","delta":{"stop_reason":"end_turn","stop_sequence":null},"usage":{"output_tokens":227}}\n\n`,
          `data: {"type":"message_stop"}\n\n`,
        ],
      };

      const { response } = await model.doStream({
        prompt: TEST_PROMPT,
      });

      expect(response?.headers).toStrictEqual({
        // default headers:
        'content-type': 'text/event-stream',
        'cache-control': 'no-cache',
        connection: 'keep-alive',

        // custom header
        'test-header': 'test-value',
      });
    });

    it('should pass the messages and the model', async () => {
      server.urls['https://api.anthropic.com/v1/messages'].response = {
        type: 'stream-chunks',
        headers: { 'test-header': 'test-value' },
        chunks: [
          `data: {"type":"message_start","message":{"id":"msg_01KfpJoAEabmH2iHRRFjQMAG","type":"message","role":"assistant","content":[],"model":"claude-3-haiku-20240307","stop_reason":null,"stop_sequence":null,"usage":{"input_tokens":17,"output_tokens":1}}}\n\n`,
          `data: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}\n\n`,
          `data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Hello, World!"}}\n\n`,
          `data: {"type":"content_block_stop","index":0}\n\n`,
          `data: {"type":"message_delta","delta":{"stop_reason":"end_turn","stop_sequence":null},"usage":{"output_tokens":227}}\n\n`,
          `data: {"type":"message_stop"}\n\n`,
        ],
      };

      await model.doStream({
        prompt: TEST_PROMPT,
      });

      expect(await server.calls[0].requestBodyJson).toStrictEqual({
        stream: true,
        model: 'claude-3-haiku-20240307',
        max_tokens: 4096, // default value
        messages: [
          { role: 'user', content: [{ type: 'text', text: 'Hello' }] },
        ],
      });
    });

    it('should pass headers', async () => {
      server.urls['https://api.anthropic.com/v1/messages'].response = {
        type: 'stream-chunks',
        headers: { 'test-header': 'test-value' },
        chunks: [
          `data: {"type":"message_start","message":{"id":"msg_01KfpJoAEabmH2iHRRFjQMAG","type":"message","role":"assistant","content":[],"model":"claude-3-haiku-20240307","stop_reason":null,"stop_sequence":null,"usage":{"input_tokens":17,"output_tokens":1}}}\n\n`,
          `data: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}\n\n`,
          `data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Hello, World!"}}\n\n`,
          `data: {"type":"content_block_stop","index":0}\n\n`,
          `data: {"type":"message_delta","delta":{"stop_reason":"end_turn","stop_sequence":null},"usage":{"output_tokens":227}}\n\n`,
          `data: {"type":"message_stop"}\n\n`,
        ],
      };

      const provider = createAnthropic({
        apiKey: 'test-api-key',
        headers: {
          'Custom-Provider-Header': 'provider-header-value',
        },
      });

      await provider('claude-3-haiku-20240307').doStream({
        prompt: TEST_PROMPT,
        headers: {
          'Custom-Request-Header': 'request-header-value',
        },
      });

      expect(server.calls[0].requestHeaders).toMatchInlineSnapshot(`
        {
          "anthropic-version": "2023-06-01",
          "content-type": "application/json",
          "custom-provider-header": "provider-header-value",
          "custom-request-header": "request-header-value",
          "x-api-key": "test-api-key",
        }
      `);
    });

    it('should merge custom anthropic-beta headers without legacy fine-grained-tool-streaming beta', async () => {
      server.urls['https://api.anthropic.com/v1/messages'].response = {
        type: 'stream-chunks',
        chunks: [
          `data: {"type":"message_start","message":{"id":"msg_01KfpJoAEabmH2iHRRFjQMAG","type":"message","role":"assistant","content":[],"model":"claude-3-haiku-20240307","stop_reason":null,"stop_sequence":null,"usage":{"input_tokens":17,"output_tokens":1}}}\n\n`,
          `data: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}\n\n`,
          `data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Hello, World!"}}\n\n`,
          `data: {"type":"content_block_stop","index":0}\n\n`,
          `data: {"type":"message_delta","delta":{"stop_reason":"end_turn","stop_sequence":null},"usage":{"output_tokens":227}}\n\n`,
          `data: {"type":"message_stop"}\n\n`,
        ],
      };

      const provider = createAnthropic({
        apiKey: 'test-api-key',
        headers: { 'anthropic-beta': 'CONFIG-beta1,config-beta2' },
      });

      await provider('claude-3-haiku-20240307').doStream({
        prompt: TEST_PROMPT,
        headers: { 'anthropic-beta': 'REQUEST-beta1,request-beta2' },
      });

      expect(
        server.calls[0].requestHeaders['anthropic-beta'],
      ).toMatchInlineSnapshot(
        `"config-beta1,config-beta2,request-beta1,request-beta2"`,
      );
    });

    it('should default to per-tool eager_input_streaming on streaming requests and not send the legacy beta header', async () => {
      server.urls['https://api.anthropic.com/v1/messages'].response = {
        type: 'stream-chunks',
        chunks: [
          `data: {"type":"message_start","message":{"id":"msg_1","type":"message","role":"assistant","content":[],"model":"claude-3-haiku-20240307","stop_reason":null,"stop_sequence":null,"usage":{"input_tokens":1,"output_tokens":1}}}\n\n`,
          `data: {"type":"message_delta","delta":{"stop_reason":"end_turn","stop_sequence":null},"usage":{"output_tokens":1}}\n\n`,
          `data: {"type":"message_stop"}\n\n`,
        ],
      };

      const provider = createAnthropic({ apiKey: 'test-api-key' });
      await provider('claude-3-haiku-20240307').doStream({
        prompt: TEST_PROMPT,
        tools: [
          {
            type: 'function',
            name: 'get_weather',
            description: 'Get weather',
            inputSchema: { type: 'object', properties: {} },
          },
        ],
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body.tools[0].eager_input_streaming).toBe(true);
      expect(server.calls[0].requestHeaders['anthropic-beta']).toBeUndefined();
    });

    it('should not add eager_input_streaming when toolStreaming is explicitly false', async () => {
      server.urls['https://api.anthropic.com/v1/messages'].response = {
        type: 'stream-chunks',
        chunks: [
          `data: {"type":"message_start","message":{"id":"msg_1","type":"message","role":"assistant","content":[],"model":"claude-3-haiku-20240307","stop_reason":null,"stop_sequence":null,"usage":{"input_tokens":1,"output_tokens":1}}}\n\n`,
          `data: {"type":"message_delta","delta":{"stop_reason":"end_turn","stop_sequence":null},"usage":{"output_tokens":1}}\n\n`,
          `data: {"type":"message_stop"}\n\n`,
        ],
      };

      const provider = createAnthropic({ apiKey: 'test-api-key' });
      await provider('claude-3-haiku-20240307').doStream({
        prompt: TEST_PROMPT,
        providerOptions: { anthropic: { toolStreaming: false } },
        tools: [
          {
            type: 'function',
            name: 'get_weather',
            description: 'Get weather',
            inputSchema: { type: 'object', properties: {} },
          },
        ],
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body.tools[0].eager_input_streaming).toBeUndefined();
    });

    it('should not default eager_input_streaming on non-streaming (generate) calls', async () => {
      server.urls['https://api.anthropic.com/v1/messages'].response = {
        type: 'json-value',
        body: {
          id: 'msg_1',
          type: 'message',
          role: 'assistant',
          content: [{ type: 'text', text: 'ok' }],
          model: 'claude-3-haiku-20240307',
          stop_reason: 'end_turn',
          stop_sequence: null,
          usage: { input_tokens: 1, output_tokens: 1 },
        },
      };

      const provider = createAnthropic({ apiKey: 'test-api-key' });
      await provider('claude-3-haiku-20240307').doGenerate({
        prompt: TEST_PROMPT,
        tools: [
          {
            type: 'function',
            name: 'get_weather',
            description: 'Get weather',
            inputSchema: { type: 'object', properties: {} },
          },
        ],
      });

      const body = await server.calls[0].requestBodyJson;
      expect(body.tools[0].eager_input_streaming).toBeUndefined();
    });

    it('should include providerOptions.anthropic.anthropicBeta in anthropic-beta header', async () => {
      server.urls['https://api.anthropic.com/v1/messages'].response = {
        type: 'stream-chunks',
        chunks: [
          `data: {"type":"message_start","message":{"id":"msg_1","type":"message","role":"assistant","content":[],"model":"claude-3-haiku-20240307","stop_reason":null,"stop_sequence":null,"usage":{"input_tokens":17,"output_tokens":1}}}\n\n`,
          `data: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}\n\n`,
          `data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Hello"}}\n\n`,
          `data: {"type":"content_block_stop","index":0}\n\n`,
          `data: {"type":"message_delta","delta":{"stop_reason":"end_turn","stop_sequence":null},"usage":{"output_tokens":5}}\n\n`,
          `data: {"type":"message_stop"}\n\n`,
        ],
      };

      const provider = createAnthropic({ apiKey: 'test-api-key' });

      await provider('claude-3-haiku-20240307').doStream({
        prompt: TEST_PROMPT,
        providerOptions: {
          anthropic: {
            anthropicBeta: ['my-beta-2025-01-01', 'another-beta-2025-06-01'],
          } satisfies AnthropicLanguageModelOptions,
        },
      });

      expect(server.calls[0].requestHeaders['anthropic-beta']).toContain(
        'my-beta-2025-01-01',
      );
      expect(server.calls[0].requestHeaders['anthropic-beta']).toContain(
        'another-beta-2025-06-01',
      );
    });

    it('should support cache control', async () => {
      server.urls['https://api.anthropic.com/v1/messages'].response = {
        type: 'stream-chunks',
        chunks: [
          `data: {"type":"message_start","message":{"id":"msg_01KfpJoAEabmH2iHRRFjQMAG","type":"message","role":"assistant","content":[],` +
            `"model":"claude-3-haiku-20240307","stop_reason":null,"stop_sequence":null,"usage":` +
            // send cache output tokens:
            `{"input_tokens":17,"output_tokens":1,"cache_creation_input_tokens":10,"cache_read_input_tokens":5}}      }\n\n`,
          `data: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}          }\n\n`,
          `data: {"type": "ping"}\n\n`,
          `data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Hello"}              }\n\n`,
          `data: {"type":"content_block_stop","index":0             }\n\n`,
          `data: {"type":"message_delta","delta":{"stop_reason":"end_turn","stop_sequence":null},"usage":{"output_tokens":227}          }\n\n`,
          `data: {"type":"message_stop"           }\n\n`,
        ],
      };

      const model = provider('claude-3-haiku-20240307');

      const { stream } = await model.doStream({
        prompt: TEST_PROMPT,
      });

      expect(await convertReadableStreamToArray(stream)).toMatchInlineSnapshot(`
        [
          {
            "type": "stream-start",
            "warnings": [],
          },
          {
            "id": "msg_01KfpJoAEabmH2iHRRFjQMAG",
            "modelId": "claude-3-haiku-20240307",
            "type": "response-metadata",
            "usage": {
              "inputTokens": {
                "cacheRead": 5,
                "cacheWrite": 10,
                "noCache": 17,
                "total": 32,
              },
              "outputTokens": {
                "reasoning": undefined,
                "text": undefined,
                "total": 1,
              },
              "raw": {
                "cache_creation_input_tokens": 10,
                "cache_read_input_tokens": 5,
                "input_tokens": 17,
                "output_tokens": 1,
              },
            },
          },
          {
            "kind": "anthropic.message_start",
            "providerMetadata": {
              "anthropic": {
                "id": "msg_01KfpJoAEabmH2iHRRFjQMAG",
                "model": "claude-3-haiku-20240307",
                "usage": {
                  "cache_creation_input_tokens": 10,
                  "cache_read_input_tokens": 5,
                  "input_tokens": 17,
                  "output_tokens": 1,
                },
              },
            },
            "type": "custom",
          },
          {
            "id": "0",
            "type": "text-start",
          },
          {
            "delta": "Hello",
            "id": "0",
            "type": "text-delta",
          },
          {
            "id": "0",
            "type": "text-end",
          },
          {
            "finishReason": {
              "raw": "end_turn",
              "unified": "stop",
            },
            "providerMetadata": {
              "anthropic": {
                "container": null,
                "contextManagement": null,
                "iterations": null,
                "stopSequence": null,
                "usage": {
                  "cache_creation_input_tokens": 10,
                  "cache_read_input_tokens": 5,
                  "input_tokens": 17,
                  "output_tokens": 227,
                },
              },
            },
            "type": "finish",
            "usage": {
              "inputTokens": {
                "cacheRead": 5,
                "cacheWrite": 10,
                "noCache": 17,
                "total": 32,
              },
              "outputTokens": {
                "reasoning": undefined,
                "text": undefined,
                "total": 227,
              },
              "raw": {
                "cache_creation_input_tokens": 10,
                "cache_read_input_tokens": 5,
                "input_tokens": 17,
                "output_tokens": 227,
              },
            },
          },
        ]
      `);
    });

    it('should support cache control and return extra fields in provider metadata', async () => {
      server.urls['https://api.anthropic.com/v1/messages'].response = {
        type: 'stream-chunks',
        chunks: [
          `data: {"type":"message_start","message":{"id":"msg_01KfpJoAEabmH2iHRRFjQMAG","type":"message","role":"assistant","content":[],` +
            `"model":"claude-3-haiku-20240307","stop_reason":null,"stop_sequence":null,"usage":` +
            // send cache output tokens:
            `{"input_tokens":17,"output_tokens":1,"cache_creation_input_tokens":10,"cache_read_input_tokens":5,"cache_creation":{"ephemeral_5m_input_tokens":0,"ephemeral_1h_input_tokens":10}}}}\n\n`,
          `data: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}          }\n\n`,
          `data: {"type": "ping"}\n\n`,
          `data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Hello"}              }\n\n`,
          `data: {"type":"content_block_stop","index":0             }\n\n`,
          `data: {"type":"message_delta","delta":{"stop_reason":"end_turn","stop_sequence":null},"usage":{"output_tokens":227}          }\n\n`,
          `data: {"type":"message_stop"           }\n\n`,
        ],
      };

      const model = provider('claude-3-haiku-20240307');

      const { stream } = await model.doStream({
        prompt: TEST_PROMPT,
      });

      expect(await convertReadableStreamToArray(stream)).toMatchInlineSnapshot(`
        [
          {
            "type": "stream-start",
            "warnings": [],
          },
          {
            "id": "msg_01KfpJoAEabmH2iHRRFjQMAG",
            "modelId": "claude-3-haiku-20240307",
            "type": "response-metadata",
            "usage": {
              "inputTokens": {
                "cacheRead": 5,
                "cacheWrite": 10,
                "noCache": 17,
                "total": 32,
              },
              "outputTokens": {
                "reasoning": undefined,
                "text": undefined,
                "total": 1,
              },
              "raw": {
                "cache_creation": {
                  "ephemeral_1h_input_tokens": 10,
                  "ephemeral_5m_input_tokens": 0,
                },
                "cache_creation_input_tokens": 10,
                "cache_read_input_tokens": 5,
                "input_tokens": 17,
                "output_tokens": 1,
              },
            },
          },
          {
            "kind": "anthropic.message_start",
            "providerMetadata": {
              "anthropic": {
                "id": "msg_01KfpJoAEabmH2iHRRFjQMAG",
                "model": "claude-3-haiku-20240307",
                "usage": {
                  "cache_creation": {
                    "ephemeral_1h_input_tokens": 10,
                    "ephemeral_5m_input_tokens": 0,
                  },
                  "cache_creation_input_tokens": 10,
                  "cache_read_input_tokens": 5,
                  "input_tokens": 17,
                  "output_tokens": 1,
                },
              },
            },
            "type": "custom",
          },
          {
            "id": "0",
            "type": "text-start",
          },
          {
            "delta": "Hello",
            "id": "0",
            "type": "text-delta",
          },
          {
            "id": "0",
            "type": "text-end",
          },
          {
            "finishReason": {
              "raw": "end_turn",
              "unified": "stop",
            },
            "providerMetadata": {
              "anthropic": {
                "container": null,
                "contextManagement": null,
                "iterations": null,
                "stopSequence": null,
                "usage": {
                  "cache_creation": {
                    "ephemeral_1h_input_tokens": 10,
                    "ephemeral_5m_input_tokens": 0,
                  },
                  "cache_creation_input_tokens": 10,
                  "cache_read_input_tokens": 5,
                  "input_tokens": 17,
                  "output_tokens": 227,
                },
              },
            },
            "type": "finish",
            "usage": {
              "inputTokens": {
                "cacheRead": 5,
                "cacheWrite": 10,
                "noCache": 17,
                "total": 32,
              },
              "outputTokens": {
                "reasoning": undefined,
                "text": undefined,
                "total": 227,
              },
              "raw": {
                "cache_creation": {
                  "ephemeral_1h_input_tokens": 10,
                  "ephemeral_5m_input_tokens": 0,
                },
                "cache_creation_input_tokens": 10,
                "cache_read_input_tokens": 5,
                "input_tokens": 17,
                "output_tokens": 227,
              },
            },
          },
        ]
      `);
    });

    it('should support cache tokens in message_delta event', async () => {
      server.urls['https://api.anthropic.com/v1/messages'].response = {
        type: 'stream-chunks',
        chunks: [
          `data: {"type":"message_start","message":{"id":"msg_01KfpJoAEabmH2iHRRFjQMAG","type":"message","role":"assistant","content":[],"model":"claude-3-haiku-20240307","stop_reason":null,"stop_sequence":null,"usage":{"input_tokens":17,"output_tokens":1}}}\n\n`,
          `data: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}\n\n`,
          `data: {"type": "ping"}\n\n`,
          `data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Hello"}}\n\n`,
          `data: {"type":"content_block_stop","index":0}\n\n`,
          // cache tokens sent in message_delta:
          `data: {"type":"message_delta","delta":{"stop_reason":"end_turn","stop_sequence":null},"usage":{"output_tokens":227,"cache_creation_input_tokens":10,"cache_read_input_tokens":5}}\n\n`,
          `data: {"type":"message_stop"}\n\n`,
        ],
      };

      const model = provider('claude-3-haiku-20240307');

      const { stream } = await model.doStream({
        prompt: TEST_PROMPT,
      });

      expect(await convertReadableStreamToArray(stream)).toMatchInlineSnapshot(`
        [
          {
            "type": "stream-start",
            "warnings": [],
          },
          {
            "id": "msg_01KfpJoAEabmH2iHRRFjQMAG",
            "modelId": "claude-3-haiku-20240307",
            "type": "response-metadata",
            "usage": {
              "inputTokens": {
                "cacheRead": 0,
                "cacheWrite": 0,
                "noCache": 17,
                "total": 17,
              },
              "outputTokens": {
                "reasoning": undefined,
                "text": undefined,
                "total": 1,
              },
              "raw": {
                "input_tokens": 17,
                "output_tokens": 1,
              },
            },
          },
          {
            "kind": "anthropic.message_start",
            "providerMetadata": {
              "anthropic": {
                "id": "msg_01KfpJoAEabmH2iHRRFjQMAG",
                "model": "claude-3-haiku-20240307",
                "usage": {
                  "input_tokens": 17,
                  "output_tokens": 1,
                },
              },
            },
            "type": "custom",
          },
          {
            "id": "0",
            "type": "text-start",
          },
          {
            "delta": "Hello",
            "id": "0",
            "type": "text-delta",
          },
          {
            "id": "0",
            "type": "text-end",
          },
          {
            "finishReason": {
              "raw": "end_turn",
              "unified": "stop",
            },
            "providerMetadata": {
              "anthropic": {
                "container": null,
                "contextManagement": null,
                "iterations": null,
                "stopSequence": null,
                "usage": {
                  "cache_creation_input_tokens": 10,
                  "cache_read_input_tokens": 5,
                  "input_tokens": 17,
                  "output_tokens": 227,
                },
              },
            },
            "type": "finish",
            "usage": {
              "inputTokens": {
                "cacheRead": 5,
                "cacheWrite": 10,
                "noCache": 17,
                "total": 32,
              },
              "outputTokens": {
                "reasoning": undefined,
                "text": undefined,
                "total": 227,
              },
              "raw": {
                "cache_creation_input_tokens": 10,
                "cache_read_input_tokens": 5,
                "input_tokens": 17,
                "output_tokens": 227,
              },
            },
          },
        ]
      `);
    });

    it('should send request body', async () => {
      server.urls['https://api.anthropic.com/v1/messages'].response = {
        type: 'stream-chunks',
        headers: { 'test-header': 'test-value' },
        chunks: [
          `data: {"type":"message_start","message":{"id":"msg_01KfpJoAEabmH2iHRRFjQMAG","type":"message","role":"assistant","content":[],"model":"claude-3-haiku-20240307","stop_reason":null,"stop_sequence":null,"usage":{"input_tokens":17,"output_tokens":1}}}\n\n`,
          `data: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}\n\n`,
          `data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Hello, World!"}}\n\n`,
          `data: {"type":"content_block_stop","index":0}\n\n`,
          `data: {"type":"message_delta","delta":{"stop_reason":"end_turn","stop_sequence":null},"usage":{"output_tokens":227}}\n\n`,
          `data: {"type":"message_stop"}\n\n`,
        ],
      };

      const { request } = await model.doStream({
        prompt: TEST_PROMPT,
      });

      expect(request).toMatchInlineSnapshot(`
        {
          "body": {
            "max_tokens": 4096,
            "messages": [
              {
                "content": [
                  {
                    "cache_control": undefined,
                    "text": "Hello",
                    "type": "text",
                  },
                ],
                "role": "user",
              },
            ],
            "model": "claude-3-haiku-20240307",
            "stop_sequences": undefined,
            "stream": true,
            "system": undefined,
            "temperature": undefined,
            "tool_choice": undefined,
            "tools": undefined,
            "top_k": undefined,
            "top_p": undefined,
          },
        }
      `);
    });

    it('should handle handle stop_reason:pause_turn', async () => {
      server.urls['https://api.anthropic.com/v1/messages'].response = {
        type: 'stream-chunks',
        chunks: [
          `data: {"type":"message_start","message":{"id":"msg_01KfpJoAEabmH2iHRRFjQMAG","type":"message","role":"assistant","content":[],"model":"claude-3-haiku-20240307","stop_reason":null,"stop_sequence":null,"usage":{"input_tokens":17,"output_tokens":1}}}\n\n`,
          `data: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}\n\n`,
          `data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Hello"}}\n\n`,
          `data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":", "}}\n\n`,
          `data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"World!"}}\n\n`,
          `data: {"type":"content_block_stop","index":0}\n\n`,
          `data: {"type":"message_delta","delta":{"stop_reason":"pause_turn","stop_sequence":null},"usage":{"output_tokens":227}}\n\n`,
          `data: {"type":"message_stop"}\n\n`,
        ],
      };

      const result = await model.doStream({
        prompt: TEST_PROMPT,
      });

      // consume stream
      const chunks = await convertReadableStreamToArray(result.stream);

      expect(chunks.filter(chunk => chunk.type === 'finish'))
        .toMatchInlineSnapshot(`
          [
            {
              "finishReason": {
                "raw": "pause_turn",
                "unified": "stop",
              },
              "providerMetadata": {
                "anthropic": {
                  "container": null,
                  "contextManagement": null,
                  "iterations": null,
                  "stopSequence": null,
                  "usage": {
                    "input_tokens": 17,
                    "output_tokens": 227,
                  },
                },
              },
              "type": "finish",
              "usage": {
                "inputTokens": {
                  "cacheRead": 0,
                  "cacheWrite": 0,
                  "noCache": 17,
                  "total": 17,
                },
                "outputTokens": {
                  "reasoning": undefined,
                  "text": undefined,
                  "total": 227,
                },
                "raw": {
                  "input_tokens": 17,
                  "output_tokens": 227,
                },
              },
            },
          ]
        `);
    });

    it('should include stop_sequence in provider metadata', async () => {
      server.urls['https://api.anthropic.com/v1/messages'].response = {
        type: 'stream-chunks',
        chunks: [
          `data: {"type":"message_start","message":{"id":"msg_01KfpJoAEabmH2iHRRFjQMAG","type":"message","role":"assistant","content":[],"model":"claude-3-haiku-20240307","stop_reason":null,"stop_sequence":null,"usage":{"input_tokens":17,"output_tokens":1}}}\n\n`,
          `data: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}\n\n`,
          `data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Hello"}}\n\n`,
          `data: {"type":"content_block_stop","index":0}\n\n`,
          `data: {"type":"message_delta","delta":{"stop_reason":"stop_sequence","stop_sequence":"STOP"},"usage":{"output_tokens":227}}\n\n`,
          `data: {"type":"message_stop"}\n\n`,
        ],
      };

      const result = await model.doStream({
        prompt: TEST_PROMPT,
        stopSequences: ['STOP'],
      });

      const chunks = await convertReadableStreamToArray(result.stream);

      expect(chunks.filter(chunk => chunk.type === 'finish'))
        .toMatchInlineSnapshot(`
          [
            {
              "finishReason": {
                "raw": "stop_sequence",
                "unified": "stop",
              },
              "providerMetadata": {
                "anthropic": {
                  "container": null,
                  "contextManagement": null,
                  "iterations": null,
                  "stopSequence": "STOP",
                  "usage": {
                    "input_tokens": 17,
                    "output_tokens": 227,
                  },
                },
              },
              "type": "finish",
              "usage": {
                "inputTokens": {
                  "cacheRead": 0,
                  "cacheWrite": 0,
                  "noCache": 17,
                  "total": 17,
                },
                "outputTokens": {
                  "reasoning": undefined,
                  "text": undefined,
                  "total": 227,
                },
                "raw": {
                  "input_tokens": 17,
                  "output_tokens": 227,
                },
              },
            },
          ]
        `);
    });

    it.each(
      [undefined, false, true].flatMap(includePings =>
        [false, true].flatMap(includeRawChunks =>
          ['anthropic', 'vertex'].map(providerKey => ({
            includePings,
            includeRawChunks,
            providerKey,
          })),
        ),
      ),
    )(
      'only emits typed pings when enabled ($includePings, raw: $includeRawChunks, key: $providerKey)',
      async ({ includePings, includeRawChunks, providerKey }) => {
        server.urls['https://api.anthropic.com/v1/messages'].response = {
          type: 'stream-chunks',
          chunks: [
            `data: {"type":"message_start","message":{"id":"msg_01KfpJoAEabmH2iHRRFjQMAG","type":"message","role":"assistant","content":[],"model":"claude-3-haiku-20240307","stop_reason":null,"stop_sequence":null,"usage":{"input_tokens":17,"output_tokens":1}}}\n\n`,
            `data: {"type":"ping"}\n\n`,
            `data: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}\n\n`,
            `data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Hello"}}\n\n`,
            `data: {"type":"content_block_stop","index":0}\n\n`,
            `data: {"type":"message_delta","delta":{"stop_reason":"end_turn","stop_sequence":null},"usage":{"output_tokens":2}}\n\n`,
            `data: {"type":"message_stop"}\n\n`,
          ],
        };

        const currentModel =
          providerKey === 'anthropic'
            ? model
            : new AnthropicLanguageModel('claude-3-haiku-20240307', {
                provider: 'vertex.anthropic',
                baseURL: 'https://api.anthropic.com/v1',
                headers: {},
              });
        const { stream } = await currentModel.doStream({
          prompt: TEST_PROMPT,
          includeRawChunks,
          providerOptions: { [providerKey]: { includePings } },
        });

        const chunks = await convertReadableStreamToArray(stream);

        expect(chunks.filter(chunk => chunk.type === 'ping')).toEqual(
          includePings ? [{ type: 'ping' }] : [],
        );
        expect(await server.calls[0].requestBodyJson).not.toHaveProperty(
          'includePings',
        );
        expect(
          chunks.filter(
            chunk =>
              chunk.type === 'raw' &&
              chunk.rawValue != null &&
              typeof chunk.rawValue === 'object' &&
              'type' in chunk.rawValue &&
              chunk.rawValue.type === 'ping',
          ),
        ).toHaveLength(includeRawChunks ? 1 : 0);
      },
    );

    describe('raw chunks', () => {
      it('should include raw chunks when includeRawChunks is enabled', async () => {
        server.urls['https://api.anthropic.com/v1/messages'].response = {
          type: 'stream-chunks',
          chunks: [
            `data: {"type":"message_start","message":{"id":"msg_01KfpJoAEabmH2iHRRFjQMAG","type":"message","role":"assistant","content":[],"model":"claude-3-haiku-20240307","stop_reason":null,"stop_sequence":null,"usage":{"input_tokens":17,"output_tokens":1}}}\n\n`,
            `data: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}\n\n`,
            `data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Hello"}}\n\n`,
            `data: {"type":"content_block_stop","index":0}\n\n`,
            `data: {"type":"message_delta","delta":{"stop_reason":"end_turn","stop_sequence":null},"usage":{"output_tokens":227}}\n\n`,
            `data: {"type":"message_stop"}\n\n`,
          ],
        };

        const { stream } = await model.doStream({
          prompt: TEST_PROMPT,
          includeRawChunks: true,
        });

        const chunks = await convertReadableStreamToArray(stream);

        expect(chunks.filter(chunk => chunk.type === 'raw'))
          .toMatchInlineSnapshot(`
        [
          {
            "rawValue": {
              "message": {
                "content": [],
                "id": "msg_01KfpJoAEabmH2iHRRFjQMAG",
                "model": "claude-3-haiku-20240307",
                "role": "assistant",
                "stop_reason": null,
                "stop_sequence": null,
                "type": "message",
                "usage": {
                  "input_tokens": 17,
                  "output_tokens": 1,
                },
              },
              "type": "message_start",
            },
            "type": "raw",
          },
          {
            "rawValue": {
              "content_block": {
                "text": "",
                "type": "text",
              },
              "index": 0,
              "type": "content_block_start",
            },
            "type": "raw",
          },
          {
            "rawValue": {
              "delta": {
                "text": "Hello",
                "type": "text_delta",
              },
              "index": 0,
              "type": "content_block_delta",
            },
            "type": "raw",
          },
          {
            "rawValue": {
              "index": 0,
              "type": "content_block_stop",
            },
            "type": "raw",
          },
          {
            "rawValue": {
              "delta": {
                "stop_reason": "end_turn",
                "stop_sequence": null,
              },
              "type": "message_delta",
              "usage": {
                "output_tokens": 227,
              },
            },
            "type": "raw",
          },
          {
            "rawValue": {
              "type": "message_stop",
            },
            "type": "raw",
          },
        ]
      `);
      });

      it('should not include raw chunks when includeRawChunks is false', async () => {
        server.urls['https://api.anthropic.com/v1/messages'].response = {
          type: 'stream-chunks',
          chunks: [
            `data: {"type":"message_start","message":{"id":"msg_01KfpJoAEabmH2iHRRFjQMAG","type":"message","role":"assistant","content":[],"model":"claude-3-haiku-20240307","stop_reason":null,"stop_sequence":null,"usage":{"input_tokens":17,"output_tokens":1}}}\n\n`,
            `data: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}\n\n`,
            `data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Hello"}}\n\n`,
            `data: {"type":"content_block_stop","index":0}\n\n`,
            `data: {"type":"message_delta","delta":{"stop_reason":"end_turn","stop_sequence":null},"usage":{"output_tokens":227}}\n\n`,
            `data: {"type":"message_stop"}\n\n`,
          ],
        };

        const { stream } = await model.doStream({
          prompt: TEST_PROMPT,
        });

        const chunks = await convertReadableStreamToArray(stream);
        expect(chunks.filter(chunk => chunk.type === 'raw')).toHaveLength(0);
      });

      it('should process PDF citation responses in streaming', async () => {
        // Create a model with predictable ID generation for testing
        const mockProvider = createAnthropic({
          apiKey: 'test-api-key',
          generateId: mockId(),
        });
        const modelWithMockId = mockProvider('claude-3-haiku-20240307');

        // Mock streaming response with PDF citations
        server.urls['https://api.anthropic.com/v1/messages'].response = {
          type: 'stream-chunks',
          chunks: [
            `data: {"type":"message_start","message":{"id":"msg_01KfpJoAEabmH2iHRRFjQMAG","type":"message","role":"assistant","content":[],"model":"claude-3-haiku-20240307","stop_reason":null,"stop_sequence":null,"usage":{"input_tokens":17,"output_tokens":1}}}\n\n`,
            `data: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}\n\n`,
            `data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Based on the document"}}\n\n`,
            `data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":", results show growth."}}\n\n`,
            `data: {"type":"content_block_delta","index":0,"delta":{"type":"citations_delta","citation":{"type":"page_location","cited_text":"Revenue increased by 25% year over year","document_index":0,"document_title":"Financial Report 2023","start_page_number":5,"end_page_number":6}}}\n\n`,
            `data: {"type":"content_block_stop","index":0}\n\n`,
            `data: {"type":"message_delta","delta":{"stop_reason":"end_turn","stop_sequence":null},"usage":{"output_tokens":227}}\n\n`,
            `data: {"type":"message_stop"}\n\n`,
          ],
        };

        const { stream } = await modelWithMockId.doStream({
          prompt: [
            {
              role: 'user',
              content: [
                {
                  type: 'file',
                  data: { type: 'data' as const, data: 'base64PDFdata' },
                  mediaType: 'application/pdf',
                  filename: 'financial-report.pdf',
                  providerOptions: {
                    anthropic: {
                      citations: { enabled: true },
                    },
                  },
                },
                {
                  type: 'text',
                  text: 'What do the results show?',
                },
              ],
            },
          ],
        });

        const result = await convertReadableStreamToArray(stream);

        expect(result).toMatchInlineSnapshot(`
          [
            {
              "type": "stream-start",
              "warnings": [],
            },
            {
              "id": "msg_01KfpJoAEabmH2iHRRFjQMAG",
              "modelId": "claude-3-haiku-20240307",
              "type": "response-metadata",
              "usage": {
                "inputTokens": {
                  "cacheRead": 0,
                  "cacheWrite": 0,
                  "noCache": 17,
                  "total": 17,
                },
                "outputTokens": {
                  "reasoning": undefined,
                  "text": undefined,
                  "total": 1,
                },
                "raw": {
                  "input_tokens": 17,
                  "output_tokens": 1,
                },
              },
            },
            {
              "kind": "anthropic.message_start",
              "providerMetadata": {
                "anthropic": {
                  "id": "msg_01KfpJoAEabmH2iHRRFjQMAG",
                  "model": "claude-3-haiku-20240307",
                  "usage": {
                    "input_tokens": 17,
                    "output_tokens": 1,
                  },
                },
              },
              "type": "custom",
            },
            {
              "id": "0",
              "type": "text-start",
            },
            {
              "delta": "Based on the document",
              "id": "0",
              "type": "text-delta",
            },
            {
              "delta": ", results show growth.",
              "id": "0",
              "type": "text-delta",
            },
            {
              "filename": "financial-report.pdf",
              "id": "id-0",
              "mediaType": "application/pdf",
              "providerMetadata": {
                "anthropic": {
                  "citedText": "Revenue increased by 25% year over year",
                  "endPageNumber": 6,
                  "startPageNumber": 5,
                },
              },
              "sourceType": "document",
              "title": "Financial Report 2023",
              "type": "source",
            },
            {
              "citations": [
                {
                  "citedText": "Revenue increased by 25% year over year",
                  "source": {
                    "filename": "financial-report.pdf",
                    "id": "0",
                    "mediaType": "application/pdf",
                    "providerMetadata": {
                      "anthropic": {
                        "cited_text": "Revenue increased by 25% year over year",
                        "document_index": 0,
                        "document_title": "Financial Report 2023",
                        "end_page_number": 6,
                        "start_page_number": 5,
                        "type": "page_location",
                      },
                    },
                    "sourceType": "document",
                    "title": "Financial Report 2023",
                    "type": "source",
                  },
                },
              ],
              "id": "0",
              "providerMetadata": {
                "anthropic": {
                  "citations": [
                    {
                      "cited_text": "Revenue increased by 25% year over year",
                      "document_index": 0,
                      "document_title": "Financial Report 2023",
                      "end_page_number": 6,
                      "start_page_number": 5,
                      "type": "page_location",
                    },
                  ],
                },
              },
              "type": "text-end",
            },
            {
              "finishReason": {
                "raw": "end_turn",
                "unified": "stop",
              },
              "providerMetadata": {
                "anthropic": {
                  "container": null,
                  "contextManagement": null,
                  "iterations": null,
                  "stopSequence": null,
                  "usage": {
                    "input_tokens": 17,
                    "output_tokens": 227,
                  },
                },
              },
              "type": "finish",
              "usage": {
                "inputTokens": {
                  "cacheRead": 0,
                  "cacheWrite": 0,
                  "noCache": 17,
                  "total": 17,
                },
                "outputTokens": {
                  "reasoning": undefined,
                  "text": undefined,
                  "total": 227,
                },
                "raw": {
                  "input_tokens": 17,
                  "output_tokens": 227,
                },
              },
            },
          ]
        `);
      });
    });

    describe('code execution file uploads', () => {
      it('should stream container upload code execution results', async () => {
        prepareChunksFixtureResponse('anthropic-code-execution-file-upload.1');

        const result = await model.doStream({
          prompt: [
            {
              role: 'user',
              content: [
                {
                  type: 'text',
                  text: 'Analyze this CSV data.',
                },
                {
                  type: 'file',
                  mediaType: 'text/csv',
                  data: {
                    type: 'reference',
                    reference: { anthropic: 'file-csv-12345' },
                  },
                  providerOptions: {
                    anthropic: {
                      containerUpload: true,
                    },
                  },
                },
              ],
            },
          ],
          tools: [
            {
              type: 'provider',
              id: 'anthropic.code_execution_20250825',
              name: 'code_execution',
              args: {},
            },
          ],
        });

        const parts = await convertReadableStreamToArray(result.stream);

        expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(`
          {
            "max_tokens": 4096,
            "messages": [
              {
                "content": [
                  {
                    "text": "Analyze this CSV data.",
                    "type": "text",
                  },
                  {
                    "file_id": "file-csv-12345",
                    "type": "container_upload",
                  },
                ],
                "role": "user",
              },
            ],
            "model": "claude-3-haiku-20240307",
            "stream": true,
            "tools": [
              {
                "name": "code_execution",
                "type": "code_execution_20250825",
              },
            ],
          }
        `);

        expect(server.calls[0].requestHeaders).toMatchInlineSnapshot(`
          {
            "anthropic-beta": "files-api-2025-04-14,code-execution-2025-08-25",
            "anthropic-version": "2023-06-01",
            "content-type": "application/json",
            "x-api-key": "test-api-key",
          }
        `);

        expect(parts).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              type: 'tool-call',
              toolCallId: 'srvtoolu_01UAM7DM8XEfNwyddFNKpVp2',
              toolName: 'code_execution',
              input: expect.stringContaining('$INPUT_DIR/sample.csv'),
              providerExecuted: true,
            }),
            expect.objectContaining({
              type: 'tool-result',
              toolCallId: 'srvtoolu_01UAM7DM8XEfNwyddFNKpVp2',
              toolName: 'code_execution',
              result: expect.objectContaining({
                type: 'text_editor_code_execution_view_result',
                content: expect.stringContaining(
                  'month,revenue,expenses,profit',
                ),
              }),
            }),
            expect.objectContaining({
              type: 'tool-call',
              toolCallId: 'srvtoolu_01P2RuXQdkVngtqpdr2dQhv2',
              toolName: 'code_execution',
              input: expect.stringContaining('python /tmp/analyze_data.py'),
              providerExecuted: true,
            }),
            expect.objectContaining({
              type: 'tool-result',
              toolCallId: 'srvtoolu_01P2RuXQdkVngtqpdr2dQhv2',
              toolName: 'code_execution',
              result: expect.objectContaining({
                type: 'bash_code_execution_result',
                stdout: expect.stringContaining('Total Profit: $35,400.00'),
              }),
            }),
            expect.objectContaining({
              type: 'finish',
              providerMetadata: {
                anthropic: expect.objectContaining({
                  container: expect.objectContaining({
                    id: 'container_011CbJQ7DqpL337rdwQ76jnu',
                  }),
                }),
              },
            }),
          ]),
        );
      });
    });

    describe('mcp servers', () => {
      it('should stream code execution tool results', async () => {
        prepareChunksFixtureResponse('anthropic-mcp.1');

        const result = await model.doStream({
          prompt: TEST_PROMPT,
          providerOptions: {
            anthropic: {
              mcpServers: [
                {
                  type: 'url',
                  name: 'echo',
                  url: 'https://echo.mcp.inevitable.fyi/mcp',
                },
              ],
            } satisfies AnthropicLanguageModelOptions,
          },
        });
        expect(
          await convertReadableStreamToArray(result.stream),
        ).toMatchSnapshot();
      });
    });

    describe('agent skills', () => {
      it('should stream code execution tool results', async () => {
        prepareChunksFixtureResponse(
          'anthropic-code-execution-20250825.pptx-skill',
        );

        const result = await model.doStream({
          prompt: TEST_PROMPT,
          tools: [
            {
              type: 'provider',
              id: 'anthropic.code_execution_20250825',
              name: 'code_execution',
              args: {},
            },
          ],
          providerOptions: {
            anthropic: {
              container: {
                skills: [{ type: 'anthropic', skillId: 'pptx' }],
              },
            } satisfies AnthropicLanguageModelOptions,
          },
        });

        expect(
          await convertReadableStreamToArray(result.stream),
        ).toMatchSnapshot();
      });

      it('should preserve the text editor discriminator for streamed skill tool calls', async () => {
        prepareChunksFixtureResponse(
          'anthropic-code-execution-20250825.pptx-skill',
        );

        const result = await model.doStream({
          prompt: TEST_PROMPT,
          tools: [
            {
              type: 'provider',
              id: 'anthropic.code_execution_20250825',
              name: 'code_execution',
              args: {},
            },
          ],
          providerOptions: {
            anthropic: {
              container: {
                skills: [{ type: 'anthropic', skillId: 'pptx' }],
              },
            } satisfies AnthropicLanguageModelOptions,
          },
        });

        const parts = await convertReadableStreamToArray(result.stream);
        const skillReadToolCall = parts.find(
          part =>
            part.type === 'tool-call' &&
            part.toolName === 'code_execution' &&
            part.input.includes('/skills/pptx/SKILL.md'),
        );

        expect(skillReadToolCall).toMatchObject({
          type: 'tool-call',
          toolName: 'code_execution',
          input:
            '{"type": "text_editor_code_execution","command": "view", "path": "/skills/pptx/SKILL.md"}',
          providerExecuted: true,
        });
      });
    });

    describe('function tool', () => {
      it('should stream tool deltas', async () => {
        server.urls['https://api.anthropic.com/v1/messages'].response = {
          type: 'stream-chunks',
          chunks: [
            `data: {"type":"message_start","message":{"id":"msg_01GouTqNCGXzrj5LQ5jEkw67","type":"message","role":"assistant","model":"claude-3-haiku-20240307","stop_sequence":null,"usage":{"input_tokens":441,"output_tokens":2},"content":[],"stop_reason":null}            }\n\n`,
            `data: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}      }\n\n`,
            `data: {"type": "ping"}\n\n`,
            `data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Okay"}    }\n\n`,
            `data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"!"}   }\n\n`,
            `data: {"type":"content_block_stop","index":0    }\n\n`,
            `data: {"type":"content_block_start","index":1,"content_block":{"type":"tool_use","id":"toolu_01DBsB4vvYLnBDzZ5rBSxSLs","name":"test-tool","input":{}}      }\n\n`,
            `data: {"type":"content_block_delta","index":1,"delta":{"type":"input_json_delta","partial_json":""}           }\n\n`,
            `data: {"type":"content_block_delta","index":1,"delta":{"type":"input_json_delta","partial_json":"{\\"value"}              }\n\n`,
            `data: {"type":"content_block_delta","index":1,"delta":{"type":"input_json_delta","partial_json":"\\":"}      }\n\n`,
            `data: {"type":"content_block_delta","index":1,"delta":{"type":"input_json_delta","partial_json":"\\"Spark"}          }\n\n`,
            `data: {"type":"content_block_delta","index":1,"delta":{"type":"input_json_delta","partial_json":"le"}          }\n\n`,
            `data: {"type":"content_block_delta","index":1,"delta":{"type":"input_json_delta","partial_json":" Day\\"}"}               }\n\n`,
            `data: {"type":"content_block_stop","index":1              }\n\n`,
            `data: {"type":"message_delta","delta":{"stop_reason":"tool_use","stop_sequence":null},"usage":{"output_tokens":65}           }\n\n`,
            `data: {"type":"message_stop"           }\n\n`,
          ],
        };

        const { stream } = await model.doStream({
          tools: [
            {
              type: 'function',
              name: 'test-tool',
              inputSchema: {
                type: 'object',
                properties: { value: { type: 'string' } },
                required: ['value'],
                additionalProperties: false,
                $schema: 'http://json-schema.org/draft-07/schema#',
              },
            },
          ],
          prompt: TEST_PROMPT,
        });

        expect(await convertReadableStreamToArray(stream))
          .toMatchInlineSnapshot(`
            [
              {
                "type": "stream-start",
                "warnings": [],
              },
              {
                "id": "msg_01GouTqNCGXzrj5LQ5jEkw67",
                "modelId": "claude-3-haiku-20240307",
                "type": "response-metadata",
                "usage": {
                  "inputTokens": {
                    "cacheRead": 0,
                    "cacheWrite": 0,
                    "noCache": 441,
                    "total": 441,
                  },
                  "outputTokens": {
                    "reasoning": undefined,
                    "text": undefined,
                    "total": 2,
                  },
                  "raw": {
                    "input_tokens": 441,
                    "output_tokens": 2,
                  },
                },
              },
              {
                "kind": "anthropic.message_start",
                "providerMetadata": {
                  "anthropic": {
                    "id": "msg_01GouTqNCGXzrj5LQ5jEkw67",
                    "model": "claude-3-haiku-20240307",
                    "usage": {
                      "input_tokens": 441,
                      "output_tokens": 2,
                    },
                  },
                },
                "type": "custom",
              },
              {
                "id": "0",
                "type": "text-start",
              },
              {
                "delta": "Okay",
                "id": "0",
                "type": "text-delta",
              },
              {
                "delta": "!",
                "id": "0",
                "type": "text-delta",
              },
              {
                "id": "0",
                "type": "text-end",
              },
              {
                "id": "toolu_01DBsB4vvYLnBDzZ5rBSxSLs",
                "toolName": "test-tool",
                "type": "tool-input-start",
              },
              {
                "delta": "{"value",
                "id": "toolu_01DBsB4vvYLnBDzZ5rBSxSLs",
                "type": "tool-input-delta",
              },
              {
                "delta": "":",
                "id": "toolu_01DBsB4vvYLnBDzZ5rBSxSLs",
                "type": "tool-input-delta",
              },
              {
                "delta": ""Spark",
                "id": "toolu_01DBsB4vvYLnBDzZ5rBSxSLs",
                "type": "tool-input-delta",
              },
              {
                "delta": "le",
                "id": "toolu_01DBsB4vvYLnBDzZ5rBSxSLs",
                "type": "tool-input-delta",
              },
              {
                "delta": " Day"}",
                "id": "toolu_01DBsB4vvYLnBDzZ5rBSxSLs",
                "type": "tool-input-delta",
              },
              {
                "id": "toolu_01DBsB4vvYLnBDzZ5rBSxSLs",
                "type": "tool-input-end",
              },
              {
                "input": "{"value":"Sparkle Day"}",
                "providerExecuted": undefined,
                "toolCallId": "toolu_01DBsB4vvYLnBDzZ5rBSxSLs",
                "toolName": "test-tool",
                "type": "tool-call",
              },
              {
                "finishReason": {
                  "raw": "tool_use",
                  "unified": "tool-calls",
                },
                "providerMetadata": {
                  "anthropic": {
                    "container": null,
                    "contextManagement": null,
                    "iterations": null,
                    "stopSequence": null,
                    "usage": {
                      "input_tokens": 441,
                      "output_tokens": 65,
                    },
                  },
                },
                "type": "finish",
                "usage": {
                  "inputTokens": {
                    "cacheRead": 0,
                    "cacheWrite": 0,
                    "noCache": 441,
                    "total": 441,
                  },
                  "outputTokens": {
                    "reasoning": undefined,
                    "text": undefined,
                    "total": 65,
                  },
                  "raw": {
                    "input_tokens": 441,
                    "output_tokens": 65,
                  },
                },
              },
            ]
          `);
      });

      it('should support tools with empty parameters in streaming', async () => {
        prepareChunksFixtureResponse('anthropic-tool-no-args');

        const result = await model.doStream({
          tools: [
            {
              type: 'function',
              name: 'test-tool',
              inputSchema: {
                type: 'object',
                properties: {},
                required: [],
                additionalProperties: false,
                $schema: 'http://json-schema.org/draft-07/schema#',
              },
            },
          ],
          prompt: TEST_PROMPT,
        });

        expect(await convertReadableStreamToArray(result.stream))
          .toMatchInlineSnapshot(`
            [
              {
                "type": "stream-start",
                "warnings": [],
              },
              {
                "id": "msg_01GE2RKp1VYsPzdFs3sS9z5S",
                "modelId": "claude-sonnet-4-5-20250929",
                "type": "response-metadata",
                "usage": {
                  "inputTokens": {
                    "cacheRead": 0,
                    "cacheWrite": 0,
                    "noCache": 565,
                    "total": 565,
                  },
                  "outputTokens": {
                    "reasoning": undefined,
                    "text": undefined,
                    "total": 7,
                  },
                  "raw": {
                    "cache_creation": {
                      "ephemeral_1h_input_tokens": 0,
                      "ephemeral_5m_input_tokens": 0,
                    },
                    "cache_creation_input_tokens": 0,
                    "cache_read_input_tokens": 0,
                    "input_tokens": 565,
                    "output_tokens": 7,
                    "service_tier": "standard",
                  },
                },
              },
              {
                "kind": "anthropic.message_start",
                "providerMetadata": {
                  "anthropic": {
                    "id": "msg_01GE2RKp1VYsPzdFs3sS9z5S",
                    "model": "claude-sonnet-4-5-20250929",
                    "usage": {
                      "cache_creation": {
                        "ephemeral_1h_input_tokens": 0,
                        "ephemeral_5m_input_tokens": 0,
                      },
                      "cache_creation_input_tokens": 0,
                      "cache_read_input_tokens": 0,
                      "input_tokens": 565,
                      "output_tokens": 7,
                      "service_tier": "standard",
                    },
                  },
                },
                "type": "custom",
              },
              {
                "id": "0",
                "type": "text-start",
              },
              {
                "delta": "I'll update the issue list for",
                "id": "0",
                "type": "text-delta",
              },
              {
                "delta": " you.",
                "id": "0",
                "type": "text-delta",
              },
              {
                "id": "0",
                "type": "text-end",
              },
              {
                "id": "toolu_01QE1WLsSVp5hy5Q3GmGTmjP",
                "toolName": "updateIssueList",
                "type": "tool-input-start",
              },
              {
                "id": "toolu_01QE1WLsSVp5hy5Q3GmGTmjP",
                "type": "tool-input-end",
              },
              {
                "input": "{}",
                "providerExecuted": undefined,
                "toolCallId": "toolu_01QE1WLsSVp5hy5Q3GmGTmjP",
                "toolName": "updateIssueList",
                "type": "tool-call",
              },
              {
                "finishReason": {
                  "raw": "tool_use",
                  "unified": "tool-calls",
                },
                "providerMetadata": {
                  "anthropic": {
                    "container": null,
                    "contextManagement": null,
                    "iterations": null,
                    "serviceTier": "standard",
                    "stopSequence": null,
                    "usage": {
                      "cache_creation": {
                        "ephemeral_1h_input_tokens": 0,
                        "ephemeral_5m_input_tokens": 0,
                      },
                      "cache_creation_input_tokens": 0,
                      "cache_read_input_tokens": 0,
                      "input_tokens": 565,
                      "output_tokens": 48,
                      "service_tier": "standard",
                    },
                  },
                },
                "type": "finish",
                "usage": {
                  "inputTokens": {
                    "cacheRead": 0,
                    "cacheWrite": 0,
                    "noCache": 565,
                    "total": 565,
                  },
                  "outputTokens": {
                    "reasoning": undefined,
                    "text": undefined,
                    "total": 48,
                  },
                  "raw": {
                    "cache_creation": {
                      "ephemeral_1h_input_tokens": 0,
                      "ephemeral_5m_input_tokens": 0,
                    },
                    "cache_creation_input_tokens": 0,
                    "cache_read_input_tokens": 0,
                    "input_tokens": 565,
                    "output_tokens": 48,
                    "service_tier": "standard",
                  },
                },
              },
            ]
          `);
      });
    });

    describe('programmatic tool calling', () => {
      it('should emit tool calls, search results, and sources from message_start content', async () => {
        const events = [
          {
            type: 'message_start',
            message: {
              id: 'msg_resumed',
              model: 'claude-opus-5-5',
              usage: { input_tokens: 1, output_tokens: 1 },
              stop_reason: 'tool_use',
              content: [
                {
                  type: 'tool_use',
                  id: 'toolu_file',
                  name: 'get_file',
                  input: { path: 'notes.txt' },
                  caller: {
                    type: 'code_execution_20260120',
                    tool_id: 'srvtoolu_code',
                  },
                },
                {
                  type: 'web_search_tool_result',
                  tool_use_id: 'srvtoolu_search',
                  content: [
                    {
                      type: 'web_search_result',
                      url: 'https://example.com',
                      title: 'Example',
                      encrypted_content: 'encrypted-result',
                    },
                  ],
                },
              ],
            },
          },
          { type: 'message_stop' },
        ];
        server.urls['https://api.anthropic.com/v1/messages'].response = {
          type: 'stream-chunks',
          chunks: events.map(event => `data: ${JSON.stringify(event)}\n\n`),
        };

        const { stream } = await createAnthropic({
          apiKey: 'test-api-key',
          generateId: () => 'source-1',
        })('claude-opus-5-5').doStream({
          prompt: TEST_PROMPT,
          includeRawChunks: true,
        });
        const parts = await convertReadableStreamToArray(stream);

        expect(
          parts.filter(part =>
            ['tool-call', 'tool-result', 'source', 'error'].includes(part.type),
          ),
        ).toEqual([
          {
            type: 'tool-call',
            toolCallId: 'toolu_file',
            toolName: 'get_file',
            input: '{"path":"notes.txt"}',
            providerMetadata: {
              anthropic: {
                caller: {
                  type: 'code_execution_20260120',
                  toolId: 'srvtoolu_code',
                },
              },
            },
          },
          {
            type: 'tool-result',
            toolCallId: 'srvtoolu_search',
            toolName: 'web_search',
            result: [
              {
                type: 'web_search_result',
                url: 'https://example.com',
                title: 'Example',
                pageAge: null,
                encryptedContent: 'encrypted-result',
              },
            ],
          },
          {
            type: 'source',
            sourceType: 'url',
            id: 'source-1',
            url: 'https://example.com',
            title: 'Example',
            providerMetadata: { anthropic: { pageAge: null } },
          },
        ]);
        expect(parts.filter(part => part.type === 'raw')).toEqual(
          events.map(rawValue => ({ type: 'raw', rawValue })),
        );
      });

      it('should include caller info when tool_use has caller field from code_execution', async () => {
        server.urls['https://api.anthropic.com/v1/messages'].response = {
          type: 'stream-chunks',
          chunks: [
            `data: {"type":"message_start","message":{"id":"msg_01Test","type":"message","role":"assistant","content":[],"model":"claude-3-haiku-20240307","stop_reason":null,"stop_sequence":null,"usage":{"input_tokens":100,"output_tokens":1}}}\n\n`,
            `data: {"type":"content_block_start","index":0,"content_block":{"type":"tool_use","id":"toolu_01Test","name":"query_database","input":{},"caller":{"type":"code_execution_20250825","tool_id":"srvtoolu_01CodeExec"}}}\n\n`,
            `data: {"type":"content_block_delta","index":0,"delta":{"type":"input_json_delta","partial_json":"{\\"sql\\""}}\n\n`,
            `data: {"type":"content_block_delta","index":0,"delta":{"type":"input_json_delta","partial_json":": \\"SELECT * FROM users\\"}"}}\n\n`,
            `data: {"type":"content_block_stop","index":0}\n\n`,
            `data: {"type":"message_delta","delta":{"stop_reason":"tool_use","stop_sequence":null},"usage":{"output_tokens":50}}\n\n`,
            `data: [DONE]\n\n`,
          ],
        };

        const { stream } = await model.doStream({
          tools: [
            {
              type: 'function',
              name: 'query_database',
              inputSchema: {
                type: 'object',
                properties: { sql: { type: 'string' } },
              },
            },
          ],
          prompt: TEST_PROMPT,
        });

        const parts = await convertReadableStreamToArray(stream);
        const toolCall = parts.find(
          (p): p is LanguageModelV4StreamPart & { type: 'tool-call' } =>
            p.type === 'tool-call',
        );

        expect(toolCall).toBeDefined();
        expect(toolCall?.input).toBe('{"sql": "SELECT * FROM users"}');
        expect(toolCall?.providerMetadata).toEqual({
          anthropic: {
            caller: {
              type: 'code_execution_20250825',
              toolId: 'srvtoolu_01CodeExec',
            },
          },
        });
      });

      it('should include caller info when tool_use has direct caller type', async () => {
        server.urls['https://api.anthropic.com/v1/messages'].response = {
          type: 'stream-chunks',
          chunks: [
            `data: {"type":"message_start","message":{"id":"msg_01Test","type":"message","role":"assistant","content":[],"model":"claude-3-haiku-20240307","stop_reason":null,"stop_sequence":null,"usage":{"input_tokens":100,"output_tokens":1}}}\n\n`,
            `data: {"type":"content_block_start","index":0,"content_block":{"type":"tool_use","id":"toolu_01Test","name":"get_weather","input":{},"caller":{"type":"direct"}}}\n\n`,
            `data: {"type":"content_block_delta","index":0,"delta":{"type":"input_json_delta","partial_json":"{\\"city\\""}}\n\n`,
            `data: {"type":"content_block_delta","index":0,"delta":{"type":"input_json_delta","partial_json":": \\"Tokyo\\"}"}}\n\n`,
            `data: {"type":"content_block_stop","index":0}\n\n`,
            `data: {"type":"message_delta","delta":{"stop_reason":"tool_use","stop_sequence":null},"usage":{"output_tokens":50}}\n\n`,
            `data: [DONE]\n\n`,
          ],
        };

        const { stream } = await model.doStream({
          tools: [
            {
              type: 'function',
              name: 'get_weather',
              inputSchema: {
                type: 'object',
                properties: { city: { type: 'string' } },
              },
            },
          ],
          prompt: TEST_PROMPT,
        });

        const parts = await convertReadableStreamToArray(stream);
        const toolCall = parts.find(
          (p): p is LanguageModelV4StreamPart & { type: 'tool-call' } =>
            p.type === 'tool-call',
        );

        expect(toolCall).toBeDefined();
        expect(toolCall?.providerMetadata).toEqual({
          anthropic: {
            caller: {
              type: 'direct',
              toolId: undefined,
            },
          },
        });
      });

      it('should use non-empty input from content_block_start for deferred tool calls', async () => {
        server.urls['https://api.anthropic.com/v1/messages'].response = {
          type: 'stream-chunks',
          chunks: [
            `data: {"type":"message_start","message":{"id":"msg_01Test","type":"message","role":"assistant","content":[],"model":"claude-3-haiku-20240307","stop_reason":null,"stop_sequence":null,"usage":{"input_tokens":100,"output_tokens":1}}}\n\n`,
            `data: {"type":"content_block_start","index":0,"content_block":{"type":"tool_use","id":"toolu_01Deferred","name":"query_database","input":{"sql":"SELECT COUNT(*) FROM orders"},"caller":{"type":"code_execution_20250825","tool_id":"srvtoolu_01CodeExec"}}}\n\n`,
            `data: {"type":"content_block_stop","index":0}\n\n`,
            `data: {"type":"message_delta","delta":{"stop_reason":"tool_use","stop_sequence":null},"usage":{"output_tokens":30}}\n\n`,
            `data: [DONE]\n\n`,
          ],
        };

        const { stream } = await model.doStream({
          tools: [
            {
              type: 'function',
              name: 'query_database',
              inputSchema: {
                type: 'object',
                properties: { sql: { type: 'string' } },
              },
            },
          ],
          prompt: TEST_PROMPT,
        });

        const parts = await convertReadableStreamToArray(stream);
        const toolCall = parts.find(
          (p): p is LanguageModelV4StreamPart & { type: 'tool-call' } =>
            p.type === 'tool-call',
        );

        expect(toolCall).toBeDefined();
        expect(toolCall?.toolCallId).toBe('toolu_01Deferred');
        expect(toolCall?.input).toBe('{"sql":"SELECT COUNT(*) FROM orders"}');
        expect(toolCall?.providerMetadata).toEqual({
          anthropic: {
            caller: {
              type: 'code_execution_20250825',
              toolId: 'srvtoolu_01CodeExec',
            },
          },
        });
      });

      it('should NOT prepend empty {} input when deltas follow content_block_start', async () => {
        server.urls['https://api.anthropic.com/v1/messages'].response = {
          type: 'stream-chunks',
          chunks: [
            `data: {"type":"message_start","message":{"id":"msg_01Test","type":"message","role":"assistant","content":[],"model":"claude-3-haiku-20240307","stop_reason":null,"stop_sequence":null,"usage":{"input_tokens":100,"output_tokens":1}}}\n\n`,
            // Note: input is {} (empty object) - this should NOT be used as initial input
            `data: {"type":"content_block_start","index":0,"content_block":{"type":"tool_use","id":"toolu_01Test","name":"get_weather","input":{}}}\n\n`,
            `data: {"type":"content_block_delta","index":0,"delta":{"type":"input_json_delta","partial_json":""}}\n\n`,
            `data: {"type":"content_block_delta","index":0,"delta":{"type":"input_json_delta","partial_json":"{\\"city\\""}}\n\n`,
            `data: {"type":"content_block_delta","index":0,"delta":{"type":"input_json_delta","partial_json":": \\"London\\"}"}}\n\n`,
            `data: {"type":"content_block_stop","index":0}\n\n`,
            `data: {"type":"message_delta","delta":{"stop_reason":"tool_use","stop_sequence":null},"usage":{"output_tokens":30}}\n\n`,
            `data: [DONE]\n\n`,
          ],
        };

        const { stream } = await model.doStream({
          tools: [
            {
              type: 'function',
              name: 'get_weather',
              inputSchema: {
                type: 'object',
                properties: { city: { type: 'string' } },
              },
            },
          ],
          prompt: TEST_PROMPT,
        });

        const parts = await convertReadableStreamToArray(stream);
        const toolCall = parts.find(
          (p): p is LanguageModelV4StreamPart & { type: 'tool-call' } =>
            p.type === 'tool-call',
        );

        expect(toolCall).toBeDefined();
        expect(toolCall?.input).toBe('{"city": "London"}');
      });

      describe('with fixture (multi-turn dice game)', () => {
        it('should stream programmatic tool calling with multiple message_start/stop sequences', async () => {
          prepareChunksFixtureResponse('anthropic-programmatic-tool-calling.1');

          const result = await model.doStream({
            prompt: TEST_PROMPT,
            tools: [
              {
                type: 'provider',
                id: 'anthropic.code_execution_20250825',
                name: 'code_execution',
                args: {},
              },
              {
                type: 'function',
                name: 'rollDie',
                inputSchema: {
                  type: 'object',
                  properties: { player: { type: 'string' } },
                },
              },
            ],
          });

          const parts = await convertReadableStreamToArray(result.stream);
          expect(parts).toMatchSnapshot();
        });

        it('should extract caller metadata from streamed tool calls', async () => {
          prepareChunksFixtureResponse('anthropic-programmatic-tool-calling.1');

          const result = await model.doStream({
            prompt: TEST_PROMPT,
            tools: [
              {
                type: 'provider',
                id: 'anthropic.code_execution_20250825',
                name: 'code_execution',
                args: {},
              },
              {
                type: 'function',
                name: 'rollDie',
                inputSchema: {
                  type: 'object',
                  properties: { player: { type: 'string' } },
                },
              },
            ],
          });

          const parts = await convertReadableStreamToArray(result.stream);
          const toolCalls = parts.filter(
            (p): p is LanguageModelV4StreamPart & { type: 'tool-call' } =>
              p.type === 'tool-call',
          );

          // Filter rollDie calls (not code_execution)
          const rollDieCalls = toolCalls.filter(
            tc => tc.toolName === 'rollDie',
          );
          expect(rollDieCalls.length).toBeGreaterThan(0);

          // Each rollDie call should have caller metadata
          for (const call of rollDieCalls) {
            expect(call.providerMetadata?.anthropic?.caller).toEqual({
              type: 'code_execution_20250825',
              toolId: expect.stringMatching(/^srvtoolu_/),
            });
          }
        });

        it('should include code_execution_tool_result in stream', async () => {
          prepareChunksFixtureResponse('anthropic-programmatic-tool-calling.1');

          const result = await model.doStream({
            prompt: TEST_PROMPT,
            tools: [
              {
                type: 'provider',
                id: 'anthropic.code_execution_20250825',
                name: 'code_execution',
                args: {},
              },
              {
                type: 'function',
                name: 'rollDie',
                inputSchema: {
                  type: 'object',
                  properties: { player: { type: 'string' } },
                },
              },
            ],
          });

          const parts = await convertReadableStreamToArray(result.stream);
          const toolResults = parts.filter(p => p.type === 'tool-result');

          // Should have code_execution result
          const codeExecResult = toolResults.find(
            tr => tr.type === 'tool-result' && tr.toolName === 'code_execution',
          );
          expect(codeExecResult).toBeDefined();
          expect(codeExecResult).toMatchObject({
            type: 'tool-result',
            toolName: 'code_execution',
          });
        });
      });
    });

    describe('code execution 20250825 tool', () => {
      it('should stream code execution tool results', async () => {
        prepareChunksFixtureResponse('anthropic-code-execution-20250825.1');

        const result = await model.doStream({
          prompt: TEST_PROMPT,
          tools: [
            {
              type: 'provider',
              id: 'anthropic.code_execution_20250825',
              name: 'code_execution',
              args: {},
            },
          ],
        });
        expect(
          await convertReadableStreamToArray(result.stream),
        ).toMatchSnapshot();
      });

      it('should include file id list in code execution tool call result.', async () => {
        prepareChunksFixtureResponse('anthropic-code-execution-20250825.2');

        const result = await model.doStream({
          prompt: TEST_PROMPT,
          tools: [
            {
              type: 'provider',
              id: 'anthropic.code_execution_20250825',
              name: 'code_execution',
              args: {},
            },
          ],
        });

        expect(
          await convertReadableStreamToArray(result.stream),
        ).toMatchSnapshot();
      });
    });

    describe('advisor tool', () => {
      let result: LanguageModelV4StreamResult;
      let parts: LanguageModelV4StreamPart[];

      beforeEach(async () => {
        prepareChunksFixtureResponse('anthropic-advisor-20250301.1');

        result = await provider('claude-sonnet-4-6').doStream({
          prompt: TEST_PROMPT,
          tools: [
            {
              type: 'provider',
              id: 'anthropic.advisor_20260301',
              name: 'advisor',
              args: { model: 'claude-opus-4-7' },
            },
          ],
        });
        parts = await convertReadableStreamToArray(result.stream);
      });

      it('should emit the advisor server_tool_use as a provider-executed tool call', () => {
        const advisorToolCall = parts.find(
          part => part.type === 'tool-call' && part.toolName === 'advisor',
        );

        expect(advisorToolCall).toMatchInlineSnapshot(`
          {
            "input": "{}",
            "providerExecuted": true,
            "toolCallId": "srvtoolu_01R6zRtm9VnRaSJUVkGK9zvM",
            "toolName": "advisor",
            "type": "tool-call",
          }
        `);
      });

      it('should emit the fully formed advisor result before executor text resumes', () => {
        const advisorToolResultIndex = parts.findIndex(
          part => part.type === 'tool-result' && part.toolName === 'advisor',
        );
        const nextTextStartIndex = parts.findIndex(
          (part, index) =>
            index > advisorToolResultIndex && part.type === 'text-start',
        );

        expect(advisorToolResultIndex).toBeGreaterThan(-1);
        expect(nextTextStartIndex).toBeGreaterThan(advisorToolResultIndex);
        expect(parts[advisorToolResultIndex]).toMatchObject({
          type: 'tool-result',
          toolCallId: 'srvtoolu_01R6zRtm9VnRaSJUVkGK9zvM',
          toolName: 'advisor',
          result: {
            type: 'advisor_result',
            text: expect.stringContaining('Concurrent Worker Pool in Go'),
          },
        });
      });

      it('should expose advisor usage iterations on the finish part', () => {
        const finishPart = parts.find(part => part.type === 'finish');

        expect(finishPart?.providerMetadata?.anthropic?.iterations)
          .toMatchInlineSnapshot(`
            [
              {
                "inputTokens": 1051,
                "outputTokens": 35,
                "type": "message",
              },
              {
                "inputTokens": 2728,
                "model": "claude-opus-4-7",
                "outputTokens": 3880,
                "type": "advisor_message",
              },
              {
                "inputTokens": 3676,
                "outputTokens": 3356,
                "type": "message",
              },
            ]
          `);
      });

      it('should stream stopReason for plaintext and redacted advisor results', async () => {
        prepareChunksFixtureResponse('anthropic-advisor-stop-reasons');

        const result = await provider('claude-sonnet-4-6').doStream({
          prompt: TEST_PROMPT,
          tools: [
            {
              type: 'provider',
              id: 'anthropic.advisor_20260301',
              name: 'advisor',
              args: { model: 'claude-opus-4-7', maxTokens: 2048 },
            },
          ],
        });
        const resultParts = await convertReadableStreamToArray(result.stream);

        expect(resultParts.filter(part => part.type === 'tool-result'))
          .toMatchInlineSnapshot(`
          [
            {
              "result": {
                "stopReason": "max_tokens",
                "text": "Partial plaintext advice.",
                "type": "advisor_result",
              },
              "toolCallId": "srvtoolu_advisor_plaintext",
              "toolName": "advisor",
              "type": "tool-result",
            },
            {
              "result": {
                "encryptedContent": "opaque-encrypted-advice",
                "stopReason": "end_turn",
                "type": "advisor_redacted_result",
              },
              "toolCallId": "srvtoolu_advisor_redacted",
              "toolName": "advisor",
              "type": "tool-result",
            },
          ]
        `);
      });
    });

    describe('code execution 20260120 tool', () => {
      it('should stream code execution tool results without beta header', async () => {
        prepareChunksFixtureResponse('anthropic-code-execution-20250825.1');

        const result = await model.doStream({
          prompt: TEST_PROMPT,
          tools: [
            {
              type: 'provider',
              id: 'anthropic.code_execution_20260120',
              name: 'code_execution',
              args: {},
            },
          ],
        });
        expect(
          await convertReadableStreamToArray(result.stream),
        ).toMatchSnapshot();
      });

      it('should preserve the complete code execution transcript when replaying streamed output', async () => {
        prepareChunksFixtureResponse(
          'anthropic-code-execution-20260120-prompt-cache.1',
        );

        const tools = [
          {
            type: 'provider' as const,
            id: 'anthropic.code_execution_20260120' as const,
            name: 'code_execution',
            args: {},
          },
        ];
        const liveResult = await provider('claude-sonnet-5').doStream({
          prompt: TEST_PROMPT,
          tools,
        });
        const parts = await convertReadableStreamToArray(liveResult.stream);
        const toolCalls = parts.filter(
          (part): part is LanguageModelV4StreamPart & { type: 'tool-call' } =>
            part.type === 'tool-call' && part.toolName === 'code_execution',
        );
        const toolResults = parts.filter(
          (part): part is LanguageModelV4StreamPart & { type: 'tool-result' } =>
            part.type === 'tool-result' && part.toolName === 'code_execution',
        );
        const text = parts
          .filter(part => part.type === 'text-delta')
          .map(part => (part.type === 'text-delta' ? part.delta : ''))
          .join('');

        expect(toolCalls).toHaveLength(2);
        expect(toolResults).toHaveLength(2);
        if (toolCalls.length !== 2 || toolResults.length !== 2) {
          throw new Error(
            'Live fixture did not contain the complete code execution transcript',
          );
        }

        prepareChunksFixtureResponse('anthropic-refusal');
        const replayResult = await provider('claude-sonnet-5').doStream({
          prompt: [
            ...TEST_PROMPT,
            {
              role: 'assistant',
              content: [
                {
                  type: 'tool-call',
                  toolCallId: toolCalls[0].toolCallId,
                  toolName: toolCalls[0].toolName,
                  input: JSON.parse(toolCalls[0].input),
                  providerExecuted: true,
                },
                {
                  type: 'tool-result',
                  toolCallId: toolResults[0].toolCallId,
                  toolName: toolResults[0].toolName,
                  output: {
                    type: 'json',
                    value: toolResults[0].result,
                  },
                },
                {
                  type: 'tool-call',
                  toolCallId: toolCalls[1].toolCallId,
                  toolName: toolCalls[1].toolName,
                  input: JSON.parse(toolCalls[1].input),
                  providerExecuted: true,
                },
                {
                  type: 'tool-result',
                  toolCallId: toolResults[1].toolCallId,
                  toolName: toolResults[1].toolName,
                  output: {
                    type: 'json',
                    value: toolResults[1].result,
                  },
                },
                { type: 'text', text },
              ],
            },
          ],
          tools,
        });
        await convertReadableStreamToArray(replayResult.stream);

        const replayRequest = await server.calls[1].requestBodyJson;
        const expectedTranscript = [
          {
            type: 'server_tool_use',
            id: 'srvtoolu_011fxGj786xCAh2kPk9GMxQw',
            name: 'bash_code_execution',
            input: {
              command: 'for n in $(seq 1 12); do echo "$n: $((n*n))"; done',
            },
          },
          {
            type: 'bash_code_execution_tool_result',
            tool_use_id: 'srvtoolu_011fxGj786xCAh2kPk9GMxQw',
            content: {
              type: 'bash_code_execution_result',
              stdout:
                '1: 1\n2: 4\n3: 9\n4: 16\n5: 25\n6: 36\n7: 49\n8: 64\n9: 81\n10: 100\n11: 121\n12: 144\n',
              stderr: '',
              return_code: 0,
              content: [],
            },
          },
          {
            type: 'server_tool_use',
            id: 'srvtoolu_013eUksWZnfcjFk1iarJsYgM',
            name: 'bash_code_execution',
            input: {
              command:
                'sum=0; for n in $(seq 1 12); do sum=$((sum + n*n)); done; echo "Sum: $sum"',
            },
          },
          {
            type: 'bash_code_execution_tool_result',
            tool_use_id: 'srvtoolu_013eUksWZnfcjFk1iarJsYgM',
            content: {
              type: 'bash_code_execution_result',
              stdout: 'Sum: 650\n',
              stderr: '',
              return_code: 0,
              content: [],
            },
          },
          {
            type: 'text',
            text: 'The sum of the squares of the numbers 1 through 12 is **650**.',
          },
        ];
        const replayedTranscript = replayRequest.messages[1].content;

        expect(replayedTranscript).toEqual(expectedTranscript);
        expect(JSON.stringify(replayedTranscript)).toBe(
          JSON.stringify(expectedTranscript),
        );
      });
    });

    describe('web fetch tool', () => {
      describe('txt response', () => {
        let result: LanguageModelV4StreamResult;

        beforeEach(async () => {
          prepareChunksFixtureResponse('anthropic-web-fetch-tool.1');

          result = await model.doStream({
            prompt: TEST_PROMPT,
            tools: [
              {
                type: 'provider',
                id: 'anthropic.web_fetch_20250910',
                name: 'web_fetch',
                args: { maxUses: 1 },
              },
            ],
          });
        });

        it('should stream web search tool results', async () => {
          expect(
            await convertReadableStreamToArray(result.stream),
          ).toMatchSnapshot();
        });
      });
    });

    describe('web fetch 20260209 tool', () => {
      describe('input provided in content_block_start', () => {
        let result: LanguageModelV4StreamResult;

        beforeEach(async () => {
          prepareChunksFixtureResponse('anthropic-web-fetch-tool-20260209.1');

          result = await model.doStream({
            prompt: TEST_PROMPT,
            tools: [
              {
                type: 'provider',
                id: 'anthropic.web_fetch_20260209',
                name: 'web_fetch',
                args: {},
              },
              {
                type: 'provider',
                id: 'anthropic.code_execution_20260120',
                name: 'code_execution',
                args: {},
              },
            ],
          });
        });

        it('should include input from content_block_start in web_fetch tool call', async () => {
          const streamArray = await convertReadableStreamToArray(result.stream);

          const toolCallEnd = streamArray.find(
            (part: any) =>
              part.type === 'tool-call' && part.toolName === 'web_fetch',
          );
          expect(toolCallEnd).toBeDefined();
          expect(toolCallEnd).toMatchObject({
            type: 'tool-call',
            toolName: 'web_fetch',
            input: '{"url":"https://example.com"}',
          });
        });

        it('should stream web fetch 20260209 tool results', async () => {
          expect(
            await convertReadableStreamToArray(result.stream),
          ).toMatchSnapshot();
        });

        it('should preserve dynamic filtering callers', async () => {
          const streamArray = await convertReadableStreamToArray(result.stream);
          const codeExecutionCall = streamArray.find(
            (part): part is LanguageModelV4StreamPart & { type: 'tool-call' } =>
              part.type === 'tool-call' && part.toolName === 'code_execution',
          );
          const webFetchCall = streamArray.find(
            (part): part is LanguageModelV4StreamPart & { type: 'tool-call' } =>
              part.type === 'tool-call' && part.toolName === 'web_fetch',
          );
          const webFetchResult = streamArray.find(
            (
              part,
            ): part is LanguageModelV4StreamPart & { type: 'tool-result' } =>
              part.type === 'tool-result' && part.toolName === 'web_fetch',
          );

          expect(
            codeExecutionCall?.providerMetadata?.anthropic?.caller,
          ).toEqual({ type: 'direct', toolId: undefined });
          expect(webFetchCall?.providerMetadata?.anthropic?.caller).toEqual({
            type: 'code_execution_20260120',
            toolId: 'srvtoolu_01LKcA5qc1HwvLQSe3cLKmcK',
          });
          expect(webFetchResult?.providerMetadata?.anthropic?.caller).toEqual({
            type: 'code_execution_20260120',
            toolId: 'srvtoolu_01LKcA5qc1HwvLQSe3cLKmcK',
          });
        });
      });
    });

    describe('web search tool', () => {
      let result: LanguageModelV4StreamResult;

      beforeEach(async () => {
        prepareChunksFixtureResponse('anthropic-web-search-tool.1');

        result = await model.doStream({
          prompt: TEST_PROMPT,
          tools: [
            {
              type: 'provider',
              id: 'anthropic.web_search_20250305',
              name: 'web_search',
              args: {
                maxUses: 1,
                userLocation: {
                  type: 'approximate',
                  country: 'US',
                },
              },
            },
          ],
        });
      });

      it('should stream web search tool results', async () => {
        expect(
          await convertReadableStreamToArray(result.stream),
        ).toMatchSnapshot();
      });
    });

    describe('tool search tool', () => {
      describe('regex variant', () => {
        let result: LanguageModelV4StreamResult;

        beforeEach(async () => {
          prepareChunksFixtureResponse('anthropic-tool-search-regex.1');

          result = await provider('claude-sonnet-4-5').doStream({
            prompt: [
              {
                role: 'user',
                content: [
                  { type: 'text', text: 'Find out weather data in SF' },
                ],
              },
            ],
            tools: [
              {
                type: 'provider',
                id: 'anthropic.tool_search_regex_20251119',
                name: 'tool_search',
                args: {},
              },
              {
                type: 'function',
                name: 'get_temp_data',
                description: 'For a location',
                inputSchema: {
                  type: 'object',
                  properties: {
                    location: { type: 'string' },
                    unit: { type: 'string', enum: ['celsius', 'fahrenheit'] },
                  },
                },
                providerOptions: {
                  anthropic: { deferLoading: true },
                },
              },
            ],
          });
        });

        it('should stream tool search regex results', async () => {
          expect(
            await convertReadableStreamToArray(result.stream),
          ).toMatchSnapshot();
        });
      });

      describe('bm25 variant', () => {
        let result: LanguageModelV4StreamResult;

        beforeEach(async () => {
          prepareChunksFixtureResponse('anthropic-tool-search-bm25.1');

          result = await provider('claude-sonnet-4-5').doStream({
            prompt: [
              {
                role: 'user',
                content: [
                  {
                    type: 'text',
                    text: 'What is the weather in San Francisco?',
                  },
                ],
              },
            ],
            tools: [
              {
                type: 'provider',
                id: 'anthropic.tool_search_bm25_20251119',
                name: 'tool_search',
                args: {},
              },
              {
                type: 'function',
                name: 'get_weather',
                description: 'Get the current weather at a specific location',
                inputSchema: {
                  type: 'object',
                  properties: {
                    location: { type: 'string' },
                    unit: { type: 'string', enum: ['celsius', 'fahrenheit'] },
                  },
                },
                providerOptions: {
                  anthropic: { deferLoading: true },
                },
              },
            ],
          });
        });

        it('should stream tool search bm25 results', async () => {
          expect(
            await convertReadableStreamToArray(result.stream),
          ).toMatchSnapshot();
        });
      });

      describe('deferred result - bm25 variant', () => {
        it('should correctly map tool_search_tool_result when result comes without server_tool_use in same response', async () => {
          prepareChunksFixtureResponse('anthropic-tool-search-deferred-bm25');

          const result = await provider('claude-sonnet-4-5').doStream({
            prompt: [
              {
                role: 'user',
                content: [
                  {
                    type: 'text',
                    text: 'What is the weather in San Francisco?',
                  },
                ],
              },
            ],
            tools: [
              {
                type: 'provider',
                id: 'anthropic.tool_search_bm25_20251119',
                name: 'tool_search',
                args: {},
              },
              {
                type: 'function',
                name: 'get_weather',
                description: 'Get the current weather at a specific location',
                inputSchema: {
                  type: 'object',
                  properties: {
                    location: { type: 'string' },
                  },
                },
                providerOptions: {
                  anthropic: { deferLoading: true },
                },
              },
            ],
          });

          const chunks = await convertReadableStreamToArray(result.stream);

          const toolResultChunk = chunks.find(
            chunk => chunk.type === 'tool-result',
          );
          expect(toolResultChunk).toBeDefined();
          expect(toolResultChunk?.toolName).toBe('tool_search');
        });
      });

      describe('deferred result - regex variant', () => {
        it('should correctly map tool_search_tool_result when result comes without server_tool_use in same response', async () => {
          prepareChunksFixtureResponse('anthropic-tool-search-deferred-regex');

          const result = await provider('claude-sonnet-4-5').doStream({
            prompt: [
              {
                role: 'user',
                content: [
                  {
                    type: 'text',
                    text: 'Find weather data in NYC',
                  },
                ],
              },
            ],
            tools: [
              {
                type: 'provider',
                id: 'anthropic.tool_search_regex_20251119',
                name: 'tool_search',
                args: {},
              },
              {
                type: 'function',
                name: 'get_temp_data',
                description: 'For a location',
                inputSchema: {
                  type: 'object',
                  properties: {
                    location: { type: 'string' },
                  },
                },
                providerOptions: {
                  anthropic: { deferLoading: true },
                },
              },
            ],
          });

          const chunks = await convertReadableStreamToArray(result.stream);

          const toolResultChunk = chunks.find(
            chunk => chunk.type === 'tool-result',
          );
          expect(toolResultChunk).toBeDefined();
          expect(toolResultChunk?.toolName).toBe('tool_search');
        });
      });
    });

    it('should throw an api error when the server is returning a 529 overloaded error', async () => {
      server.urls['https://api.anthropic.com/v1/messages'].response = {
        type: 'error',
        status: 529,
        body: '{"type":"error","error":{"details":null,"type":"overloaded_error","message":"Overloaded"}}',
      };

      try {
        await model.doStream({ prompt: TEST_PROMPT });
        expect.fail('Expected an error to be thrown');
      } catch (error) {
        expect(error).toBeInstanceOf(APICallError);
        const apiCallError = error as APICallError;
        expect({
          message: apiCallError.message,
          url: apiCallError.url,
          requestBodyValues: apiCallError.requestBodyValues,
          statusCode: apiCallError.statusCode,
          responseHeaders: apiCallError.responseHeaders,
          responseBody: apiCallError.responseBody,
          isRetryable: apiCallError.isRetryable,
        }).toMatchInlineSnapshot(`
          {
            "isRetryable": true,
            "message": "Overloaded",
            "requestBodyValues": {
              "max_tokens": 4096,
              "messages": [
                {
                  "content": [
                    {
                      "cache_control": undefined,
                      "text": "Hello",
                      "type": "text",
                    },
                  ],
                  "role": "user",
                },
              ],
              "model": "claude-3-haiku-20240307",
              "stop_sequences": undefined,
              "stream": true,
              "system": undefined,
              "temperature": undefined,
              "tool_choice": undefined,
              "tools": undefined,
              "top_k": undefined,
              "top_p": undefined,
            },
            "responseBody": "{"type":"error","error":{"details":null,"type":"overloaded_error","message":"Overloaded"}}",
            "responseHeaders": {
              "content-length": "90",
              "content-type": "text/plain",
            },
            "statusCode": 529,
            "url": "https://api.anthropic.com/v1/messages",
          }
        `);
      }
    });

    it.each([false, true])(
      'preserves startup error handling after pings (raw: %s)',
      async includeRawChunks => {
        server.urls['https://api.anthropic.com/v1/messages'].response = {
          type: 'stream-chunks',
          chunks: [
            'data: {"type":"ping"}\n\n',
            'data: {"type":"ping"}\n\n',
            'data: {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}\n\n',
          ],
        };
        await expect(
          model.doStream({
            prompt: TEST_PROMPT,
            includeRawChunks,
            providerOptions: { anthropic: { includePings: true } },
          }),
        ).rejects.toMatchObject({
          name: 'AI_APICallError',
          isRetryable: true,
          message: 'Overloaded',
        });
      },
    );

    it('should throw an api error when the first stream chunk is an overloaded error', async () => {
      server.urls['https://api.anthropic.com/v1/messages'].response = {
        type: 'stream-chunks',
        chunks: [
          `event: error\n`,
          `data: {"type":"error","error":{"details":null,"type":"overloaded_error","message":"Overloaded"}}\n`,
          `\n`,
        ],
      };

      try {
        await model.doStream({ prompt: TEST_PROMPT });
        expect.fail('Expected an error to be thrown');
      } catch (error) {
        expect(error).toBeInstanceOf(APICallError);
        const apiCallError = error as APICallError;
        expect({
          message: apiCallError.message,
          url: apiCallError.url,
          requestBodyValues: apiCallError.requestBodyValues,
          statusCode: apiCallError.statusCode,
          responseHeaders: apiCallError.responseHeaders,
          responseBody: apiCallError.responseBody,
          isRetryable: apiCallError.isRetryable,
        }).toMatchInlineSnapshot(`
          {
            "isRetryable": true,
            "message": "Overloaded",
            "requestBodyValues": {
              "max_tokens": 4096,
              "messages": [
                {
                  "content": [
                    {
                      "cache_control": undefined,
                      "text": "Hello",
                      "type": "text",
                    },
                  ],
                  "role": "user",
                },
              ],
              "model": "claude-3-haiku-20240307",
              "stop_sequences": undefined,
              "stream": true,
              "system": undefined,
              "temperature": undefined,
              "tool_choice": undefined,
              "tools": undefined,
              "top_k": undefined,
              "top_p": undefined,
            },
            "responseBody": "{"type":"overloaded_error","message":"Overloaded"}",
            "responseHeaders": {
              "cache-control": "no-cache",
              "connection": "keep-alive",
              "content-type": "text/event-stream",
            },
            "statusCode": 529,
            "url": "https://api.anthropic.com/v1/messages",
          }
        `);
      }
    });

    it.each([
      {
        type: 'overloaded_error',
        message: 'Overloaded',
        statusCode: 529,
        isRetryable: true,
      },
      {
        type: 'api_error',
        message: 'Internal server error',
        statusCode: 500,
        isRetryable: true,
      },
      {
        type: 'request_too_large',
        message: 'Request too large',
        statusCode: 413,
        isRetryable: false,
      },
    ])(
      'should attach provider-owned metadata to a mid-stream $type error',
      async ({ type, message, statusCode, isRetryable }) => {
        server.urls['https://api.anthropic.com/v1/messages'].response = {
          type: 'stream-chunks',
          chunks: [
            `data: {"type":"message_start","message":{"id":"msg_01KfpJoAEabmH2iHRRFjQMAG","type":"message","role":"assistant","content":[],"model":"claude-3-haiku-20240307","stop_reason":null,"stop_sequence":null,"usage":{"input_tokens":17,"output_tokens":1}}}\n\n`,
            `data: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}\n\n`,
            `data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Hello"}}\n\n`,
            `event: error\n`,
            `data: ${JSON.stringify({
              type: 'error',
              error: { type, message },
            })}\n\n`,
          ],
        };

        const { stream } = await model.doStream({ prompt: TEST_PROMPT });
        const chunks = await convertReadableStreamToArray(stream);
        const errorPart = chunks.find(chunk => chunk.type === 'error');

        expect(chunks).toMatchObject([
          { type: 'stream-start', warnings: [] },
          {
            type: 'response-metadata',
            id: 'msg_01KfpJoAEabmH2iHRRFjQMAG',
            modelId: 'claude-3-haiku-20240307',
          },
          { type: 'custom', kind: 'anthropic.message_start' },
          { type: 'text-start', id: '0' },
          { type: 'text-delta', id: '0', delta: 'Hello' },
          { type: 'error' },
        ]);
        expect(errorPart?.type).toBe('error');
        if (errorPart?.type !== 'error') {
          expect.fail('Expected an error part');
        }
        expect(errorPart.error).toMatchObject({
          message,
          type,
          statusCode,
          isRetryable,
          data: { message, type },
        });
      },
    );

    it('should preserve explicit metadata from an Anthropic-compatible transport', async () => {
      const data = {
        message: 'The model stream failed',
        originalStatusCode: 503,
      };
      const error = {
        type: 'modelStreamErrorException',
        code: 'bedrock_stream_error',
        message: data.message,
        statusCode: 424,
        isRetryable: true,
        data,
      };

      server.urls['https://api.anthropic.com/v1/messages'].response = {
        type: 'stream-chunks',
        chunks: [
          `data: {"type":"message_start","message":{"id":"msg_01KfpJoAEabmH2iHRRFjQMAG","type":"message","role":"assistant","content":[],"model":"claude-3-haiku-20240307","stop_reason":null,"stop_sequence":null,"usage":{"input_tokens":17,"output_tokens":1}}}\n\n`,
          `event: error\n`,
          `data: ${JSON.stringify({ type: 'error', error })}\n\n`,
        ],
      };

      const { stream } = await model.doStream({ prompt: TEST_PROMPT });
      const chunks = await convertReadableStreamToArray(stream);
      const errorPart = chunks.find(chunk => chunk.type === 'error');

      expect(errorPart?.type).toBe('error');
      if (errorPart?.type !== 'error') {
        expect.fail('Expected an error part');
      }
      expect(errorPart.error).toMatchObject(error);
    });
  });

  describe('transformRequestBody', () => {
    function prepareTransformJsonResponse() {
      server.urls['https://api.anthropic.com/v1/messages'].response = {
        type: 'json-value',
        body: {
          id: 'msg_test',
          type: 'message',
          role: 'assistant',
          content: [{ type: 'text', text: 'Hello!' }],
          model: 'claude-3-haiku-20240307',
          stop_reason: 'end_turn',
          stop_sequence: null,
          usage: {
            input_tokens: 4,
            output_tokens: 30,
          },
        },
      };
    }

    function prepareTransformStreamResponse() {
      server.urls['https://api.anthropic.com/v1/messages'].response = {
        type: 'stream-chunks',
        chunks: [
          `data: {"type":"message_start","message":{"id":"msg_test","type":"message","role":"assistant","content":[],"model":"claude-3-haiku-20240307","stop_reason":null,"stop_sequence":null,"usage":{"input_tokens":4,"output_tokens":1}}}\n\n`,
          `data: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}\n\n`,
          `data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Hello!"}}\n\n`,
          `data: {"type":"content_block_stop","index":0}\n\n`,
          `data: {"type":"message_delta","delta":{"stop_reason":"end_turn","stop_sequence":null},"usage":{"output_tokens":2}}\n\n`,
          `data: {"type":"message_stop"}\n\n`,
        ],
      };
    }

    it('should transform request body in doGenerate when transformRequestBody is provided', async () => {
      const transformFn = vi.fn((body: Record<string, any>) => ({
        ...body,
        custom_field: 'added-by-transform',
      }));

      prepareTransformJsonResponse();

      const { AnthropicLanguageModel } =
        await import('./anthropic-language-model');
      const model = new AnthropicLanguageModel('claude-3-haiku-20240307', {
        provider: 'test-provider',
        baseURL: 'https://api.anthropic.com/v1',
        headers: {},
        transformRequestBody: transformFn,
      });

      await model.doGenerate({
        prompt: TEST_PROMPT,
      });

      // Verify transform was called
      expect(transformFn).toHaveBeenCalledOnce();
      expect(transformFn).toHaveBeenCalledWith(
        expect.objectContaining({
          model: 'claude-3-haiku-20240307',
          messages: [
            { role: 'user', content: [{ type: 'text', text: 'Hello' }] },
          ],
        }),
        expect.any(Set),
      );

      // Verify transformed body was sent
      expect(await server.calls[0].requestBodyJson).toMatchObject({
        custom_field: 'added-by-transform',
      });
    });

    it('should transform request body in doStream when transformRequestBody is provided', async () => {
      const transformFn = vi.fn((body: Record<string, any>) => ({
        ...body,
        custom_field: 'added-by-transform',
      }));

      prepareTransformStreamResponse();

      const { AnthropicLanguageModel } =
        await import('./anthropic-language-model');
      const model = new AnthropicLanguageModel('claude-3-haiku-20240307', {
        provider: 'test-provider',
        baseURL: 'https://api.anthropic.com/v1',
        headers: {},
        transformRequestBody: transformFn,
      });

      const { stream } = await model.doStream({
        prompt: TEST_PROMPT,
      });

      // Consume the stream
      await convertReadableStreamToArray(stream);

      // Verify transform was called
      expect(transformFn).toHaveBeenCalledOnce();
      expect(transformFn).toHaveBeenCalledWith(
        expect.objectContaining({
          model: 'claude-3-haiku-20240307',
          messages: [
            { role: 'user', content: [{ type: 'text', text: 'Hello' }] },
          ],
          stream: true,
        }),
        expect.any(Set),
      );

      // Verify transformed body was sent
      expect(await server.calls[0].requestBodyJson).toMatchObject({
        custom_field: 'added-by-transform',
      });
    });

    it('should work without transformRequestBody', async () => {
      prepareTransformJsonResponse();

      const { AnthropicLanguageModel } =
        await import('./anthropic-language-model');
      const model = new AnthropicLanguageModel('claude-3-haiku-20240307', {
        provider: 'test-provider',
        baseURL: 'https://api.anthropic.com/v1',
        headers: {},
      });

      await model.doGenerate({
        prompt: TEST_PROMPT,
      });

      const requestBody = await server.calls[0].requestBodyJson;
      expect(requestBody).toMatchObject({
        model: 'claude-3-haiku-20240307',
      });
      expect(requestBody).not.toHaveProperty('custom_field');
    });
  });

  describe('legacy custom provider options names', () => {
    function createGoogleVertexNamedModel() {
      return createAnthropic({
        apiKey: 'test-api-key',
        name: 'googleVertex',
        generateId: mockId({ prefix: 'id' }),
      })('claude-3-haiku-20240307');
    }

    function prepareResponse() {
      server.urls['https://api.anthropic.com/v1/messages'].response = {
        type: 'json-value',
        body: {
          id: 'msg_legacy_test',
          type: 'message',
          role: 'assistant',
          content: [{ type: 'text', text: 'Hello, World!' }],
          model: 'claude-3-haiku-20240307',
          stop_reason: 'end_turn',
          stop_sequence: null,
          usage: { input_tokens: 10, output_tokens: 20 },
        },
      };
    }

    const tools = [
      {
        type: 'function' as const,
        name: 'testTool',
        inputSchema: { type: 'object' as const, properties: {} },
      },
    ];

    it('reads the legacy "vertex" key when "googleVertex" is absent', async () => {
      prepareResponse();

      const result = await createGoogleVertexNamedModel().doGenerate({
        prompt: TEST_PROMPT,
        providerOptions: {
          vertex: { disableParallelToolUse: true },
        },
        tools,
      });

      expect(await server.calls[0].requestBodyJson).toMatchObject({
        tool_choice: { type: 'auto', disable_parallel_tool_use: true },
      });
      expect(Object.keys(result.providerMetadata ?? {})).toStrictEqual([
        'anthropic',
      ]);
    });

    it('ignores the legacy "vertex" key when "googleVertex" is present', async () => {
      prepareResponse();

      await createGoogleVertexNamedModel().doGenerate({
        prompt: TEST_PROMPT,
        providerOptions: {
          googleVertex: { disableParallelToolUse: false },
          vertex: { disableParallelToolUse: true },
        },
        tools,
      });

      const requestBody = await server.calls[0].requestBodyJson;
      expect(requestBody.tool_choice?.disable_parallel_tool_use).not.toBe(true);
    });

    it('ignores Vertex-only keys such as labels under "vertex"', async () => {
      prepareResponse();

      await createGoogleVertexNamedModel().doGenerate({
        prompt: TEST_PROMPT,
        providerOptions: {
          vertex: { labels: { team: 'ai' } },
        },
      });

      expect(await server.calls[0].requestBodyJson).not.toHaveProperty(
        'labels',
      );
    });
  });

  describe('custom provider name support', () => {
    function createCustomModel(providerName: string) {
      return createAnthropic({
        apiKey: 'test-api-key',
        name: providerName,
        generateId: mockId({ prefix: 'id' }),
      })('claude-3-haiku-20240307');
    }

    function prepareCustomJsonResponse() {
      server.urls['https://api.anthropic.com/v1/messages'].response = {
        type: 'json-value',
        body: {
          id: 'msg_custom_test',
          type: 'message',
          role: 'assistant',
          content: [{ type: 'text', text: 'Hello, World!' }],
          model: 'claude-3-haiku-20240307',
          stop_reason: 'end_turn',
          stop_sequence: null,
          usage: {
            input_tokens: 10,
            output_tokens: 20,
          },
        },
      };
    }

    function prepareCustomStreamResponse() {
      const chunks = [
        `{"type":"message_start","message":{"id":"msg_custom_stream","type":"message","role":"assistant","content":[],"model":"claude-3-haiku-20240307","stop_reason":null,"stop_sequence":null,"usage":{"input_tokens":10,"output_tokens":0}}}`,
        `{"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}`,
        `{"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Hello"}}`,
        `{"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":" World!"}}`,
        `{"type":"content_block_stop","index":0}`,
        `{"type":"message_delta","delta":{"stop_reason":"end_turn","stop_sequence":null},"usage":{"output_tokens":20}}`,
        `{"type":"message_stop"}`,
      ];

      server.urls['https://api.anthropic.com/v1/messages'].response = {
        type: 'stream-chunks',
        chunks: [...chunks.map(c => `data: ${c}\n\n`), 'data: [DONE]\n\n'],
      };
    }

    describe('doGenerate', () => {
      // Case 1: providerOptions with 'anthropic' key → only 'anthropic' in providerMetadata
      it('should only include "anthropic" key in providerMetadata when providerOptions uses "anthropic" key', async () => {
        prepareCustomJsonResponse();

        const customModel = createCustomModel('my-custom-anthropic');

        const result = await customModel.doGenerate({
          prompt: TEST_PROMPT,
          providerOptions: {
            anthropic: {
              sendReasoning: true,
            },
          },
        });

        // Only 'anthropic' key should be in providerMetadata
        expect(result.providerMetadata).toHaveProperty('anthropic');
        expect(Object.keys(result.providerMetadata ?? {})).toStrictEqual([
          'anthropic',
        ]);
      });

      // Case 2: providerOptions with custom key → both 'anthropic' and custom key in providerMetadata
      it('should include both "anthropic" and custom key in providerMetadata when providerOptions uses custom key', async () => {
        prepareCustomJsonResponse();

        const customModel = createCustomModel('my-custom-anthropic');

        const result = await customModel.doGenerate({
          prompt: TEST_PROMPT,
          providerOptions: {
            'my-custom-anthropic': {
              sendReasoning: true,
            },
          },
        });

        // Both 'anthropic' and custom key should be in providerMetadata
        expect(result.providerMetadata).toHaveProperty('anthropic');
        expect(result.providerMetadata).toHaveProperty('my-custom-anthropic');
      });

      // Fallback: no providerOptions → only 'anthropic' in providerMetadata
      it('should only include "anthropic" key in providerMetadata when no providerOptions used', async () => {
        prepareCustomJsonResponse();

        const customModel = createCustomModel('my-custom-anthropic');

        const result = await customModel.doGenerate({
          prompt: TEST_PROMPT,
        });

        // Only 'anthropic' key should be in providerMetadata (default)
        expect(result.providerMetadata).toHaveProperty('anthropic');
        expect(Object.keys(result.providerMetadata ?? {})).toStrictEqual([
          'anthropic',
        ]);
      });

      // providerOptions parsing tests
      it('should accept providerOptions with custom provider name key', async () => {
        prepareCustomJsonResponse();

        const customModel = createCustomModel('my-custom-anthropic');

        await customModel.doGenerate({
          prompt: TEST_PROMPT,
          providerOptions: {
            'my-custom-anthropic': {
              disableParallelToolUse: true,
            },
          },
          tools: [
            {
              type: 'function',
              name: 'testTool',
              inputSchema: { type: 'object', properties: {} },
            },
          ],
        });

        expect(await server.calls[0].requestBodyJson).toMatchObject({
          tool_choice: { type: 'auto', disable_parallel_tool_use: true },
        });
      });

      it('should accept providerOptions with canonical "anthropic" key for backward compatibility', async () => {
        prepareCustomJsonResponse();

        const customModel = createCustomModel('my-custom-anthropic');

        await customModel.doGenerate({
          prompt: TEST_PROMPT,
          providerOptions: {
            anthropic: {
              disableParallelToolUse: true,
            },
          },
          tools: [
            {
              type: 'function',
              name: 'testTool',
              inputSchema: { type: 'object', properties: {} },
            },
          ],
        });

        expect(await server.calls[0].requestBodyJson).toMatchObject({
          tool_choice: { type: 'auto', disable_parallel_tool_use: true },
        });
      });
    });

    describe('doStream', () => {
      // Case 1: providerOptions with 'anthropic' key → only 'anthropic' in providerMetadata
      it('should only include "anthropic" key in providerMetadata when providerOptions uses "anthropic" key', async () => {
        prepareCustomStreamResponse();

        const customModel = createCustomModel('my-custom-anthropic');

        const { stream } = await customModel.doStream({
          prompt: TEST_PROMPT,
          providerOptions: {
            anthropic: {
              sendReasoning: true,
            },
          },
        });

        const chunks = await convertReadableStreamToArray(stream);
        const finishChunk = chunks.find(chunk => chunk.type === 'finish');

        // Only 'anthropic' key should be in providerMetadata
        expect(finishChunk?.providerMetadata).toHaveProperty('anthropic');
        expect(Object.keys(finishChunk?.providerMetadata ?? {})).toStrictEqual([
          'anthropic',
        ]);
      });

      // Case 2: providerOptions with custom key → both 'anthropic' and custom key in providerMetadata
      it('should include both "anthropic" and custom key in providerMetadata when providerOptions uses custom key', async () => {
        prepareCustomStreamResponse();

        const customModel = createCustomModel('my-custom-anthropic');

        const { stream } = await customModel.doStream({
          prompt: TEST_PROMPT,
          providerOptions: {
            'my-custom-anthropic': {
              sendReasoning: true,
            },
          },
        });

        const chunks = await convertReadableStreamToArray(stream);
        const finishChunk = chunks.find(chunk => chunk.type === 'finish');

        // Both 'anthropic' and custom key should be in providerMetadata
        expect(finishChunk?.providerMetadata).toHaveProperty('anthropic');
        expect(finishChunk?.providerMetadata).toHaveProperty(
          'my-custom-anthropic',
        );
      });

      // Fallback: no providerOptions → only 'anthropic' in providerMetadata
      it('should only include "anthropic" key in providerMetadata when no providerOptions used', async () => {
        prepareCustomStreamResponse();

        const customModel = createCustomModel('my-custom-anthropic');

        const { stream } = await customModel.doStream({
          prompt: TEST_PROMPT,
        });

        const chunks = await convertReadableStreamToArray(stream);
        const finishChunk = chunks.find(chunk => chunk.type === 'finish');

        // Only 'anthropic' key should be in providerMetadata (default)
        expect(finishChunk?.providerMetadata).toHaveProperty('anthropic');
        expect(Object.keys(finishChunk?.providerMetadata ?? {})).toStrictEqual([
          'anthropic',
        ]);
      });

      it('should accept providerOptions with custom provider name key', async () => {
        prepareCustomStreamResponse();

        const customModel = createCustomModel('my-custom-anthropic');

        await customModel.doStream({
          prompt: TEST_PROMPT,
          providerOptions: {
            'my-custom-anthropic': {
              disableParallelToolUse: true,
            },
          },
          tools: [
            {
              type: 'function',
              name: 'testTool',
              inputSchema: { type: 'object', properties: {} },
            },
          ],
        });

        expect(await server.calls[0].requestBodyJson).toMatchObject({
          tool_choice: { type: 'auto', disable_parallel_tool_use: true },
        });
      });
    });
  });
});

describe('getModelCapabilities', () => {
  it('should return correct capabilities for claude-opus-4-8', () => {
    expect(getModelCapabilities('claude-opus-4-8')).toMatchInlineSnapshot(`
      {
        "isKnownModel": true,
        "maxOutputTokens": 128000,
        "rejectsBudgetThinking": true,
        "rejectsForcedToolUse": false,
        "rejectsSamplingParameters": true,
        "rejectsThinkingDisabled": false,
        "rejectsThinkingDisabledAboveHighEffort": false,
        "supportsAdaptiveThinking": true,
        "supportsBetweenToolsThinking": false,
        "supportsStructuredOutput": true,
        "supportsXhighEffort": true,
      }
    `);
  });

  it('should return correct capabilities for claude-fable-5', () => {
    expect(getModelCapabilities('claude-fable-5')).toMatchInlineSnapshot(`
      {
        "isKnownModel": true,
        "maxOutputTokens": 128000,
        "rejectsBudgetThinking": true,
        "rejectsForcedToolUse": false,
        "rejectsSamplingParameters": true,
        "rejectsThinkingDisabled": true,
        "rejectsThinkingDisabledAboveHighEffort": true,
        "supportsAdaptiveThinking": true,
        "supportsBetweenToolsThinking": false,
        "supportsStructuredOutput": true,
        "supportsXhighEffort": true,
      }
    `);
  });

  it('should return correct capabilities for claude-fable-5-1', () => {
    expect(getModelCapabilities('claude-fable-5-1')).toMatchInlineSnapshot(`
      {
        "isKnownModel": true,
        "maxOutputTokens": 128000,
        "rejectsBudgetThinking": true,
        "rejectsForcedToolUse": true,
        "rejectsSamplingParameters": true,
        "rejectsThinkingDisabled": true,
        "rejectsThinkingDisabledAboveHighEffort": true,
        "supportsAdaptiveThinking": true,
        "supportsBetweenToolsThinking": false,
        "supportsStructuredOutput": true,
        "supportsXhighEffort": true,
      }
    `);
  });

  it('should return correct capabilities for claude-fable-5-2', () => {
    expect(getModelCapabilities('claude-fable-5-2')).toMatchInlineSnapshot(`
      {
        "isKnownModel": true,
        "maxOutputTokens": 128000,
        "rejectsBudgetThinking": true,
        "rejectsForcedToolUse": true,
        "rejectsSamplingParameters": true,
        "rejectsThinkingDisabled": true,
        "rejectsThinkingDisabledAboveHighEffort": true,
        "supportsAdaptiveThinking": true,
        "supportsBetweenToolsThinking": false,
        "supportsStructuredOutput": true,
        "supportsXhighEffort": true,
      }
    `);
  });

  it('should return correct capabilities for claude-opus-4-7', () => {
    expect(getModelCapabilities('claude-opus-4-7')).toMatchInlineSnapshot(`
      {
        "isKnownModel": true,
        "maxOutputTokens": 128000,
        "rejectsBudgetThinking": true,
        "rejectsForcedToolUse": false,
        "rejectsSamplingParameters": true,
        "rejectsThinkingDisabled": false,
        "rejectsThinkingDisabledAboveHighEffort": false,
        "supportsAdaptiveThinking": true,
        "supportsBetweenToolsThinking": false,
        "supportsStructuredOutput": true,
        "supportsXhighEffort": true,
      }
    `);
  });

  it('should return correct capabilities for claude-sonnet-5', () => {
    expect(getModelCapabilities('claude-sonnet-5')).toMatchInlineSnapshot(`
      {
        "isKnownModel": true,
        "maxOutputTokens": 128000,
        "rejectsBudgetThinking": true,
        "rejectsForcedToolUse": false,
        "rejectsSamplingParameters": true,
        "rejectsThinkingDisabled": false,
        "rejectsThinkingDisabledAboveHighEffort": false,
        "supportsAdaptiveThinking": true,
        "supportsBetweenToolsThinking": false,
        "supportsStructuredOutput": true,
        "supportsXhighEffort": true,
      }
    `);
  });

  it('should return correct capabilities for claude-opus-4-6', () => {
    const caps = getModelCapabilities('claude-opus-4-6');
    expect(caps.rejectsSamplingParameters).toBe(false);
    expect(caps.supportsXhighEffort).toBe(false);
    expect(caps.supportsAdaptiveThinking).toBe(true);
  });

  it('should return correct capabilities for claude-sonnet-4-6', () => {
    const caps = getModelCapabilities('claude-sonnet-4-6');
    expect(caps.rejectsSamplingParameters).toBe(false);
    expect(caps.supportsXhighEffort).toBe(false);
    expect(caps.supportsAdaptiveThinking).toBe(true);
  });

  it('should return correct capabilities for claude-opus-5', () => {
    expect(getModelCapabilities('claude-opus-5')).toMatchInlineSnapshot(`
      {
        "isKnownModel": true,
        "maxOutputTokens": 128000,
        "rejectsBudgetThinking": true,
        "rejectsForcedToolUse": false,
        "rejectsSamplingParameters": true,
        "rejectsThinkingDisabled": false,
        "rejectsThinkingDisabledAboveHighEffort": true,
        "supportsAdaptiveThinking": true,
        "supportsBetweenToolsThinking": false,
        "supportsStructuredOutput": true,
        "supportsXhighEffort": true,
      }
    `);
  });

  it('should return current-generation capabilities for an unknown Claude model', () => {
    expect(getModelCapabilities('claude-future-9')).toMatchInlineSnapshot(`
      {
        "isKnownModel": false,
        "maxOutputTokens": 128000,
        "rejectsBudgetThinking": false,
        "rejectsForcedToolUse": false,
        "rejectsSamplingParameters": true,
        "rejectsThinkingDisabled": false,
        "rejectsThinkingDisabledAboveHighEffort": true,
        "supportsAdaptiveThinking": true,
        "supportsBetweenToolsThinking": false,
        "supportsStructuredOutput": true,
        "supportsXhighEffort": true,
      }
    `);
  });

  it('should recognize an unknown platform-prefixed Claude model', () => {
    expect(getModelCapabilities('us.anthropic.claude-future-9-20990101-v1:0'))
      .toMatchInlineSnapshot(`
        {
          "isKnownModel": false,
          "maxOutputTokens": 128000,
          "rejectsBudgetThinking": false,
          "rejectsForcedToolUse": false,
          "rejectsSamplingParameters": true,
          "rejectsThinkingDisabled": false,
          "rejectsThinkingDisabledAboveHighEffort": true,
          "supportsAdaptiveThinking": true,
          "supportsBetweenToolsThinking": false,
          "supportsStructuredOutput": true,
          "supportsXhighEffort": true,
        }
      `);
  });

  it.each([
    'anthropic.claude-3-5-sonnet-20241022-v2:0',
    'us.anthropic.claude-3-7-sonnet-20250219-v1:0',
    'anthropic.claude-v2:1',
    'anthropic.claude-instant-v1',
  ])(
    'should retain conservative capabilities for legacy Claude model %s',
    modelId => {
      expect(getModelCapabilities(modelId)).toMatchInlineSnapshot(`
        {
          "isKnownModel": false,
          "maxOutputTokens": 4096,
          "rejectsBudgetThinking": false,
          "rejectsForcedToolUse": false,
          "rejectsSamplingParameters": false,
          "rejectsThinkingDisabled": false,
          "rejectsThinkingDisabledAboveHighEffort": false,
          "supportsAdaptiveThinking": false,
          "supportsBetweenToolsThinking": false,
          "supportsStructuredOutput": false,
          "supportsXhighEffort": false,
        }
      `);
    },
  );

  it('should match a known model before the forward-compatible fallback', () => {
    expect(getModelCapabilities('claude-opus-4-5')).toMatchInlineSnapshot(`
      {
        "isKnownModel": true,
        "maxOutputTokens": 64000,
        "rejectsBudgetThinking": false,
        "rejectsForcedToolUse": false,
        "rejectsSamplingParameters": false,
        "rejectsThinkingDisabled": false,
        "rejectsThinkingDisabledAboveHighEffort": false,
        "supportsAdaptiveThinking": false,
        "supportsBetweenToolsThinking": false,
        "supportsStructuredOutput": true,
        "supportsXhighEffort": false,
      }
    `);
  });

  it.each([
    ['claude-sonnet-4@20250514', 64000],
    ['claude-opus-4@20250514', 32000],
  ])('should recognize the Vertex model ID %s', (modelId, maxOutputTokens) => {
    expect(getModelCapabilities(modelId)).toMatchObject({
      isKnownModel: true,
      maxOutputTokens,
    });
  });

  it('should return conservative capabilities for an unknown non-Claude model', () => {
    expect(getModelCapabilities('third-party-future-model'))
      .toMatchInlineSnapshot(`
        {
          "isKnownModel": false,
          "maxOutputTokens": 4096,
          "rejectsBudgetThinking": false,
          "rejectsForcedToolUse": false,
          "rejectsSamplingParameters": false,
          "rejectsThinkingDisabled": false,
          "rejectsThinkingDisabledAboveHighEffort": false,
          "supportsAdaptiveThinking": false,
          "supportsBetweenToolsThinking": false,
          "supportsStructuredOutput": false,
          "supportsXhighEffort": false,
        }
      `);
  });
});

describe('effort with thinking disabled', () => {
  const server = createTestServer({
    'https://api.anthropic.com/v1/messages': {},
  });

  function prepareJsonFixtureResponse(filename: string) {
    server.urls['https://api.anthropic.com/v1/messages'].response = {
      type: 'json-value',
      body: JSON.parse(
        fs.readFileSync(`src/__fixtures__/${filename}.json`, 'utf8'),
      ),
    };
  }

  const provider = createAnthropic({ apiKey: 'test-api-key' });

  it.each(['xhigh', 'max'] as const)(
    'should warn and lower effort to high when thinking is disabled with effort %s on an unknown Claude model',
    async effort => {
      prepareJsonFixtureResponse('anthropic-text');

      const { warnings } = await provider('claude-future-9').doGenerate({
        prompt: [{ role: 'user', content: [{ type: 'text', text: 'Hello' }] }],
        maxOutputTokens: 1024,
        providerOptions: {
          anthropic: {
            thinking: { type: 'disabled' },
            effort,
          },
        },
      });

      const requestBody = await server.calls[0].requestBodyJson;
      expect(requestBody.output_config.effort).toBe('high');
      expect(requestBody.thinking).toEqual({ type: 'disabled' });
      expect(warnings).toContainEqual(
        expect.objectContaining({
          type: 'unsupported',
          feature: 'providerOptions.anthropic.effort',
        }),
      );
    },
  );

  it('should keep effort high when thinking is disabled with effort high', async () => {
    prepareJsonFixtureResponse('anthropic-text');

    const { warnings } = await provider('claude-future-9').doGenerate({
      prompt: [{ role: 'user', content: [{ type: 'text', text: 'Hello' }] }],
      maxOutputTokens: 1024,
      providerOptions: {
        anthropic: {
          thinking: { type: 'disabled' },
          effort: 'high',
        },
      },
    });

    const requestBody = await server.calls[0].requestBodyJson;
    expect(requestBody.output_config.effort).toBe('high');
    expect(warnings).toEqual([]);
  });

  it('should not lower effort for models without the constraint', async () => {
    prepareJsonFixtureResponse('anthropic-text');

    await provider('claude-opus-4-8').doGenerate({
      prompt: [{ role: 'user', content: [{ type: 'text', text: 'Hello' }] }],
      providerOptions: {
        anthropic: {
          thinking: { type: 'disabled' },
          effort: 'xhigh',
        },
      },
    });

    const requestBody = await server.calls[0].requestBodyJson;
    expect(requestBody.output_config.effort).toBe('xhigh');
  });
});

describe('mid-conversation tool changes', () => {
  const server = createTestServer({
    'https://api.anthropic.com/v1/messages': {},
  });

  function prepareJsonFixtureResponse(filename: string) {
    server.urls['https://api.anthropic.com/v1/messages'].response = {
      type: 'json-value',
      body: JSON.parse(
        fs.readFileSync(`src/__fixtures__/${filename}.json`, 'utf8'),
      ),
    };
  }

  const provider = createAnthropic({ apiKey: 'test-api-key' });

  it('should send tool change blocks and the beta header', async () => {
    prepareJsonFixtureResponse('anthropic-text');

    await provider('claude-opus-4-8').doGenerate({
      prompt: [
        { role: 'user', content: [{ type: 'text', text: 'Say OK.' }] },
        {
          role: 'system',
          content: '',
          providerOptions: {
            anthropic: {
              toolChanges: [{ type: 'tool_removal', toolName: 'get_weather' }],
            },
          },
        },
      ],
      tools: [
        {
          type: 'function',
          name: 'get_weather',
          description: 'Get weather',
          inputSchema: {
            type: 'object',
            properties: { city: { type: 'string' } },
          },
        },
      ],
    });

    const requestBody = await server.calls[0].requestBodyJson;
    expect(requestBody.messages).toContainEqual({
      role: 'system',
      content: [
        {
          type: 'tool_removal',
          tool: { type: 'tool_reference', name: 'get_weather' },
        },
      ],
    });
    expect(server.calls[0].requestHeaders['anthropic-beta']).toContain(
      'mid-conversation-tool-changes-2026-07-01',
    );
  });

  it('should send tools added by value as tool definitions with the inline tools beta', async () => {
    prepareJsonFixtureResponse('anthropic-text');

    const { warnings } = await provider('claude-opus-4-8').doGenerate({
      prompt: [
        { role: 'user', content: [{ type: 'text', text: 'Say OK.' }] },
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
                    name: 'get_forecast',
                    description: 'Get forecast',
                    inputSchema: {
                      type: 'object',
                      properties: { city: { type: 'string' } },
                    },
                    providerOptions: { anthropic: { deferLoading: true } },
                  },
                },
                {
                  type: 'tool_addition',
                  tool: {
                    type: 'provider',
                    id: 'anthropic.web_search_20260209',
                    name: 'search',
                    args: { maxUses: 3 },
                  },
                },
                { type: 'tool_removal', toolName: 'get_weather' },
              ],
            },
          },
        },
      ],
      tools: [
        {
          type: 'function',
          name: 'get_weather',
          description: 'Get weather',
          inputSchema: {
            type: 'object',
            properties: { city: { type: 'string' } },
          },
        },
      ],
    });

    const requestBody = await server.calls[0].requestBodyJson;
    expect(requestBody.messages[1]).toMatchInlineSnapshot(`
      {
        "content": [
          {
            "tool": {
              "definition": {
                "defer_loading": true,
                "description": "Get forecast",
                "input_schema": {
                  "properties": {
                    "city": {
                      "type": "string",
                    },
                  },
                  "type": "object",
                },
                "name": "get_forecast",
              },
              "type": "tool_definition",
            },
            "type": "tool_addition",
          },
          {
            "tool": {
              "definition": {
                "max_uses": 3,
                "name": "web_search",
                "type": "web_search_20260209",
              },
              "type": "tool_definition",
            },
            "type": "tool_addition",
          },
          {
            "tool": {
              "name": "get_weather",
              "type": "tool_reference",
            },
            "type": "tool_removal",
          },
        ],
        "role": "system",
      }
    `);
    // the definitions live in the message, not in the top-level tools:
    expect(
      requestBody.tools.map((tool: { name: string }) => tool.name),
    ).toEqual(['get_weather']);

    const betas = server.calls[0].requestHeaders['anthropic-beta'];
    expect(betas).toContain('inline-tools-2026-09-15');
    expect(betas).not.toContain('mid-conversation-tool-changes-2026-07-01');
    expect(warnings).toEqual([]);
  });

  it('should send the same definition for streaming and non-streaming requests', async () => {
    prepareJsonFixtureResponse('anthropic-text');

    const prompt: LanguageModelV4Prompt = [
      { role: 'user', content: [{ type: 'text', text: 'Say OK.' }] },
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
                  name: 'get_forecast',
                  inputSchema: { type: 'object' },
                },
              },
            ],
          },
        },
      },
    ];

    await provider('claude-opus-4-8').doGenerate({ prompt });
    const generateBody = await server.calls[0].requestBodyJson;

    server.urls['https://api.anthropic.com/v1/messages'].response = {
      type: 'stream-chunks',
      chunks: [
        `data: {"type":"message_start","message":{"id":"msg_1","type":"message","role":"assistant","content":[],"model":"claude-opus-4-8","stop_reason":null,"stop_sequence":null,"usage":{"input_tokens":1,"output_tokens":1}}}\n\n`,
        `data: {"type":"message_delta","delta":{"stop_reason":"end_turn","stop_sequence":null},"usage":{"output_tokens":1}}\n\n`,
        `data: {"type":"message_stop"}\n\n`,
      ],
    };
    const { stream } = await provider('claude-opus-4-8').doStream({ prompt });
    await convertReadableStreamToArray(stream);
    const streamBody = await server.calls[1].requestBodyJson;

    expect(streamBody.messages).toEqual(generateBody.messages);
    expect(JSON.stringify(streamBody.messages)).not.toContain(
      'eager_input_streaming',
    );
  });

  it.each([
    {
      id: 'anthropic.computer_20251124',
      name: 'computer',
      args: { displayWidthPx: 1024, displayHeightPx: 768 },
    },
    { id: 'anthropic.wait_20261101', name: 'wait', args: {} },
  ])(
    'should warn and ignore $name added by value',
    async ({ id, name, args }) => {
      prepareJsonFixtureResponse('anthropic-text');

      const { warnings } = await provider('claude-opus-4-8').doGenerate({
        prompt: [
          { role: 'user', content: [{ type: 'text', text: 'Say OK.' }] },
          {
            role: 'system',
            content: '',
            providerOptions: {
              anthropic: {
                toolChanges: [
                  {
                    type: 'tool_addition',
                    tool: {
                      type: 'provider',
                      id,
                      name,
                      args,
                    },
                  },
                ],
              },
            },
          },
        ],
      });

      const requestBody = await server.calls[0].requestBodyJson;
      expect(requestBody.messages).toHaveLength(1);
      expect(
        server.calls[0].requestHeaders['anthropic-beta'] ?? '',
      ).not.toContain('inline-tools-2026-09-15');
      expect(warnings).toContainEqual(
        expect.objectContaining({
          type: 'other',
          message: expect.stringContaining('cannot be added by value'),
        }),
      );
    },
  );

  it('should keep the response name of a declared computer toolset when an inline computer tool is ignored', async () => {
    server.urls['https://api.anthropic.com/v1/messages'].response = {
      type: 'json-value',
      body: {
        id: 'msg_1',
        type: 'message',
        role: 'assistant',
        model: 'claude-opus-4-8',
        content: [
          {
            type: 'tool_use',
            id: 'toolu_1',
            name: 'left_click',
            input: { coordinate: [1, 2] },
            toolset_name: 'computer',
          },
        ],
        stop_reason: 'tool_use',
        stop_sequence: null,
        usage: { input_tokens: 1, output_tokens: 1 },
      },
    };

    const { content } = await provider('claude-opus-4-8').doGenerate({
      prompt: [
        { role: 'user', content: [{ type: 'text', text: 'Click.' }] },
        {
          role: 'system',
          content: '',
          providerOptions: {
            anthropic: {
              toolChanges: [
                {
                  type: 'tool_addition',
                  tool: {
                    type: 'provider',
                    id: 'anthropic.computer_20251124',
                    name: 'otherComputer',
                    args: { displayWidthPx: 1024, displayHeightPx: 768 },
                  },
                },
              ],
            },
          },
        },
      ],
      tools: [
        {
          type: 'provider',
          id: 'anthropic.computer_toolset_20260801',
          name: 'myComputer',
          args: {},
        },
      ],
    });

    expect(content).toMatchObject([
      { type: 'tool-call', toolName: 'myComputer' },
    ]);
  });

  it('should keep the response name of a declared provider tool when an inline provider tool has the same provider name', async () => {
    server.urls['https://api.anthropic.com/v1/messages'].response = {
      type: 'json-value',
      body: {
        id: 'msg_1',
        type: 'message',
        role: 'assistant',
        model: 'claude-opus-4-8',
        content: [
          {
            type: 'server_tool_use',
            id: 'srvtoolu_1',
            name: 'web_search',
            input: { query: 'weather' },
          },
        ],
        stop_reason: 'pause_turn',
        stop_sequence: null,
        usage: { input_tokens: 1, output_tokens: 1 },
      },
    };

    const { content } = await provider('claude-opus-4-8').doGenerate({
      prompt: [
        { role: 'user', content: [{ type: 'text', text: 'Search.' }] },
        {
          role: 'system',
          content: '',
          providerOptions: {
            anthropic: {
              toolChanges: [
                {
                  type: 'tool_addition',
                  tool: {
                    type: 'provider',
                    id: 'anthropic.web_search_20260209',
                    name: 'inlineSearch',
                    args: {},
                  },
                },
              ],
            },
          },
        },
      ],
      tools: [
        {
          type: 'provider',
          id: 'anthropic.web_search_20260209',
          name: 'declaredSearch',
          args: {},
        },
      ],
    });

    expect(content).toMatchObject([
      { type: 'tool-call', toolName: 'declaredSearch' },
    ]);
  });

  it('should send the tool choice and disabled parallel tool use when all tools are added by value', async () => {
    prepareJsonFixtureResponse('anthropic-text');

    const inlineToolChange = {
      role: 'system' as const,
      content: '',
      providerOptions: {
        anthropic: {
          toolChanges: [
            {
              type: 'tool_addition',
              tool: {
                type: 'function',
                name: 'get_forecast',
                inputSchema: { type: 'object' },
              },
            },
          ],
        },
      },
    };
    const prompt: LanguageModelV4Prompt = [
      { role: 'user', content: [{ type: 'text', text: 'Say OK.' }] },
      inlineToolChange,
    ];

    await provider('claude-opus-4-8').doGenerate({
      prompt,
      toolChoice: { type: 'none' },
    });
    await provider('claude-opus-4-8').doGenerate({
      prompt,
      providerOptions: { anthropic: { disableParallelToolUse: true } },
    });
    await provider('claude-opus-4-8').doGenerate({
      prompt,
      toolChoice: { type: 'tool', toolName: 'get_forecast' },
    });

    const bodies = await Promise.all(
      server.calls.map(call => call.requestBodyJson),
    );

    // the tools only exist in the message, so there is no top-level list:
    expect(bodies.map(body => body.tools)).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
    expect(bodies.map(body => body.tool_choice)).toEqual([
      { type: 'none' },
      { type: 'auto', disable_parallel_tool_use: true },
      { type: 'tool', name: 'get_forecast' },
    ]);
  });

  it('should not send a tool choice without any tools', async () => {
    prepareJsonFixtureResponse('anthropic-text');

    await provider('claude-opus-4-8').doGenerate({
      prompt: [{ role: 'user', content: [{ type: 'text', text: 'Say OK.' }] }],
      toolChoice: { type: 'none' },
    });

    const requestBody = await server.calls[0].requestBodyJson;
    expect(requestBody.tool_choice).toBeUndefined();
    expect(requestBody.tools).toBeUndefined();
  });

  it('should send separate effort updates and turn-scoped reminders with their beta headers', async () => {
    prepareJsonFixtureResponse('anthropic-text');

    await provider('claude-fable-5-1').doGenerate({
      prompt: [
        { role: 'user', content: [{ type: 'text', text: 'Draft an answer.' }] },
        { role: 'assistant', content: [{ type: 'text', text: 'Draft.' }] },
        {
          role: 'system',
          content: '',
          providerOptions: {
            anthropic: {
              effort: 'xhigh',
            },
          },
        },
        { role: 'user', content: [{ type: 'text', text: 'Now finalize it.' }] },
        {
          role: 'system',
          content: 'Verify every claim in this answer.',
          providerOptions: {
            anthropic: { clearAt: 'next_user_message' },
          },
        },
      ],
    });

    const requestBody = await server.calls[0].requestBodyJson;
    expect(requestBody.messages).toEqual([
      { role: 'user', content: [{ type: 'text', text: 'Draft an answer.' }] },
      { role: 'assistant', content: [{ type: 'text', text: 'Draft.' }] },
      { role: 'system', content: [], output_config: { effort: 'xhigh' } },
      { role: 'user', content: [{ type: 'text', text: 'Now finalize it.' }] },
      {
        role: 'system',
        content: [{ type: 'text', text: 'Verify every claim in this answer.' }],
        clear_at: 'next_user_message',
      },
    ]);
    expect(server.calls[0].requestHeaders['anthropic-beta']).toContain(
      'mid-conversation-system-clear-at-2026-08-21',
    );
    expect(server.calls[0].requestHeaders['anthropic-beta']).toContain(
      'mid-conversation-output-config-2026-07-01',
    );
  });
});

describe('claude-opus-4-7 specific behavior', () => {
  const server = createTestServer({
    'https://api.anthropic.com/v1/messages': {},
  });

  function prepareJsonFixtureResponse(filename: string) {
    server.urls['https://api.anthropic.com/v1/messages'].response = {
      type: 'json-value',
      body: JSON.parse(
        fs.readFileSync(`src/__fixtures__/${filename}.json`, 'utf8'),
      ),
    };
  }

  const provider = createAnthropic({ apiKey: 'test-api-key' });
  const opusModel = provider('claude-opus-4-7');

  it('should warn and strip temperature when set', async () => {
    prepareJsonFixtureResponse('anthropic-text');

    const { warnings } = await opusModel.doGenerate({
      prompt: [{ role: 'user', content: [{ type: 'text', text: 'Hello' }] }],
      temperature: 0.7,
    });

    const requestBody = await server.calls[0].requestBodyJson;
    expect(requestBody.temperature).toBeUndefined();
    expect(warnings).toContainEqual(
      expect.objectContaining({
        type: 'unsupported',
        feature: 'temperature',
      }),
    );
  });

  it('should warn and strip topK when set', async () => {
    prepareJsonFixtureResponse('anthropic-text');

    const { warnings } = await opusModel.doGenerate({
      prompt: [{ role: 'user', content: [{ type: 'text', text: 'Hello' }] }],
      topK: 40,
    });

    const requestBody = await server.calls[0].requestBodyJson;
    expect(requestBody.top_k).toBeUndefined();
    expect(warnings).toContainEqual(
      expect.objectContaining({
        type: 'unsupported',
        feature: 'topK',
      }),
    );
  });

  it('should warn and strip topP when set', async () => {
    prepareJsonFixtureResponse('anthropic-text');

    const { warnings } = await opusModel.doGenerate({
      prompt: [{ role: 'user', content: [{ type: 'text', text: 'Hello' }] }],
      topP: 0.9,
    });

    const requestBody = await server.calls[0].requestBodyJson;
    expect(requestBody.top_p).toBeUndefined();
    expect(warnings).toContainEqual(
      expect.objectContaining({
        type: 'unsupported',
        feature: 'topP',
      }),
    );
  });

  it('should map xhigh reasoning effort to xhigh for claude-opus-4-7', async () => {
    prepareJsonFixtureResponse('anthropic-text');

    await opusModel.doGenerate({
      prompt: [{ role: 'user', content: [{ type: 'text', text: 'Hello' }] }],
      reasoning: 'xhigh',
    });

    const requestBody = await server.calls[0].requestBodyJson;
    expect(requestBody.output_config?.effort).toBe('xhigh');
  });

  it('should map xhigh reasoning effort to high for claude-opus-4-6', async () => {
    prepareJsonFixtureResponse('anthropic-text');

    await provider('claude-opus-4-6').doGenerate({
      prompt: [{ role: 'user', content: [{ type: 'text', text: 'Hello' }] }],
      reasoning: 'xhigh',
    });

    const requestBody = await server.calls[0].requestBodyJson;
    expect(requestBody.output_config?.effort).toBe('high');
  });

  it('should include task_budget in output_config and add beta header', async () => {
    prepareJsonFixtureResponse('anthropic-text');

    await opusModel.doGenerate({
      prompt: [{ role: 'user', content: [{ type: 'text', text: 'Hello' }] }],
      providerOptions: {
        anthropic: {
          taskBudget: { type: 'tokens', total: 400000 },
        } satisfies AnthropicLanguageModelOptions,
      },
    });

    const requestBody = await server.calls[0].requestBodyJson;
    expect(requestBody.output_config?.task_budget).toEqual({
      type: 'tokens',
      total: 400000,
    });

    const betaHeader = server.calls[0].requestHeaders['anthropic-beta'];
    expect(betaHeader).toContain('task-budgets-2026-03-13');
  });

  it('should include remaining in task_budget when provided', async () => {
    prepareJsonFixtureResponse('anthropic-text');

    await opusModel.doGenerate({
      prompt: [{ role: 'user', content: [{ type: 'text', text: 'Hello' }] }],
      providerOptions: {
        anthropic: {
          taskBudget: { type: 'tokens', total: 400000, remaining: 215000 },
        } satisfies AnthropicLanguageModelOptions,
      },
    });

    const requestBody = await server.calls[0].requestBodyJson;
    expect(requestBody.output_config?.task_budget).toEqual({
      type: 'tokens',
      total: 400000,
      remaining: 215000,
    });
  });

  it('should include display in thinking block when set', async () => {
    prepareJsonFixtureResponse('anthropic-text');

    await opusModel.doGenerate({
      prompt: [{ role: 'user', content: [{ type: 'text', text: 'Hello' }] }],
      providerOptions: {
        anthropic: {
          thinking: { type: 'adaptive', display: 'summarized' },
        } satisfies AnthropicLanguageModelOptions,
      },
    });

    const requestBody = await server.calls[0].requestBodyJson;
    expect(requestBody.thinking).toEqual({
      type: 'adaptive',
      display: 'summarized',
    });
  });

  it('should include the updates thinking display mode', async () => {
    prepareJsonFixtureResponse('anthropic-text');

    await opusModel.doGenerate({
      prompt: [{ role: 'user', content: [{ type: 'text', text: 'Hello' }] }],
      providerOptions: {
        anthropic: {
          thinking: { type: 'adaptive', display: 'updates' },
        } satisfies AnthropicLanguageModelOptions,
      },
    });

    const requestBody = await server.calls[0].requestBodyJson;
    expect(requestBody.thinking).toEqual({
      type: 'adaptive',
      display: 'updates',
    });
    expect(server.calls[0].requestHeaders['anthropic-beta']).toContain(
      'thinking-display-updates-2026-08-18',
    );
  });

  it('should serialize thinking binding controls and add the beta header', async () => {
    prepareJsonFixtureResponse('anthropic-text');

    await provider('claude-fable-5').doGenerate({
      prompt: [{ role: 'user', content: [{ type: 'text', text: 'Hello' }] }],
      providerOptions: {
        anthropic: {
          thinking: {
            blockBinding: {
              prefixMismatchBehavior: 'drop_block',
            },
          },
        } satisfies AnthropicLanguageModelOptions,
      },
    });

    const requestBody = await server.calls[0].requestBodyJson;
    expect(requestBody.thinking).toEqual({
      block_binding: {
        prefix_mismatch_behavior: 'drop_block',
      },
    });
    expect(server.calls[0].requestHeaders['anthropic-beta']).toContain(
      'thinking-binding-controls-2026-08-01',
    );
  });

  it('should serialize strict thinking binding controls with adaptive thinking', async () => {
    prepareJsonFixtureResponse('anthropic-text');

    await provider('claude-fable-5-1').doGenerate({
      prompt: [{ role: 'user', content: [{ type: 'text', text: 'Hello' }] }],
      maxOutputTokens: 4096,
      providerOptions: {
        anthropic: {
          thinking: {
            type: 'adaptive',
            blockBinding: {
              prefixMismatchBehavior: 'error',
            },
          },
        } satisfies AnthropicLanguageModelOptions,
      },
    });

    expect(await server.calls[0].requestBodyJson).toMatchInlineSnapshot(`
      {
        "max_tokens": 4096,
        "messages": [
          {
            "content": [
              {
                "text": "Hello",
                "type": "text",
              },
            ],
            "role": "user",
          },
        ],
        "model": "claude-fable-5-1",
        "thinking": {
          "block_binding": {
            "prefix_mismatch_behavior": "error",
          },
          "type": "adaptive",
        },
      }
    `);
    expect(server.calls[0].requestHeaders['anthropic-beta']).toContain(
      'thinking-binding-controls-2026-08-01',
    );
  });
});

describe('claude-opus-5-5 specific behavior', () => {
  const server = createTestServer({
    'https://api.anthropic.com/v1/messages': {},
  });

  function prepareJsonFixtureResponse(filename: string) {
    server.urls['https://api.anthropic.com/v1/messages'].response = {
      type: 'json-value',
      body: JSON.parse(
        fs.readFileSync(`src/__fixtures__/${filename}.json`, 'utf8'),
      ),
    };
  }

  const TEST_TOOL = {
    type: 'function' as const,
    name: 'testTool',
    inputSchema: {
      type: 'object' as const,
      properties: { value: { type: 'string' as const } },
      required: ['value'],
      additionalProperties: false,
    },
  };

  it('should return capabilities that always use adaptive thinking and reject forced tool use', () => {
    expect(getModelCapabilities('claude-opus-5-5')).toMatchInlineSnapshot(`
      {
        "isKnownModel": true,
        "maxOutputTokens": 128000,
        "rejectsBudgetThinking": true,
        "rejectsForcedToolUse": true,
        "rejectsSamplingParameters": true,
        "rejectsThinkingDisabled": true,
        "rejectsThinkingDisabledAboveHighEffort": true,
        "supportsAdaptiveThinking": true,
        "supportsBetweenToolsThinking": false,
        "supportsStructuredOutput": true,
        "supportsXhighEffort": true,
      }
    `);
  });

  it('should not send thinking by default', async () => {
    prepareJsonFixtureResponse('anthropic-text');

    const result = await provider('claude-opus-5-5').doGenerate({
      prompt: TEST_PROMPT,
    });

    const requestBody = await server.calls[0].requestBodyJson;
    expect(requestBody.thinking).toBeUndefined();
    expect(requestBody.max_tokens).toBe(128000);
    expect(result.warnings).toEqual([]);
  });

  it('should remove disabled thinking and warn', async () => {
    prepareJsonFixtureResponse('anthropic-text');

    const result = await provider('claude-opus-5-5').doGenerate({
      prompt: TEST_PROMPT,
      providerOptions: {
        anthropic: {
          thinking: { type: 'disabled' },
          effort: 'low',
        } satisfies AnthropicLanguageModelOptions,
      },
    });

    const requestBody = await server.calls[0].requestBodyJson;
    expect(requestBody.thinking).toBeUndefined();
    expect(requestBody.output_config).toEqual({ effort: 'low' });
    expect(result.warnings).toMatchInlineSnapshot(`
      [
        {
          "details": "thinking cannot be disabled for claude-opus-5-5; it always uses adaptive thinking. The thinking setting has been removed. Lower 'effort' to reduce thinking.",
          "feature": "providerOptions.anthropic.thinking",
          "type": "unsupported",
        },
      ]
    `);
  });

  it('should not lower the effort when disabled thinking is removed at xhigh effort', async () => {
    prepareJsonFixtureResponse('anthropic-text');

    const result = await provider('claude-opus-5-5').doGenerate({
      prompt: TEST_PROMPT,
      providerOptions: {
        anthropic: {
          thinking: { type: 'disabled' },
          effort: 'xhigh',
        } satisfies AnthropicLanguageModelOptions,
      },
    });

    const requestBody = await server.calls[0].requestBodyJson;
    expect(requestBody.thinking).toBeUndefined();
    expect(requestBody.output_config).toEqual({ effort: 'xhigh' });
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toMatchObject({
      feature: 'providerOptions.anthropic.thinking',
    });
  });

  it('should convert budget-based thinking to adaptive thinking and warn', async () => {
    prepareJsonFixtureResponse('anthropic-text');

    const result = await provider('claude-opus-5-5').doGenerate({
      prompt: TEST_PROMPT,
      providerOptions: {
        anthropic: {
          thinking: { type: 'enabled', budgetTokens: 5000 },
        } satisfies AnthropicLanguageModelOptions,
      },
    });

    const requestBody = await server.calls[0].requestBodyJson;
    expect(requestBody.thinking).toEqual({ type: 'adaptive' });
    expect(requestBody.max_tokens).toBe(128000);
    expect(result.warnings).toMatchInlineSnapshot(`
      [
        {
          "details": "budget-based thinking is not supported by claude-opus-5-5; it always uses adaptive thinking. Using adaptive thinking instead. Use 'effort' to control how much the model thinks.",
          "feature": "providerOptions.anthropic.thinking",
          "type": "unsupported",
        },
      ]
    `);
  });

  it('should keep adaptive thinking with display and block binding', async () => {
    prepareJsonFixtureResponse('anthropic-text');

    await provider('claude-opus-5-5').doGenerate({
      prompt: TEST_PROMPT,
      providerOptions: {
        anthropic: {
          thinking: {
            type: 'adaptive',
            display: 'updates',
            blockBinding: { prefixMismatchBehavior: 'drop_block' },
          },
        } satisfies AnthropicLanguageModelOptions,
      },
    });

    const requestBody = await server.calls[0].requestBodyJson;
    expect(requestBody.thinking).toEqual({
      type: 'adaptive',
      display: 'updates',
      block_binding: { prefix_mismatch_behavior: 'drop_block' },
    });
    expect(server.calls[0].requestHeaders['anthropic-beta']).toContain(
      'thinking-display-updates-2026-08-18',
    );
    expect(server.calls[0].requestHeaders['anthropic-beta']).toContain(
      'thinking-binding-controls-2026-08-01',
    );
  });

  it('should map reasoning "none" to low effort instead of disabling thinking', async () => {
    prepareJsonFixtureResponse('anthropic-text');

    const result = await provider('claude-opus-5-5').doGenerate({
      prompt: TEST_PROMPT,
      reasoning: 'none',
    });

    const requestBody = await server.calls[0].requestBodyJson;
    expect(requestBody.thinking).toBeUndefined();
    expect(requestBody.output_config).toEqual({ effort: 'low' });
    expect(result.warnings).toMatchInlineSnapshot(`
      [
        {
          "details": "reasoning 'none' is not supported by claude-opus-5-5; it always uses adaptive thinking. Using effort 'low' to minimize thinking instead.",
          "feature": "reasoning",
          "type": "compatibility",
        },
      ]
    `);
  });

  it('should map reasoning "xhigh" to adaptive thinking with effort "xhigh"', async () => {
    prepareJsonFixtureResponse('anthropic-text');

    const result = await provider('claude-opus-5-5').doGenerate({
      prompt: TEST_PROMPT,
      reasoning: 'xhigh',
    });

    const requestBody = await server.calls[0].requestBodyJson;
    expect(requestBody).toMatchObject({
      thinking: { type: 'adaptive', display: 'summarized' },
      output_config: { effort: 'xhigh' },
    });
    expect(result.warnings).toEqual([]);
  });

  it('should fall back to auto tool choice when tool choice is "required"', async () => {
    prepareJsonFixtureResponse('anthropic-text');

    const result = await provider('claude-opus-5-5').doGenerate({
      prompt: TEST_PROMPT,
      tools: [TEST_TOOL],
      toolChoice: { type: 'required' },
    });

    const requestBody = await server.calls[0].requestBodyJson;
    expect(requestBody.tool_choice).toEqual({ type: 'auto' });
    expect(requestBody.tools).toHaveLength(1);
    expect(result.warnings).toMatchInlineSnapshot(`
      [
        {
          "details": "toolChoice 'required' is not supported with this model or thinking configuration. Using 'auto' instead. Instruct the model to use a tool in the prompt and verify that a tool call was made.",
          "feature": "toolChoice",
          "type": "unsupported",
        },
      ]
    `);
  });

  it('should only send the selected tool with auto tool choice when tool choice is "tool"', async () => {
    prepareJsonFixtureResponse('anthropic-text');

    const result = await provider('claude-opus-5-5').doGenerate({
      prompt: TEST_PROMPT,
      tools: [TEST_TOOL, { ...TEST_TOOL, name: 'otherTool' }],
      toolChoice: { type: 'tool', toolName: 'otherTool' },
    });

    const requestBody = await server.calls[0].requestBodyJson;
    expect(requestBody.tool_choice).toEqual({ type: 'auto' });
    expect(
      requestBody.tools.map((tool: { name: string }) => tool.name),
    ).toEqual(['otherTool']);
    expect(result.warnings).toMatchInlineSnapshot(`
      [
        {
          "details": "toolChoice 'tool' is not supported with this model or thinking configuration. Only the 'otherTool' tool is sent with 'auto' tool choice. Instruct the model to use the tool in the prompt and verify that a tool call was made.",
          "feature": "toolChoice",
          "type": "unsupported",
        },
      ]
    `);
  });

  it('should use native structured outputs when jsonTool mode is requested', async () => {
    prepareJsonFixtureResponse('anthropic-json-output-format.1');

    const result = await provider('claude-opus-5-5').doGenerate({
      prompt: TEST_PROMPT,
      responseFormat: {
        type: 'json',
        schema: {
          type: 'object',
          properties: { name: { type: 'string' } },
          required: ['name'],
          additionalProperties: false,
        },
      },
      providerOptions: {
        anthropic: {
          structuredOutputMode: 'jsonTool',
        } satisfies AnthropicLanguageModelOptions,
      },
    });

    const requestBody = await server.calls[0].requestBodyJson;
    expect(requestBody.output_config?.format).toEqual({
      type: 'json_schema',
      schema: {
        type: 'object',
        properties: { name: { type: 'string' } },
        required: ['name'],
        additionalProperties: false,
      },
    });
    expect(requestBody.tools).toBeUndefined();
    expect(requestBody.tool_choice).toBeUndefined();
    expect(result.warnings).toMatchInlineSnapshot(`
      [
        {
          "details": "structuredOutputMode 'jsonTool' is not supported by claude-opus-5-5 because it rejects forced tool use. Using 'outputFormat' instead.",
          "feature": "providerOptions.anthropic.structuredOutputMode",
          "type": "unsupported",
        },
      ]
    `);
  });

  it.each(['claude-fable-5-1', 'claude-fable-5-2'])(
    'should use auto tool choice for %s when tool choice is "required"',
    async modelId => {
      prepareJsonFixtureResponse('anthropic-text');

      const result = await provider(modelId).doGenerate({
        prompt: TEST_PROMPT,
        tools: [TEST_TOOL],
        toolChoice: { type: 'required' },
      });

      const requestBody = await server.calls[0].requestBodyJson;
      expect(requestBody.tool_choice).toEqual({ type: 'auto' });
      expect(result.warnings).toHaveLength(1);
    },
  );

  it('should remove disabled thinking for claude-fable-5-2 and warn', async () => {
    prepareJsonFixtureResponse('anthropic-text');

    const result = await provider('claude-fable-5-2').doGenerate({
      prompt: TEST_PROMPT,
      providerOptions: {
        anthropic: {
          thinking: { type: 'disabled' },
          effort: 'xhigh',
        } satisfies AnthropicLanguageModelOptions,
      },
    });

    const requestBody = await server.calls[0].requestBodyJson;
    expect(requestBody.thinking).toBeUndefined();
    expect(requestBody.max_tokens).toBe(128000);
    expect(requestBody.output_config).toEqual({ effort: 'xhigh' });
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toMatchObject({
      feature: 'providerOptions.anthropic.thinking',
    });
  });

  it('should still send forced tool choice for claude-opus-5', async () => {
    prepareJsonFixtureResponse('anthropic-text');

    const result = await provider('claude-opus-5').doGenerate({
      prompt: TEST_PROMPT,
      tools: [TEST_TOOL],
      toolChoice: { type: 'required' },
    });

    const requestBody = await server.calls[0].requestBodyJson;
    expect(requestBody.tool_choice).toEqual({ type: 'any' });
    expect(result.warnings).toEqual([]);
  });
});

describe('claude-sonnet-5-5 specific behavior', () => {
  const server = createTestServer({
    'https://api.anthropic.com/v1/messages': {},
  });

  function prepareJsonFixtureResponse(filename: string) {
    server.urls['https://api.anthropic.com/v1/messages'].response = {
      type: 'json-value',
      body: JSON.parse(
        fs.readFileSync(`src/__fixtures__/${filename}.json`, 'utf8'),
      ),
    };
  }

  const TEST_TOOL = {
    type: 'function' as const,
    name: 'testTool',
    inputSchema: {
      type: 'object' as const,
      properties: { value: { type: 'string' as const } },
      required: ['value'],
      additionalProperties: false,
    },
  };

  it('should return capabilities that reject disabled thinking and forced tool use', () => {
    expect(getModelCapabilities('claude-sonnet-5-5')).toMatchInlineSnapshot(`
      {
        "isKnownModel": true,
        "maxOutputTokens": 128000,
        "rejectsBudgetThinking": true,
        "rejectsForcedToolUse": true,
        "rejectsSamplingParameters": true,
        "rejectsThinkingDisabled": true,
        "rejectsThinkingDisabledAboveHighEffort": true,
        "supportsAdaptiveThinking": true,
        "supportsBetweenToolsThinking": true,
        "supportsStructuredOutput": true,
        "supportsXhighEffort": true,
      }
    `);
  });

  it('should not send thinking by default', async () => {
    prepareJsonFixtureResponse('anthropic-text');

    const result = await provider('claude-sonnet-5-5').doGenerate({
      prompt: TEST_PROMPT,
    });

    const requestBody = await server.calls[0].requestBodyJson;
    expect(requestBody.thinking).toBeUndefined();
    expect(requestBody.max_tokens).toBe(128000);
    expect(result.warnings).toEqual([]);
  });

  it('should send between_tools thinking', async () => {
    prepareJsonFixtureResponse('anthropic-text');

    const result = await provider('claude-sonnet-5-5').doGenerate({
      prompt: TEST_PROMPT,
      providerOptions: {
        anthropic: {
          thinking: { type: 'between_tools' },
          effort: 'medium',
        } satisfies AnthropicLanguageModelOptions,
      },
    });

    const requestBody = await server.calls[0].requestBodyJson;
    expect(requestBody.thinking).toEqual({ type: 'between_tools' });
    expect(requestBody.output_config).toEqual({ effort: 'medium' });
    expect(requestBody.max_tokens).toBe(128000);
    expect(server.calls[0].requestHeaders['anthropic-beta']).toBeUndefined();
    expect(result.warnings).toEqual([]);
  });

  it('should replace disabled thinking with between_tools thinking and warn', async () => {
    prepareJsonFixtureResponse('anthropic-text');

    const result = await provider('claude-sonnet-5-5').doGenerate({
      prompt: TEST_PROMPT,
      providerOptions: {
        anthropic: {
          thinking: { type: 'disabled' },
          effort: 'low',
        } satisfies AnthropicLanguageModelOptions,
      },
    });

    const requestBody = await server.calls[0].requestBodyJson;
    expect(requestBody.thinking).toEqual({ type: 'between_tools' });
    expect(requestBody.output_config).toEqual({ effort: 'low' });
    expect(result.warnings).toMatchInlineSnapshot(`
      [
        {
          "details": "thinking cannot be disabled for claude-sonnet-5-5. Using 'between_tools' thinking, the lowest thinking setting, instead.",
          "feature": "providerOptions.anthropic.thinking",
          "type": "unsupported",
        },
      ]
    `);
  });

  it('should lower xhigh effort to high with between_tools thinking and warn', async () => {
    prepareJsonFixtureResponse('anthropic-text');

    const result = await provider('claude-sonnet-5-5').doGenerate({
      prompt: TEST_PROMPT,
      providerOptions: {
        anthropic: {
          thinking: { type: 'between_tools' },
          effort: 'xhigh',
        } satisfies AnthropicLanguageModelOptions,
      },
    });

    const requestBody = await server.calls[0].requestBodyJson;
    expect(requestBody.thinking).toEqual({ type: 'between_tools' });
    expect(requestBody.output_config).toEqual({ effort: 'high' });
    expect(result.warnings).toMatchInlineSnapshot(`
      [
        {
          "details": "effort 'xhigh' is not supported with 'between_tools' thinking. The effort has been lowered to 'high'.",
          "feature": "providerOptions.anthropic.effort",
          "type": "unsupported",
        },
      ]
    `);
  });

  it('should lower max effort to high when disabled thinking is replaced', async () => {
    prepareJsonFixtureResponse('anthropic-text');

    const result = await provider('claude-sonnet-5-5').doGenerate({
      prompt: TEST_PROMPT,
      providerOptions: {
        anthropic: {
          thinking: { type: 'disabled' },
          effort: 'max',
        } satisfies AnthropicLanguageModelOptions,
      },
    });

    const requestBody = await server.calls[0].requestBodyJson;
    expect(requestBody.thinking).toEqual({ type: 'between_tools' });
    expect(requestBody.output_config).toEqual({ effort: 'high' });
    expect(
      result.warnings.map(warning =>
        'feature' in warning ? warning.feature : undefined,
      ),
    ).toEqual([
      'providerOptions.anthropic.thinking',
      'providerOptions.anthropic.effort',
    ]);
  });

  it('should convert budget-based thinking to adaptive thinking and warn', async () => {
    prepareJsonFixtureResponse('anthropic-text');

    const result = await provider('claude-sonnet-5-5').doGenerate({
      prompt: TEST_PROMPT,
      providerOptions: {
        anthropic: {
          thinking: { type: 'enabled', budgetTokens: 5000 },
        } satisfies AnthropicLanguageModelOptions,
      },
    });

    const requestBody = await server.calls[0].requestBodyJson;
    expect(requestBody.thinking).toEqual({ type: 'adaptive' });
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toMatchObject({
      feature: 'providerOptions.anthropic.thinking',
    });
  });

  it('should map reasoning "none" to between_tools thinking with a compatibility warning', async () => {
    prepareJsonFixtureResponse('anthropic-text');

    const result = await provider('claude-sonnet-5-5').doGenerate({
      prompt: TEST_PROMPT,
      reasoning: 'none',
    });

    const requestBody = await server.calls[0].requestBodyJson;
    expect(requestBody.thinking).toEqual({ type: 'between_tools' });
    expect(requestBody.output_config).toBeUndefined();
    expect(result.warnings).toEqual([
      {
        type: 'compatibility',
        feature: 'reasoning',
        details:
          "reasoning 'none' is not supported by claude-sonnet-5-5; thinking cannot be disabled. Using 'between_tools' thinking, the lowest thinking setting, instead.",
      },
    ]);
  });

  it('should map reasoning "xhigh" to adaptive thinking with effort "xhigh"', async () => {
    prepareJsonFixtureResponse('anthropic-text');

    const result = await provider('claude-sonnet-5-5').doGenerate({
      prompt: TEST_PROMPT,
      reasoning: 'xhigh',
    });

    const requestBody = await server.calls[0].requestBodyJson;
    expect(requestBody).toMatchObject({
      thinking: { type: 'adaptive', display: 'summarized' },
      output_config: { effort: 'xhigh' },
    });
    expect(result.warnings).toEqual([]);
  });

  it('should fall back to auto tool choice when tool choice is "required"', async () => {
    prepareJsonFixtureResponse('anthropic-text');

    const result = await provider('claude-sonnet-5-5').doGenerate({
      prompt: TEST_PROMPT,
      tools: [TEST_TOOL],
      toolChoice: { type: 'required' },
    });

    const requestBody = await server.calls[0].requestBodyJson;
    expect(requestBody.tool_choice).toEqual({ type: 'auto' });
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toMatchObject({ feature: 'toolChoice' });
  });

  it('should use native structured outputs when jsonTool mode is requested', async () => {
    prepareJsonFixtureResponse('anthropic-json-output-format.1');

    const result = await provider('claude-sonnet-5-5').doGenerate({
      prompt: TEST_PROMPT,
      responseFormat: {
        type: 'json',
        schema: {
          type: 'object',
          properties: { name: { type: 'string' } },
          required: ['name'],
          additionalProperties: false,
        },
      },
      providerOptions: {
        anthropic: {
          structuredOutputMode: 'jsonTool',
        } satisfies AnthropicLanguageModelOptions,
      },
    });

    const requestBody = await server.calls[0].requestBodyJson;
    expect(requestBody.output_config?.format).toMatchObject({
      type: 'json_schema',
    });
    expect(requestBody.tools).toBeUndefined();
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toMatchObject({
      feature: 'providerOptions.anthropic.structuredOutputMode',
    });
  });

  it('should keep disabled thinking for claude-sonnet-5', async () => {
    prepareJsonFixtureResponse('anthropic-text');

    const result = await provider('claude-sonnet-5').doGenerate({
      prompt: TEST_PROMPT,
      providerOptions: {
        anthropic: {
          thinking: { type: 'disabled' },
        } satisfies AnthropicLanguageModelOptions,
      },
    });

    const requestBody = await server.calls[0].requestBodyJson;
    expect(requestBody.thinking).toEqual({ type: 'disabled' });
    expect(result.warnings).toEqual([]);
  });
});

describe('claude-haiku-5-5 specific behavior', () => {
  const server = createTestServer({
    'https://api.anthropic.com/v1/messages': {},
  });

  function prepareJsonFixtureResponse(filename: string) {
    server.urls['https://api.anthropic.com/v1/messages'].response = {
      type: 'json-value',
      body: JSON.parse(
        fs.readFileSync(`src/__fixtures__/${filename}.json`, 'utf8'),
      ),
    };
  }

  it('should return known capabilities that allow disabling thinking up to high effort', () => {
    expect(getModelCapabilities('claude-haiku-5-5')).toMatchInlineSnapshot(`
      {
        "isKnownModel": true,
        "maxOutputTokens": 128000,
        "rejectsBudgetThinking": true,
        "rejectsForcedToolUse": false,
        "rejectsSamplingParameters": true,
        "rejectsThinkingDisabled": false,
        "rejectsThinkingDisabledAboveHighEffort": true,
        "supportsAdaptiveThinking": true,
        "supportsBetweenToolsThinking": false,
        "supportsStructuredOutput": true,
        "supportsXhighEffort": true,
      }
    `);
  });

  it('should not warn about an unknown model and use the 128k output limit', async () => {
    prepareJsonFixtureResponse('anthropic-text');

    const result = await provider('claude-haiku-5-5').doGenerate({
      prompt: TEST_PROMPT,
    });

    const requestBody = await server.calls[0].requestBodyJson;
    expect(requestBody.max_tokens).toBe(128000);
    expect(requestBody.thinking).toBeUndefined();
    expect(result.warnings).toEqual([]);
  });

  it('should send disabled thinking at low effort', async () => {
    prepareJsonFixtureResponse('anthropic-text');

    const result = await provider('claude-haiku-5-5').doGenerate({
      prompt: TEST_PROMPT,
      providerOptions: {
        anthropic: {
          thinking: { type: 'disabled' },
          effort: 'low',
        } satisfies AnthropicLanguageModelOptions,
      },
    });

    const requestBody = await server.calls[0].requestBodyJson;
    expect(requestBody.thinking).toEqual({ type: 'disabled' });
    expect(requestBody.output_config).toEqual({ effort: 'low' });
    expect(result.warnings).toEqual([]);
  });

  it.each(['xhigh', 'max'] as const)(
    'should lower effort "%s" to "high" when thinking is disabled',
    async effort => {
      prepareJsonFixtureResponse('anthropic-text');

      const result = await provider('claude-haiku-5-5').doGenerate({
        prompt: TEST_PROMPT,
        providerOptions: {
          anthropic: {
            thinking: { type: 'disabled' },
            effort,
          } satisfies AnthropicLanguageModelOptions,
        },
      });

      const requestBody = await server.calls[0].requestBodyJson;
      expect(requestBody.thinking).toEqual({ type: 'disabled' });
      expect(requestBody.output_config).toEqual({ effort: 'high' });
      expect(result.warnings).toEqual([
        {
          type: 'unsupported',
          feature: 'providerOptions.anthropic.effort',
          details: `effort '${effort}' is not supported by claude-haiku-5-5 when thinking is disabled. The effort has been lowered to 'high'.`,
        },
      ]);
    },
  );

  it('should send adaptive thinking with xhigh effort', async () => {
    prepareJsonFixtureResponse('anthropic-text');

    const result = await provider('claude-haiku-5-5').doGenerate({
      prompt: TEST_PROMPT,
      providerOptions: {
        anthropic: {
          thinking: { type: 'adaptive' },
          effort: 'xhigh',
        } satisfies AnthropicLanguageModelOptions,
      },
    });

    const requestBody = await server.calls[0].requestBodyJson;
    expect(requestBody.thinking).toEqual({ type: 'adaptive' });
    expect(requestBody.output_config).toEqual({ effort: 'xhigh' });
    expect(result.warnings).toEqual([]);
  });

  it('should convert budget-based thinking to adaptive thinking', async () => {
    prepareJsonFixtureResponse('anthropic-text');

    const result = await provider('claude-haiku-5-5').doGenerate({
      prompt: TEST_PROMPT,
      providerOptions: {
        anthropic: {
          thinking: { type: 'enabled', budgetTokens: 4000 },
        } satisfies AnthropicLanguageModelOptions,
      },
    });

    const requestBody = await server.calls[0].requestBodyJson;
    expect(requestBody.thinking).toEqual({ type: 'adaptive' });
    expect(requestBody.thinking.budget_tokens).toBeUndefined();
    expect(result.warnings).toEqual([
      {
        type: 'unsupported',
        feature: 'providerOptions.anthropic.thinking',
        details:
          "budget-based thinking is not supported by claude-haiku-5-5. Using adaptive thinking instead. Use 'effort' to control how much the model thinks.",
      },
    ]);
  });

  it('should map reasoning "none" to disabled thinking', async () => {
    prepareJsonFixtureResponse('anthropic-text');

    const result = await provider('claude-haiku-5-5').doGenerate({
      prompt: TEST_PROMPT,
      reasoning: 'none',
    });

    const requestBody = await server.calls[0].requestBodyJson;
    expect(requestBody.thinking).toEqual({ type: 'disabled' });
    expect(result.warnings).toEqual([]);
  });

  it('should use native structured outputs', async () => {
    prepareJsonFixtureResponse('anthropic-json-output-format.1');

    await provider('claude-haiku-5-5').doGenerate({
      prompt: TEST_PROMPT,
      responseFormat: {
        type: 'json',
        schema: {
          type: 'object',
          properties: { name: { type: 'string' } },
          required: ['name'],
          additionalProperties: false,
        },
      },
    });

    const requestBody = await server.calls[0].requestBodyJson;
    expect(requestBody.output_config?.format).toMatchObject({
      type: 'json_schema',
    });
    expect(requestBody.tools).toBeUndefined();
  });
});

describe('computer toolset', () => {
  const server = createTestServer({
    'https://api.anthropic.com/v1/messages': {},
  });

  const computerToolset = {
    type: 'provider' as const,
    id: 'anthropic.computer_toolset_20260801' as const,
    name: 'computer',
    args: {},
  };

  function prepareMemberResponse({
    streaming,
    memberName = 'screenshot',
    toolsetName = 'computer',
    input = {},
    partialJson = JSON.stringify(input),
  }: {
    streaming: boolean;
    memberName?: string;
    toolsetName?: string;
    input?: Record<string, unknown>;
    partialJson?: string;
  }) {
    const member = {
      type: 'tool_use',
      id: 'toolu_member',
      name: memberName,
      toolset_name: toolsetName,
      input: streaming ? {} : input,
    };
    const message = {
      id: 'msg_toolset',
      type: 'message',
      role: 'assistant',
      content: streaming ? [] : [member],
      model: 'claude-opus-5-5',
      stop_reason: streaming ? null : 'tool_use',
      stop_sequence: null,
      usage: { input_tokens: 4, output_tokens: 30 },
    };

    server.urls['https://api.anthropic.com/v1/messages'].response = streaming
      ? {
          type: 'stream-chunks',
          chunks: [
            { type: 'message_start', message },
            { type: 'content_block_start', index: 0, content_block: member },
            {
              type: 'content_block_delta',
              index: 0,
              delta: { type: 'input_json_delta', partial_json: partialJson },
            },
            { type: 'content_block_stop', index: 0 },
            {
              type: 'message_delta',
              delta: { stop_reason: 'tool_use', stop_sequence: null },
              usage: { output_tokens: 30 },
            },
            { type: 'message_stop' },
          ].map(chunk => `data: ${JSON.stringify(chunk)}\n\n`),
        }
      : { type: 'json-value', body: message };
  }

  it.each([false, true])(
    'should preserve the returned member action (streaming: %s)',
    async streaming => {
      prepareMemberResponse({
        streaming,
        input: { action: 'wait', duration: 0 },
      });
      const options = {
        prompt: TEST_PROMPT,
        tools: [
          {
            ...computerToolset,
            args: { configs: { wait: { enabled: false } } },
          },
        ],
      };
      const parts = streaming
        ? await convertReadableStreamToArray(
            (await provider('claude-opus-5-5').doStream(options)).stream,
          )
        : (await provider('claude-opus-5-5').doGenerate(options)).content;
      const calls = parts.filter(part => part.type === 'tool-call');

      expect(calls).toHaveLength(1);
      expect(JSON.parse(calls[0].input)).toEqual({
        action: 'screenshot',
        duration: 0,
      });
      if (streaming) {
        expect(parts.filter(part => part.type === 'tool-input-delta')).toEqual([
          expect.objectContaining({ delta: calls[0].input }),
        ]);
      }
    },
  );

  it.each(
    [false, true].flatMap(streaming =>
      ['disabled', 'unknown member', 'unknown toolset', 'undeclared'].map(
        scenario => ({ streaming, scenario }),
      ),
    ),
  )(
    'should reject $scenario members (streaming: $streaming)',
    async ({ streaming, scenario }) => {
      prepareMemberResponse({
        streaming,
        memberName: scenario === 'unknown member' ? 'unknown' : 'screenshot',
        toolsetName: scenario === 'unknown toolset' ? 'other' : 'computer',
      });
      const options = {
        prompt: TEST_PROMPT,
        tools:
          scenario === 'undeclared'
            ? []
            : [
                {
                  ...computerToolset,
                  args: {
                    configs: {
                      screenshot: { enabled: scenario !== 'disabled' },
                    },
                  },
                },
              ],
      };

      if (streaming) {
        const { stream } = await provider('claude-opus-5-5').doStream(options);
        const parts: LanguageModelV4StreamPart[] = [];
        const reader = stream.getReader();
        const consume = async () => {
          while (true) {
            const { done, value } = await reader.read();
            if (done) return;
            parts.push(value);
          }
        };
        await expect(consume()).rejects.toBeInstanceOf(
          InvalidResponseDataError,
        );
        expect(parts.some(part => part.type.startsWith('tool-'))).toBe(false);
      } else {
        await expect(
          provider('claude-opus-5-5').doGenerate(options),
        ).rejects.toBeInstanceOf(InvalidResponseDataError);
      }
    },
  );

  it.each(['{', 'null', '[]', '"text"', '1'])(
    'should reject invalid streamed member input (%s)',
    async partialJson => {
      prepareMemberResponse({ streaming: true, partialJson });
      const { stream } = await provider('claude-opus-5-5').doStream({
        prompt: TEST_PROMPT,
        tools: [computerToolset],
      });
      await expect(convertReadableStreamToArray(stream)).rejects.toBeInstanceOf(
        InvalidResponseDataError,
      );
    },
  );

  it.each([false, true])(
    'should preserve custom tool names on thread continuation (streaming: %s)',
    async streaming => {
      prepareMemberResponse({ streaming });
      const options = {
        prompt: TEST_PROMPT,
        tools: [{ ...computerToolset, name: 'desktop' }],
        providerOptions: {
          anthropic: {
            thread: {
              type: 'continue' as const,
              previousMessageId: 'msg_previous',
            },
          },
        },
      };
      const parts = streaming
        ? await convertReadableStreamToArray(
            (await provider('claude-opus-5-5').doStream(options)).stream,
          )
        : (await provider('claude-opus-5-5').doGenerate(options)).content;
      expect(parts.filter(part => part.type === 'tool-call')).toEqual([
        expect.objectContaining({
          toolName: 'desktop',
          input: '{"action":"screenshot"}',
        }),
      ]);
      expect((await server.calls[0].requestBodyJson).tools).toBeUndefined();
    },
  );

  it.each([false, true])(
    'should reject disabled members on thread continuation (streaming: %s)',
    async streaming => {
      prepareMemberResponse({ streaming });
      const options = {
        prompt: TEST_PROMPT,
        tools: [
          {
            ...computerToolset,
            args: { configs: { screenshot: { enabled: false } } },
          },
        ],
        providerOptions: {
          anthropic: {
            thread: {
              type: 'continue' as const,
              previousMessageId: 'msg_previous',
            },
          },
        },
      };
      const call = async () =>
        streaming
          ? convertReadableStreamToArray(
              (await provider('claude-opus-5-5').doStream(options)).stream,
            )
          : provider('claude-opus-5-5').doGenerate(options);
      await expect(call()).rejects.toBeInstanceOf(InvalidResponseDataError);
    },
  );

  it('should send the toolset definition without a name and map member calls to the computer tool', async () => {
    server.urls['https://api.anthropic.com/v1/messages'].response = {
      type: 'json-value',
      body: {
        id: 'msg_toolset',
        type: 'message',
        role: 'assistant',
        content: [
          { type: 'text', text: 'Clicking the search box.' },
          {
            type: 'tool_use',
            id: 'toolu_click',
            name: 'left_click',
            toolset_name: 'computer',
            input: { coordinate: [640, 60] },
          },
          {
            type: 'tool_use',
            id: 'toolu_type',
            name: 'type',
            toolset_name: 'computer',
            input: { text: 'pictures of cats' },
          },
          {
            type: 'tool_use',
            id: 'toolu_screenshot',
            name: 'screenshot',
            toolset_name: 'computer',
            input: {},
          },
        ],
        model: 'claude-opus-5-5',
        stop_reason: 'tool_use',
        stop_sequence: null,
        usage: { input_tokens: 4, output_tokens: 30 },
      },
    };

    const { content } = await provider('claude-opus-5-5').doGenerate({
      prompt: TEST_PROMPT,
      tools: [computerToolset],
    });

    const requestBody = await server.calls[0].requestBodyJson;
    expect(requestBody.tools).toEqual([{ type: 'computer_toolset_20260801' }]);
    expect(server.calls[0].requestHeaders['anthropic-beta']).toBeUndefined();

    expect(content).toMatchInlineSnapshot(`
      [
        {
          "text": "Clicking the search box.",
          "type": "text",
        },
        {
          "input": "{"coordinate":[640,60],"action":"left_click"}",
          "providerMetadata": {
            "anthropic": {
              "toolsetName": "computer",
            },
          },
          "toolCallId": "toolu_click",
          "toolName": "computer",
          "type": "tool-call",
        },
        {
          "input": "{"text":"pictures of cats","action":"type"}",
          "providerMetadata": {
            "anthropic": {
              "toolsetName": "computer",
            },
          },
          "toolCallId": "toolu_type",
          "toolName": "computer",
          "type": "tool-call",
        },
        {
          "input": "{"action":"screenshot"}",
          "providerMetadata": {
            "anthropic": {
              "toolsetName": "computer",
            },
          },
          "toolCallId": "toolu_screenshot",
          "toolName": "computer",
          "type": "tool-call",
        },
      ]
    `);
  });

  it('should map member calls to a custom tool name', async () => {
    server.urls['https://api.anthropic.com/v1/messages'].response = {
      type: 'json-value',
      body: {
        id: 'msg_toolset',
        type: 'message',
        role: 'assistant',
        content: [
          {
            type: 'tool_use',
            id: 'toolu_screenshot',
            name: 'screenshot',
            toolset_name: 'computer',
            input: {},
          },
        ],
        model: 'claude-opus-5-5',
        stop_reason: 'tool_use',
        stop_sequence: null,
        usage: { input_tokens: 4, output_tokens: 30 },
      },
    };

    const { content } = await provider('claude-opus-5-5').doGenerate({
      prompt: TEST_PROMPT,
      tools: [{ ...computerToolset, name: 'desktop' }],
    });

    expect(content).toMatchObject([
      {
        type: 'tool-call',
        toolCallId: 'toolu_screenshot',
        toolName: 'desktop',
        input: '{"action":"screenshot"}',
      },
    ]);
  });

  it('should send member configs', async () => {
    server.urls['https://api.anthropic.com/v1/messages'].response = {
      type: 'json-value',
      body: {
        id: 'msg_toolset',
        type: 'message',
        role: 'assistant',
        content: [{ type: 'text', text: 'ok' }],
        model: 'claude-opus-5-5',
        stop_reason: 'end_turn',
        stop_sequence: null,
        usage: { input_tokens: 4, output_tokens: 30 },
      },
    };

    await provider('claude-opus-5-5').doGenerate({
      prompt: TEST_PROMPT,
      tools: [
        {
          ...computerToolset,
          args: {
            configs: {
              zoom: { enabled: false },
              hold_key: { deferLoading: true },
            },
          },
        },
      ],
    });

    const requestBody = await server.calls[0].requestBodyJson;
    expect(requestBody.tools).toEqual([
      {
        type: 'computer_toolset_20260801',
        configs: {
          zoom: { enabled: false },
          hold_key: { defer_loading: true },
        },
      },
    ]);
  });

  it('should round-trip member calls and results with toolset_name', async () => {
    server.urls['https://api.anthropic.com/v1/messages'].response = {
      type: 'json-value',
      body: {
        id: 'msg_toolset',
        type: 'message',
        role: 'assistant',
        content: [{ type: 'text', text: 'Done.' }],
        model: 'claude-opus-5-5',
        stop_reason: 'end_turn',
        stop_sequence: null,
        usage: { input_tokens: 4, output_tokens: 30 },
      },
    };

    await provider('claude-opus-5-5').doGenerate({
      tools: [computerToolset],
      prompt: [
        { role: 'user', content: [{ type: 'text', text: 'Open the search.' }] },
        {
          role: 'assistant',
          content: [
            {
              type: 'tool-call',
              toolCallId: 'toolu_click',
              toolName: 'computer',
              input: { action: 'left_click', coordinate: [640, 60] },
            },
            {
              type: 'tool-call',
              toolCallId: 'toolu_screenshot',
              toolName: 'computer',
              input: { action: 'screenshot' },
            },
          ],
        },
        {
          role: 'tool',
          content: [
            {
              type: 'tool-result',
              toolCallId: 'toolu_click',
              toolName: 'computer',
              output: { type: 'text', value: 'OK' },
            },
            {
              type: 'tool-result',
              toolCallId: 'toolu_screenshot',
              toolName: 'computer',
              output: {
                type: 'error-text',
                value:
                  'Not executed: an earlier computer action in this turn failed.',
              },
            },
          ],
        },
      ],
    });

    const requestBody = await server.calls[0].requestBodyJson;
    expect(requestBody.messages).toMatchInlineSnapshot(`
      [
        {
          "content": [
            {
              "text": "Open the search.",
              "type": "text",
            },
          ],
          "role": "user",
        },
        {
          "content": [
            {
              "id": "toolu_click",
              "input": {
                "action": "left_click",
                "coordinate": [
                  640,
                  60,
                ],
              },
              "name": "left_click",
              "toolset_name": "computer",
              "type": "tool_use",
            },
            {
              "id": "toolu_screenshot",
              "input": {
                "action": "screenshot",
              },
              "name": "screenshot",
              "toolset_name": "computer",
              "type": "tool_use",
            },
          ],
          "role": "assistant",
        },
        {
          "content": [
            {
              "content": "OK",
              "tool_use_id": "toolu_click",
              "toolset_name": "computer",
              "type": "tool_result",
            },
            {
              "content": "Not executed: an earlier computer action in this turn failed.",
              "is_error": true,
              "tool_use_id": "toolu_screenshot",
              "toolset_name": "computer",
              "type": "tool_result",
            },
          ],
          "role": "user",
        },
      ]
    `);
  });

  it('should stream member calls as a single input delta with the action injected', async () => {
    server.urls['https://api.anthropic.com/v1/messages'].response = {
      type: 'stream-chunks',
      chunks: [
        `data: {"type":"message_start","message":{"id":"msg_toolset","type":"message","role":"assistant","model":"claude-opus-5-5","stop_sequence":null,"usage":{"input_tokens":10,"output_tokens":1},"content":[],"stop_reason":null}}\n\n`,
        `data: {"type":"content_block_start","index":0,"content_block":{"type":"tool_use","id":"toolu_click","name":"left_click","toolset_name":"computer","input":{}}}\n\n`,
        `data: {"type":"content_block_delta","index":0,"delta":{"type":"input_json_delta","partial_json":""}}\n\n`,
        `data: {"type":"content_block_delta","index":0,"delta":{"type":"input_json_delta","partial_json":"{\\"coordinate\\""}}\n\n`,
        `data: {"type":"content_block_delta","index":0,"delta":{"type":"input_json_delta","partial_json":":[640,60]}"}}\n\n`,
        `data: {"type":"content_block_stop","index":0}\n\n`,
        `data: {"type":"content_block_start","index":1,"content_block":{"type":"tool_use","id":"toolu_screenshot","name":"screenshot","toolset_name":"computer","input":{}}}\n\n`,
        `data: {"type":"content_block_delta","index":1,"delta":{"type":"input_json_delta","partial_json":""}}\n\n`,
        `data: {"type":"content_block_stop","index":1}\n\n`,
        `data: {"type":"message_delta","delta":{"stop_reason":"tool_use","stop_sequence":null},"usage":{"output_tokens":20}}\n\n`,
        `data: {"type":"message_stop"}\n\n`,
      ],
    };

    const { stream } = await provider('claude-opus-5-5').doStream({
      prompt: TEST_PROMPT,
      tools: [computerToolset],
    });

    const parts = await convertReadableStreamToArray(stream);
    expect(
      parts.filter(part =>
        [
          'tool-input-start',
          'tool-input-delta',
          'tool-input-end',
          'tool-call',
        ].includes(part.type),
      ),
    ).toMatchInlineSnapshot(`
      [
        {
          "id": "toolu_click",
          "toolName": "computer",
          "type": "tool-input-start",
        },
        {
          "delta": "{"coordinate":[640,60],"action":"left_click"}",
          "id": "toolu_click",
          "type": "tool-input-delta",
        },
        {
          "id": "toolu_click",
          "type": "tool-input-end",
        },
        {
          "input": "{"coordinate":[640,60],"action":"left_click"}",
          "providerExecuted": undefined,
          "providerMetadata": {
            "anthropic": {
              "toolsetName": "computer",
            },
          },
          "toolCallId": "toolu_click",
          "toolName": "computer",
          "type": "tool-call",
        },
        {
          "id": "toolu_screenshot",
          "toolName": "computer",
          "type": "tool-input-start",
        },
        {
          "delta": "{"action":"screenshot"}",
          "id": "toolu_screenshot",
          "type": "tool-input-delta",
        },
        {
          "id": "toolu_screenshot",
          "type": "tool-input-end",
        },
        {
          "input": "{"action":"screenshot"}",
          "providerExecuted": undefined,
          "providerMetadata": {
            "anthropic": {
              "toolsetName": "computer",
            },
          },
          "toolCallId": "toolu_screenshot",
          "toolName": "computer",
          "type": "tool-call",
        },
      ]
    `);
  });
});
