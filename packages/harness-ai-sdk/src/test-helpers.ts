import { createServer, type Server } from 'node:http';
import type {
  LanguageModelV4,
  LanguageModelV4CallOptions,
  LanguageModelV4StreamPart,
  ProviderV4,
} from '@ai-sdk/provider';
import * as ai from 'ai';
import { simulateReadableStream } from 'ai/test';
import { vi } from 'vitest';

/**
 * Recorded call captured by `installTestDefaultProvider()`.
 */
export type RecordedModelCall = {
  /**
   * Gateway model slug requested.
   */
  readonly modelId: string;

  /**
   * Raw `LanguageModelV4CallOptions` received by `doStream`.
   */
  readonly options: LanguageModelV4CallOptions;
};

/**
 * Scripted step response for `installTestDefaultProvider()`.
 */
export type TestModelStep =
  | ReadonlyArray<LanguageModelV4StreamPart>
  | ((
      call: RecordedModelCall,
    ) =>
      | ReadonlyArray<LanguageModelV4StreamPart>
      | Promise<ReadonlyArray<LanguageModelV4StreamPart>>);

/**
 * Stubs the Gateway factory with scripted model responses. Keep a global
 * provider installed to test precedence when session auth is supplied.
 */
export function installTestDefaultProvider(options: {
  /**
   * Ordered responses returned on each `doStream` call.
   */
  steps: TestModelStep[];
}): {
  readonly calls: RecordedModelCall[];
  readonly restore: () => void;
} {
  const calls: RecordedModelCall[] = [];
  let cursor = 0;

  const previous = globalThis.AI_SDK_DEFAULT_PROVIDER;
  const provider: ProviderV4 = {
    specificationVersion: 'v4',
    languageModel(modelId: string): LanguageModelV4 {
      return {
        specificationVersion: 'v4',
        provider: 'gateway',
        modelId,
        supportedUrls: {},
        async doGenerate() {
          throw new Error('Unexpected doGenerate call in test runtime.');
        },
        async doStream(callOptions) {
          const call: RecordedModelCall = { modelId, options: callOptions };
          calls.push(call);
          const step = options.steps[cursor];
          cursor += 1;
          if (step == null) {
            throw new Error(
              `No scripted test model step for call #${calls.length}.`,
            );
          }
          const chunks =
            typeof step === 'function' ? await step(call) : [...step];
          return {
            stream: simulateReadableStream<LanguageModelV4StreamPart>({
              chunks: [...chunks],
            }),
          };
        },
      };
    },
    embeddingModel() {
      throw new Error('Not implemented in test provider.');
    },
    imageModel() {
      throw new Error('Not implemented in test provider.');
    },
  };

  vi.stubEnv('AI_GATEWAY_API_KEY', 'test-gateway-key');
  const gateway = vi
    .spyOn(ai, 'createGateway')
    .mockReturnValue(
      provider.languageModel as ReturnType<typeof ai.createGateway>,
    );
  globalThis.AI_SDK_DEFAULT_PROVIDER = provider;

  return {
    calls,
    restore: () => {
      gateway.mockRestore();
      vi.unstubAllEnvs();
      globalThis.AI_SDK_DEFAULT_PROVIDER = previous;
    },
  };
}

/**
 * Helper to create a text-only `LanguageModelV4StreamPart[]` response.
 */
export function textStreamParts(options: {
  text: string;
  inputTokens?: number;
  outputTokens?: number;
}): LanguageModelV4StreamPart[] {
  const { text, inputTokens = 10, outputTokens = 5 } = options;
  return [
    { type: 'stream-start', warnings: [] },
    { type: 'text-start', id: 'text-1' },
    { type: 'text-delta', id: 'text-1', delta: text },
    { type: 'text-end', id: 'text-1' },
    {
      type: 'finish',
      finishReason: { unified: 'stop', raw: 'stop' },
      usage: {
        inputTokens: {
          total: inputTokens,
          noCache: inputTokens,
          cacheRead: 0,
          cacheWrite: 0,
        },
        outputTokens: {
          total: outputTokens,
          text: outputTokens,
          reasoning: 0,
        },
      },
    },
  ];
}

/**
 * Helper to create a tool-call `LanguageModelV4StreamPart[]` response.
 */
export function toolCallStreamParts(options: {
  calls: ReadonlyArray<{
    toolCallId: string;
    toolName: string;
    input: Record<string, unknown>;
  }>;
  inputTokens?: number;
  outputTokens?: number;
}): LanguageModelV4StreamPart[] {
  const { inputTokens = 12, outputTokens = 6 } = options;
  const parts: LanguageModelV4StreamPart[] = [
    { type: 'stream-start', warnings: [] },
  ];
  for (const call of options.calls) {
    const serialized = JSON.stringify(call.input);
    parts.push(
      {
        type: 'tool-input-start',
        id: call.toolCallId,
        toolName: call.toolName,
      },
      {
        type: 'tool-input-delta',
        id: call.toolCallId,
        delta: serialized,
      },
      {
        type: 'tool-input-end',
        id: call.toolCallId,
      },
      {
        type: 'tool-call',
        toolCallId: call.toolCallId,
        toolName: call.toolName,
        input: serialized,
      },
    );
  }
  parts.push({
    type: 'finish',
    finishReason: { unified: 'tool-calls', raw: 'tool_calls' },
    usage: {
      inputTokens: {
        total: inputTokens,
        noCache: inputTokens,
        cacheRead: 0,
        cacheWrite: 0,
      },
      outputTokens: {
        total: outputTokens,
        text: outputTokens,
        reasoning: 0,
      },
    },
  });
  return parts;
}

/**
 * Starts a minimal local Streamable HTTP MCP server for tests.
 */
export async function createTestMcpServer(options: {
  instructions?: string;
  tools: ReadonlyArray<{
    name: string;
    description: string;
    inputSchema: Record<string, unknown>;
    handler: (args: Record<string, unknown>) => {
      content: Array<{ type: 'text'; text: string }>;
      isError?: boolean;
    };
  }>;
}): Promise<{
  readonly url: string;
  readonly callCount: () => number;
  readonly close: () => Promise<void>;
}> {
  let calls = 0;
  const server: Server = createServer((req, res) => {
    if (req.method === 'DELETE') {
      res.writeHead(200);
      res.end();
      return;
    }
    if (req.method === 'GET') {
      res.writeHead(405);
      res.end();
      return;
    }

    const chunks: Buffer[] = [];
    req.on('data', chunk => chunks.push(chunk));
    req.on('end', () => {
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
        id?: string | number;
        method: string;
        params?: Record<string, unknown>;
      };

      if (body.method === 'notifications/initialized') {
        res.writeHead(202);
        res.end();
        return;
      }

      let result: unknown;
      if (body.method === 'initialize') {
        const initResult: {
          protocolVersion: string;
          capabilities: { tools: Record<string, never> };
          serverInfo: { name: string; version: string };
          instructions?: string;
        } = {
          protocolVersion: '2025-03-26',
          capabilities: { tools: {} },
          serverInfo: { name: 'test-mcp', version: '1.0.0' },
        };
        if (options.instructions !== undefined) {
          initResult.instructions = options.instructions;
        }
        result = initResult;
      } else if (body.method === 'tools/list') {
        result = {
          tools: options.tools.map(({ name, description, inputSchema }) => ({
            name,
            description,
            inputSchema,
          })),
        };
      } else if (body.method === 'tools/call') {
        calls += 1;
        const toolName = String(body.params?.name ?? '');
        const tool = options.tools.find(entry => entry.name === toolName);
        if (tool == null) {
          result = {
            content: [{ type: 'text', text: `Unknown tool: ${toolName}` }],
            isError: true,
          };
        } else {
          result = tool.handler(
            (body.params?.arguments as Record<string, unknown>) ?? {},
          );
        }
      } else {
        result = {};
      }

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          jsonrpc: '2.0',
          id: body.id ?? null,
          result,
        }),
      );
    });
  });

  await new Promise<void>(resolve => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const address = server.address();
  if (address == null || typeof address === 'string') {
    throw new Error('Failed to bind test MCP server.');
  }

  return {
    url: `http://127.0.0.1:${address.port}/mcp`,
    callCount: () => calls,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close(error => {
          if (error != null) {
            reject(error);
            return;
          }
          resolve();
        });
      }),
  };
}
