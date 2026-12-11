import type {
  Experimental_Sandbox as Sandbox,
  Experimental_SandboxWorkspace as SandboxWorkspace,
} from '@ai-sdk/provider-utils';

/**
 * Workspace stubs intended to be spread into test fixtures that only care about `run`.
 */
export const mockSandboxWorkspaceStubs: Omit<SandboxWorkspace, 'run'> = {
  readFiles: async ({ paths }) => paths.map(path => ({ path, content: null })),
  readFile: async () => null,
  readBinaryFile: async () => null,
  readTextFile: async () => null,
  writeFiles: async () => {},
  spawn: async () => {
    throw new Error('spawn is not implemented in this mock.');
  },
};

/**
 * Helper to create a mock `Experimental_Sandbox` for unit tests.
 */
export function createMockSandbox(
  overrides: {
    id?: string;
    workspace?: Partial<SandboxWorkspace>;
  } = {},
): Sandbox & { readonly id: string } {
  const workspace: SandboxWorkspace = {
    ...mockSandboxWorkspaceStubs,
    run: async () => ({ exitCode: 0, stdout: '', stderr: '' }),
    ...overrides.workspace,
  };

  return {
    id: overrides.id ?? 'mock-sandbox-id',
    workspace,
    getStatus: async () => 'running',
    stop: async () => {},
    resume: async () => {},
    delete: async () => {},
    getPortEndpoint: async ({ port }) => ({ url: `http://localhost:${port}` }),
    setNetworkPolicy: async () => {},
    addRequestTransformations: async () => {},
  };
}
