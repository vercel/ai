import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { resolveSandboxDefaultWorkingDirectory } from '@ai-sdk/harness/utils';
import { UnsupportedFunctionalityError } from '@ai-sdk/provider';
import {
  extractLines,
  parseJSON,
  type Experimental_Sandbox as Sandbox,
  type Experimental_SandboxProcess as SandboxProcess,
  type Experimental_SandboxSpawnOptions as SandboxSpawnOptions,
  type Experimental_SandboxSpawnOptionsWithoutStdin as SandboxSpawnOptionsWithoutStdin,
  type Experimental_SandboxSpawnOptionsWithStdin as SandboxSpawnOptionsWithStdin,
  type Experimental_SandboxWorkspace as SandboxWorkspace,
  type Experimental_WritableSandboxProcess as WritableSandboxProcess,
} from '@ai-sdk/provider-utils';
import {
  createJustBashSandbox,
  type JustBashSandboxProviderSettings,
} from '@ai-sdk/sandbox-just-bash';
import type { FxGatewayModelRuntime } from './fx-model-runtime';

/**
 * A request the test model runtime received.
 */
export type TestModelRequest = {
  /**
   * Requested URL.
   */
  url: string;

  /**
   * HTTP method.
   */
  method: string;

  /**
   * Request headers.
   */
  headers: Headers;

  /**
   * Request body as text.
   */
  body: string;
};

/**
 * A scripted response of the test model runtime: a string is the body of a
 * successful event stream response, a `Response` is returned as is, and a
 * function creates the response for the request.
 */
export type TestModelResponse =
  | string
  | Response
  | ((request: TestModelRequest) => Response | Promise<Response>);

/**
 * Scripted model access for adapter tests: responses from a queue instead of
 * AI Gateway requests.
 */
export type TestModelRuntime = FxGatewayModelRuntime & {
  /**
   * Model requests received, in order.
   */
  requests: TestModelRequest[];

  /**
   * Model catalog requests received, in order.
   */
  catalogRequests: TestModelRequest[];

  /**
   * Appends scripted responses to the queue.
   */
  push(...responses: TestModelResponse[]): void;
};

/**
 * Creates a model runtime that answers each model request with the next
 * scripted response and records the request. A request without a scripted
 * response rejects. Model catalog requests are answered with the given
 * catalog, an empty one by default, without consuming a scripted response.
 */
export function createTestModelRuntime(
  options: {
    /**
     * Scripted responses, in order.
     */
    responses?: TestModelResponse[];

    /**
     * Body of the model catalog response.
     */
    catalog?: string;
  } = {},
): TestModelRuntime {
  const queue = [...(options.responses ?? [])];
  const requests: TestModelRequest[] = [];
  const catalogRequests: TestModelRequest[] = [];
  const catalog = options.catalog ?? '{"object":"list","data":[]}';
  return {
    provider: 'gateway',
    apiKey: 'test-api-key',
    requests,
    catalogRequests,
    push(...responses) {
      queue.push(...responses);
    },
    // oxlint-disable-next-line ai-sdk/require-object-parameter -- `fetch` signature.
    async fetch(input, init) {
      const request = new Request(input, init);
      const recorded: TestModelRequest = {
        url: request.url,
        method: request.method,
        headers: new Headers(request.headers),
        body: await request.text(),
      };
      if (new URL(recorded.url).pathname === '/coding-agent/v1/models') {
        catalogRequests.push(recorded);
        return new Response(catalog, {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      requests.push(recorded);
      const next = queue.shift();
      if (next == null) {
        throw new Error(
          `unexpected request ${recorded.method} ${recorded.url}`,
        );
      }
      if (typeof next === 'string') {
        return new Response(next, {
          status: 200,
          headers: { 'content-type': 'text/event-stream' },
        });
      }
      return typeof next === 'function' ? next(recorded) : next;
    },
  };
}

/**
 * Reads a fixture file from `src/__fixtures__` as text.
 */
export function readFixture(options: {
  /**
   * File name of the fixture.
   */
  name: string;
}): Promise<string> {
  return readFile(
    new URL(`./__fixtures__/${options.name}`, import.meta.url),
    'utf8',
  );
}

/**
 * Local Streamable HTTP server exercising native MCP clients without provider
 * network requests. Captures requests and session deletion for lifecycle tests.
 */
export async function createTestMcpServer(
  options: {
    handle?: (request: {
      method: string;
      params?: Record<string, unknown>;
    }) => unknown | Promise<unknown>;
  } = {},
) {
  const requests: Array<{
    method: string;
    params?: Record<string, unknown>;
    authorization?: string;
  }> = [];
  let deletes = 0;
  const server = createServer(async (request, response) => {
    if (request.method === 'GET') {
      response.writeHead(405).end();
      return;
    }
    if (request.method === 'DELETE') {
      deletes++;
      response.writeHead(200).end();
      return;
    }
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(Buffer.from(chunk));
    const input = (await parseJSON({
      text: Buffer.concat(chunks).toString(),
    })) as {
      id?: number;
      method: string;
      params?: Record<string, unknown>;
    };
    requests.push({
      method: input.method,
      params: input.params,
      authorization: request.headers.authorization,
    });
    if (input.id === undefined) {
      response.writeHead(202).end();
      return;
    }
    try {
      const custom = await options.handle?.(input);
      const result =
        custom ??
        (input.method === 'initialize'
          ? {
              protocolVersion: '2025-11-25',
              capabilities: { tools: {} },
              serverInfo: { name: 'test', version: '1' },
              instructions: 'Test MCP instructions',
            }
          : input.method === 'tools/list'
            ? {
                tools: [
                  {
                    name: 'lookup',
                    description: 'Look up data',
                    inputSchema: {
                      type: 'object',
                      properties: { query: { type: 'string' } },
                      required: ['query'],
                    },
                  },
                ],
              }
            : { content: [{ type: 'text', text: 'remote result' }] });
      response
        .writeHead(200, {
          'content-type': 'application/json',
          'mcp-session-id': 'test-session',
        })
        .end(JSON.stringify({ jsonrpc: '2.0', id: input.id, result }));
    } catch (error) {
      response.writeHead(200, { 'content-type': 'application/json' }).end(
        JSON.stringify({
          jsonrpc: '2.0',
          id: input.id,
          error: {
            code: -32000,
            message: error instanceof Error ? error.message : String(error),
          },
        }),
      );
    }
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (address == null || typeof address === 'string')
    throw new Error('Missing MCP test server address');
  return {
    url: `http://127.0.0.1:${address.port}/mcp`,
    requests,
    get deletes() {
      return deletes;
    },
    close: async () => {
      if (!server.listening) return;
      server.closeAllConnections();
      await new Promise<void>((resolve, reject) =>
        server.close(error => {
          if (error) reject(error);
          else resolve();
        }),
      );
    },
  };
}

/**
 * Reads all bytes from a Web `ReadableStream<Uint8Array>` into a single buffer.
 */
async function readStreamToBytes(
  stream: ReadableStream<Uint8Array>,
): Promise<Uint8Array> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value != null && value.byteLength > 0) {
        chunks.push(value);
        total += value.byteLength;
      }
    }
  } finally {
    reader.releaseLock();
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

/**
 * Wraps file content (string, bytes, or stream) as a `ReadableStream<Uint8Array>`.
 */
function toByteStream(
  content: string | Uint8Array | ReadableStream<Uint8Array>,
): ReadableStream<Uint8Array> {
  if (content instanceof ReadableStream) {
    return content;
  }
  const bytes =
    typeof content === 'string' ? new TextEncoder().encode(content) : content;
  return new ReadableStream<Uint8Array>({
    start(controller) {
      if (bytes.byteLength > 0) {
        controller.enqueue(bytes);
      }
      controller.close();
    },
  });
}

/**
 * Extracts the target path from a `statFxSandboxPath` shell command, or
 * returns `undefined` if `command` is not a stat command.
 */
export function parseStatCommandTarget(command: string): string | undefined {
  if (!command.includes('stat -L -c %s')) return undefined;
  const firstLine = command.split('\n', 1)[0];
  if (!firstLine.startsWith('target=')) return undefined;
  const raw = firstLine.slice('target='.length);
  if (raw.startsWith("'") && raw.endsWith("'")) {
    return raw.slice(1, -1).replaceAll("'\\''", "'");
  }
  return raw;
}

/**
 * Creates a fake `Experimental_SandboxProcess` that answers a
 * `statFxSandboxPath` command with the given stat result.
 */
export function createMockStatProcess(
  stat: { type: 'file' | 'directory' | 'other'; size: number } | null,
): SandboxProcess {
  return {
    stdout: toByteStream(stat == null ? '' : `${stat.type} ${stat.size}`),
    stderr: toByteStream(''),
    exited: Promise.resolve({ exitCode: stat == null ? 3 : 0 }),
    kill: async () => {},
  };
}

/**
 * Creates a Sandbox V4 `Experimental_Sandbox` backed by `@ai-sdk/sandbox-just-bash`
 * along with its resolved default working directory for tests.
 */
export async function createTestJustBashSandbox(
  options: JustBashSandboxProviderSettings & {
    readonly sandboxId?: string;
  } = {},
): Promise<{
  readonly sandbox: Sandbox & { readonly id: string };
  readonly defaultWorkingDirectory: string;
}> {
  const { sandboxId, ...providerSettings } = options;
  const provider = createJustBashSandbox(providerSettings);
  const { id: providerId } = await provider.doCreate({});

  function spawn(
    spawnOptions: SandboxSpawnOptionsWithStdin,
  ): Promise<WritableSandboxProcess>;
  function spawn(
    spawnOptions: SandboxSpawnOptionsWithoutStdin,
  ): Promise<SandboxProcess>;
  function spawn(spawnOptions: SandboxSpawnOptions): Promise<SandboxProcess>;
  async function spawn(
    spawnOptions: SandboxSpawnOptions,
  ): Promise<SandboxProcess> {
    return await provider.doSpawn({
      ...spawnOptions,
      id: providerId,
    });
  }

  const workspace: SandboxWorkspace = {
    spawn,
    async run(runOptions) {
      return await provider.doRun!({
        ...runOptions,
        id: providerId,
      });
    },
    async readFiles(readOptions) {
      return await provider.doReadFiles({
        ...readOptions,
        id: providerId,
      });
    },
    async readFile(readOptions) {
      const entries = await provider.doReadFiles({
        id: providerId,
        paths: [readOptions.path],
        abortSignal: readOptions.abortSignal,
        providerOptions: readOptions.providerOptions,
      });
      return entries[0]?.content ?? null;
    },
    async readBinaryFile(readOptions) {
      const stream = await workspace.readFile(readOptions);
      if (stream == null) return null;
      return await readStreamToBytes(stream);
    },
    async readTextFile(readOptions) {
      const bytes = await workspace.readBinaryFile(readOptions);
      if (bytes == null) return null;
      const text = new TextDecoder(readOptions.encoding ?? 'utf-8').decode(
        bytes,
      );
      if (
        readOptions.startLine !== undefined ||
        readOptions.endLine !== undefined
      ) {
        return extractLines({
          text,
          startLine: readOptions.startLine,
          endLine: readOptions.endLine,
        });
      }
      return text;
    },
    async writeFiles(writeOptions) {
      await provider.doWriteFiles({
        id: providerId,
        files: writeOptions.files.map(file => ({
          path: file.path,
          content: toByteStream(file.content),
        })),
        abortSignal: writeOptions.abortSignal,
        providerOptions: writeOptions.providerOptions,
      });
    },
  };

  const sandbox: Sandbox & { readonly id: string } = {
    id: sandboxId ?? providerId,
    workspace,
    async getStatus(callOptions) {
      const info = await provider.doGet({
        id: providerId,
        abortSignal: callOptions?.abortSignal,
        providerOptions: callOptions?.providerOptions,
      });
      return info.status;
    },
    async stop() {
      throw new UnsupportedFunctionalityError({
        functionality: 'sandbox stop',
      });
    },
    async resume() {
      throw new UnsupportedFunctionalityError({
        functionality: 'sandbox resume',
      });
    },
    async delete(callOptions) {
      await provider.doDelete({
        id: providerId,
        abortSignal: callOptions?.abortSignal,
        providerOptions: callOptions?.providerOptions,
      });
    },
    async getPortEndpoint() {
      throw new UnsupportedFunctionalityError({
        functionality: 'sandbox ports',
      });
    },
    async setNetworkPolicy() {
      throw new UnsupportedFunctionalityError({
        functionality: 'sandbox network policy',
      });
    },
    async addRequestTransformations() {
      throw new UnsupportedFunctionalityError({
        functionality: 'sandbox request transformations',
      });
    },
  };

  const defaultWorkingDirectory = await resolveSandboxDefaultWorkingDirectory({
    sandbox,
  });

  return { sandbox, defaultWorkingDirectory };
}
