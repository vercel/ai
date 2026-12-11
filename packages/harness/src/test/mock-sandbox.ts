import type {
  Experimental_Sandbox as Sandbox,
  Experimental_SandboxProcess as SandboxProcess,
  Experimental_SandboxRunOptions as SandboxRunOptions,
  Experimental_SandboxRunResult as SandboxRunResult,
  Experimental_SandboxSpawnOptions as SandboxSpawnOptions,
  Experimental_SandboxSpawnOptionsWithoutStdin as SandboxSpawnOptionsWithoutStdin,
  Experimental_SandboxSpawnOptionsWithStdin as SandboxSpawnOptionsWithStdin,
  Experimental_SandboxWorkspace as SandboxWorkspace,
  Experimental_WritableSandboxProcess as WritableSandboxProcess,
} from '@ai-sdk/provider-utils';

export function textToStream(text: string): ReadableStream<Uint8Array> {
  const bytes = new TextEncoder().encode(text);
  return new ReadableStream({
    start(controller) {
      if (bytes.byteLength > 0) {
        controller.enqueue(bytes);
      }
      controller.close();
    },
  });
}

export function createMockProcess({
  stdout = '',
  stderr = '',
  exitCode = 0,
}: {
  stdout?: string;
  stderr?: string;
  exitCode?: number;
} = {}): SandboxProcess {
  return {
    stdout: textToStream(stdout),
    stderr: textToStream(stderr),
    exited: Promise.resolve({ exitCode }),
    kill: async () => {},
  };
}

/**
 * Wraps a `run` handler into a `SandboxWorkspace` whose `spawn` delegates to
 * that `run` handler, so tests that fake command results work with both `run()`
 * and `runBoundedSandboxCommand()` (which calls `spawn()`).
 */
export function createMockWorkspace({
  run = async () => ({ exitCode: 0, stdout: '', stderr: '' }),
  overrides = {},
}: {
  run?: (options: SandboxRunOptions) => PromiseLike<SandboxRunResult>;
  overrides?: Partial<SandboxWorkspace>;
} = {}): SandboxWorkspace {
  function spawn(
    options: SandboxSpawnOptionsWithStdin,
  ): Promise<WritableSandboxProcess>;
  function spawn(
    options: SandboxSpawnOptionsWithoutStdin,
  ): Promise<SandboxProcess>;
  function spawn(options: SandboxSpawnOptions): Promise<SandboxProcess>;
  async function spawn(options: SandboxSpawnOptions): Promise<SandboxProcess> {
    const result = await run({
      command: options.command,
      workingDirectory: options.workingDirectory,
      env: options.env,
      abortSignal: options.abortSignal,
      providerOptions: options.providerOptions,
    });
    const proc = createMockProcess(result);
    return options.stdin === 'pipe'
      ? { ...proc, stdin: new WritableStream<Uint8Array>() }
      : proc;
  }

  const workspace: SandboxWorkspace = {
    run: async options => await run(options),
    spawn,
    readFiles: async ({ paths }) =>
      paths.map(path => ({ path, content: null })),
    readFile: async () => null,
    readBinaryFile: async () => null,
    readTextFile: async () => null,
    writeFiles: async () => {},
    ...overrides,
  };
  return workspace;
}

export function createMockSandbox({
  id = 'test-sandbox',
  workspace,
  run,
  overrides = {},
}: {
  id?: string | undefined;
  workspace?: SandboxWorkspace;
  run?: (options: SandboxRunOptions) => PromiseLike<SandboxRunResult>;
  overrides?: Partial<Sandbox>;
} = {}): Sandbox {
  const resolvedWorkspace = workspace ?? createMockWorkspace({ run });
  return {
    id,
    workspace: resolvedWorkspace,
    getStatus: async () => (id == null ? 'not-created' : 'running'),
    stop: async () => {},
    resume: async () => {},
    delete: async () => {},
    getPortEndpoint: async ({ port }) => ({
      url: `http://example.test:${port}`,
    }),
    setNetworkPolicy: async () => {},
    addRequestTransformations: async () => {},
    ...overrides,
  };
}
