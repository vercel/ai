import type {
  Experimental_SandboxProcess as SandboxProcess,
  Experimental_SandboxSpawnOptions as SpawnOptions,
  Experimental_SandboxSpawnOptionsWithoutStdin as SpawnOptionsWithoutStdin,
  Experimental_SandboxSpawnOptionsWithStdin as SpawnOptionsWithStdin,
  Experimental_SandboxWorkspace as SandboxWorkspace,
  Experimental_WritableSandboxProcess as WritableSandboxProcess,
} from '@ai-sdk/provider-utils';

export function delegateWorkspaceOperations(
  resolve: () => PromiseLike<SandboxWorkspace>,
): SandboxWorkspace {
  function spawn(
    options: SpawnOptionsWithStdin,
  ): Promise<WritableSandboxProcess>;
  function spawn(options: SpawnOptionsWithoutStdin): Promise<SandboxProcess>;
  function spawn(options: SpawnOptions): Promise<SandboxProcess>;
  async function spawn(options: SpawnOptions) {
    return (await resolve()).spawn(options);
  }

  return {
    spawn,
    run: async options => (await resolve()).run(options),
    readFiles: async options => (await resolve()).readFiles(options),
    readFile: async options => (await resolve()).readFile(options),
    readBinaryFile: async options => (await resolve()).readBinaryFile(options),
    readTextFile: async options => (await resolve()).readTextFile(options),
    writeFiles: async options => (await resolve()).writeFiles(options),
  };
}
