import type {
  Experimental_Sandbox as Sandbox,
  Experimental_SandboxWorkspace as SandboxWorkspace,
} from 'ai';

/**
 * Build a minimal {@link Sandbox} for tests. Only `workspace.run` returns a
 * usable result by default; every other method throws so tests stay explicit
 * about what they exercise. Pass `overrides` to customize individual methods.
 */
export function createTestSandbox(
  overrides: {
    id?: string;
    workspace?: Partial<SandboxWorkspace>;
  } = {},
): Sandbox & { readonly id: string } {
  const notImplemented = () => {
    throw new Error('not implemented in test sandbox');
  };
  const workspace: SandboxWorkspace = {
    readFiles: notImplemented,
    readFile: notImplemented,
    readBinaryFile: notImplemented,
    readTextFile: notImplemented,
    writeFiles: notImplemented,
    spawn: notImplemented,
    run: async () => ({ exitCode: 0, stdout: '', stderr: '' }),
    ...overrides.workspace,
  };
  return {
    id: overrides.id ?? 'test-sandbox',
    workspace,
    getStatus: async () => 'running',
    stop: notImplemented,
    resume: notImplemented,
    delete: notImplemented,
    getPortEndpoint: notImplemented,
    setNetworkPolicy: notImplemented,
    addRequestTransformations: notImplemented,
  };
}
