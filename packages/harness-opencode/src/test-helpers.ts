import { UnsupportedFunctionalityError } from '@ai-sdk/provider';
import {
  extractLines,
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
import { resolveSandboxDefaultWorkingDirectory } from '@ai-sdk/harness/utils';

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
