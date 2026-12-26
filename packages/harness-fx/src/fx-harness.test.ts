import { HarnessAgent } from '@ai-sdk/harness/agent';
import { createJustBashNetworkSandboxSession } from '@ai-sdk/sandbox-just-bash';
import { describe, expect, test, vi } from 'vitest';
import { FX_AUTHENTICATION } from './fx-auth';
import { FX_BUILTIN_TOOLS } from './fx-builtin-tools';
import { createFx, fx } from './fx-harness';
import type * as FxModelRuntimeModule from './fx-model-runtime';
import type { TestModelRuntime } from './test-helpers';

const runtime = vi.hoisted(() => ({
  current: undefined as TestModelRuntime | undefined,
  lastAuthentication: undefined as unknown,
}));

vi.mock('./fx-model-runtime', async importOriginal => ({
  ...(await importOriginal<typeof FxModelRuntimeModule>()),
  createFxModelRuntime: (options: { authentication: unknown }) => {
    runtime.lastAuthentication = options.authentication;
    return runtime.current;
  },
}));

describe('createFx', () => {
  test('creates a HarnessV2 adapter with fx built-in tools and authentication spec', () => {
    const harness = createFx();

    expect(harness.specificationVersion).toBe('harness-v2');
    expect(harness.harnessId).toBe('fx');
    expect(harness.builtinTools).toBe(FX_BUILTIN_TOOLS);
    expect(harness.authentication).toBe(FX_AUTHENTICATION);
    expect(harness.capabilities).toEqual({
      vision: true,
      steering: true,
      structuredOutput: true,
      manualCompaction: false,
      browserRuntime: true,
      builtinToolFiltering: true,
      providerOptions: true,
    });
    expect(fx.harnessId).toBe('fx');
  });

  test('runs a HarnessAgent turn with a built-in tool call', async () => {
    const { createTestModelRuntime, readFixture } =
      await import('./test-helpers');
    runtime.current = createTestModelRuntime({
      responses: [
        await readFixture({ name: 'gateway-read-file-0.sse.txt' }),
        await readFixture({ name: 'gateway-read-file-1.sse.txt' }),
      ],
    });
    const sandboxSession = await createJustBashNetworkSandboxSession({
      sandboxId: 'sandbox-1',
    });
    await sandboxSession.writeTextFile({
      path: `${sandboxSession.defaultWorkingDirectory}/project/notes.txt`,
      content: 'FIRST LINE\nsecond line\n',
    });
    const agent = new HarnessAgent({
      harness: createFx(),
      auth: {
        mode: 'ai-gateway',
        env: { AI_GATEWAY_API_KEY: 'test-gateway-key' },
      },
      sandboxConfig: { workDir: 'project' },
      getSandboxSession: async () => sandboxSession,
    });
    const session = await agent.createSession({ sandboxSession });

    const result = await agent.generate({
      prompt: 'Read notes.txt',
      session,
    });

    expect(runtime.lastAuthentication).toEqual({
      mode: 'ai-gateway',
      apiKey: 'test-gateway-key',
      baseUrl: 'https://ai-gateway.vercel.sh',
    });
    expect(result.text).toContain('FIRST LINE');
    expect(result.toolCalls).toMatchObject([
      {
        toolCallId: 'toolu_01BEfCB8M29YcjDxsHPQxXER',
        toolName: 'read_file',
        input: { path: 'notes.txt' },
      },
    ]);
    expect(result.toolResults).toMatchObject([
      { toolCallId: 'toolu_01BEfCB8M29YcjDxsHPQxXER', toolName: 'read_file' },
    ]);
    expect(runtime.current.requests[1].body).toContain('FIRST LINE');
  });

  test('trims file paths in canonicalTool.getFilePath before approval evaluation', () => {
    const readTool = FX_BUILTIN_TOOLS.read_file.canonicalTool;
    const editTool = FX_BUILTIN_TOOLS.edit_file.canonicalTool;
    const writeTool = FX_BUILTIN_TOOLS.write_file.canonicalTool;
    expect(readTool?.kind).toBe('readFile');
    expect(editTool?.kind).toBe('editFile');
    expect(writeTool?.kind).toBe('writeFile');
    if (readTool?.kind === 'readFile') {
      expect(readTool.getFilePath({ path: '  /etc/passwd ' })).toBe(
        '/etc/passwd',
      );
    }
    if (editTool?.kind === 'editFile') {
      expect(
        editTool.getFilePath({
          path: ' AGENTS.md',
          old_string: 'a',
          new_string: 'b',
        }),
      ).toBe('AGENTS.md');
    }
    if (writeTool?.kind === 'writeFile') {
      expect(
        writeTool.getFilePath({
          path: '\t~/.ssh/id_rsa\n',
          content: 'x',
        }),
      ).toBe('~/.ssh/id_rsa');
    }
  });
});
