import {
  convertBase64ToUint8Array,
  WORKFLOW_DESERIALIZE,
  WORKFLOW_SERIALIZE,
  DelayedPromise,
  tool,
  type Context,
  type Experimental_SandboxSession as SandboxSession,
  type ToolSet,
} from '@ai-sdk/provider-utils';
import type { JSONValue } from '@ai-sdk/provider';
import type { World } from '@workflow/world';
import { HarnessAdapterContractError } from '../../errors/harness-adapter-contract-error';
import { HarnessCancellationError } from '../../errors/harness-cancellation-error';
import { HarnessCapabilityUnsupportedError } from '../../errors/harness-capability-unsupported-error';
import type { HarnessV2 } from '../../v2/harness-v2';
import type { HarnessV2BuiltinToolSet } from '../../v2/harness-v2-builtin-tool';
import type { HarnessV2Capabilities } from '../../v2/harness-v2-capabilities';
import type { HarnessV2DriveContext } from '../../v2/harness-v2-drive-context';
import type { HarnessV2NetworkSandboxSession } from '../../v2/harness-v2-network-sandbox-session';
import {
  HARNESS_V2_QUESTIONS_TOOL,
  type HarnessV2QuestionsToolInput,
  type HarnessV2QuestionsToolOutput,
} from '../../v2/harness-v2-questions-tool';
import type { HarnessV2StreamPart } from '../../v2/harness-v2-stream-part';
import type { HarnessV2ProviderOptions } from '../../v2/harness-v2-turn-settings';
import type { HarnessAgentSettings } from '../harness-agent-settings';
import { Output } from 'ai';
import { describe, expect, test, vi } from 'vitest';
import { z } from 'zod/v4';
import {
  DefaultHarnessAgentSession,
  type HarnessAgentSession,
} from './harness-agent-session';
import { HarnessAgent } from './harness-agent';
import { InMemoryWorld } from './in-memory-world';
import {
  createLog,
  decodeLogEvent,
  type HarnessAgentLogEvent,
} from './internal/create-log';
import { createStorageEncryption } from './internal/create-storage-encryption';
import { HarnessStorageEncryptionError } from './internal/errors';

/**
 * Reads the agent log events of a session stored in the World, in log order,
 * keeping the first event of each ID.
 */
async function readLogEvents(options: {
  world: World;
  runId: string;
  types?: HarnessAgentLogEvent['type'][];
}): Promise<HarnessAgentLogEvent[]> {
  const { data } = await options.world.events.list({
    runId: options.runId,
    pagination: { sortOrder: 'asc', limit: 10_000 },
    resolveData: 'all',
  });
  const events: HarnessAgentLogEvent[] = [];
  const ids = new Set<string>();
  for (const worldEvent of data) {
    const event = await decodeLogEvent({ encryption, event: worldEvent });
    if (event == null || ids.has(event.id)) continue;
    ids.add(event.id);
    if (options.types == null || options.types.includes(event.type)) {
      events.push(event);
    }
  }
  return events;
}

const encryption = {
  encrypt: async ({ data }: { data: Uint8Array }) => data,
  decrypt: async ({ data }: { data: Uint8Array }) => data,
};

const defaultCapabilities: HarnessV2Capabilities = {
  vision: true,
  steering: true,
  structuredOutput: false,
  manualCompaction: false,
  browserRuntime: false,
  builtinToolFiltering: false,
  providerOptions: false,
};

const harness: HarnessV2 = {
  specificationVersion: 'harness-v2',
  harnessId: 'mock-v2',
  builtinTools: {},
  capabilities: defaultCapabilities,
  drive: async () => {},
};

const finishReason = { unified: 'stop' as const, raw: 'stop' };

const usage = {
  inputTokens: {
    total: 10,
    noCache: 10,
    cacheRead: undefined,
    cacheWrite: undefined,
  },
  outputTokens: { total: 5, text: 5, reasoning: undefined },
};

/**
 * Creates a HarnessV2 adapter that runs every undelivered prompt as a turn:
 * one replay-safe model effect delivers the prompt and emits an echo of it as
 * text (plus `modelParts`), then the turn finishes with one step. The hooks
 * run before the model effect and between the model effect and the finish;
 * `afterModel` returning `'stop'` ends the drive without finishing the turn.
 */
function createFakeHarness(
  options: {
    builtinTools?: HarnessV2BuiltinToolSet;
    capabilities?: Partial<HarnessV2Capabilities>;
    modelParts?: HarnessV2StreamPart[];
    beforeModel?: (options: {
      context: HarnessV2DriveContext;
    }) => Promise<void>;
    afterModel?: (options: {
      context: HarnessV2DriveContext;
    }) => Promise<void | 'stop'>;
  } = {},
): HarnessV2 {
  return {
    specificationVersion: 'harness-v2',
    harnessId: 'fake-v2',
    builtinTools: options.builtinTools ?? {},
    capabilities: { ...defaultCapabilities, ...options.capabilities },
    async drive({ context }) {
      for (const event of context.log.getUndeliveredSubmissions()) {
        if (event.data.type !== 'prompt') continue;
        const { content } = event.data.message;
        await options.beforeModel?.({ context });
        const output = await context.effect({
          key: `model:${event.id}`,
          name: 'model',
          replay: 'safe',
          input: null,
          deliveredSubmissionIds: [event.id],
          fn: async ({ emit }) => {
            const text = `echo: ${typeof content === 'string' ? content : ''}`;
            emit({ type: 'text-start', id: 'text' });
            emit({ type: 'text-delta', id: 'text', delta: text });
            emit({ type: 'text-end', id: 'text' });
            for (const part of options.modelParts ?? []) emit(part);
            return text;
          },
        });
        if (output.type !== 'result') return;
        if ((await options.afterModel?.({ context })) === 'stop') return;
        await context.finishStep({ stepNumber: 0, finishReason, usage });
        await context.finishTurn({ finishReason, totalUsage: usage });
      }
    },
  };
}

const fakeHarness = createFakeHarness();

class WorkflowSerializableCallOption {
  constructor(readonly value: string) {}

  static [WORKFLOW_SERIALIZE](instance: WorkflowSerializableCallOption) {
    return { value: instance.value };
  }

  static [WORKFLOW_DESERIALIZE](data: { value: string }) {
    return new WorkflowSerializableCallOption(data.value);
  }
}

function createMockSandboxSession(): SandboxSession {
  return {
    description: 'mock sandbox',
    readFile: async () => null,
    readBinaryFile: async () => null,
    readTextFile: async () => null,
    writeFile: async () => {},
    writeBinaryFile: async () => {},
    writeTextFile: async () => {},
    stat: async () => null,
    listDirectory: async () => null,
    deleteFile: async () => false,
    spawn: async () => ({
      stdout: new ReadableStream<Uint8Array>(),
      stderr: new ReadableStream<Uint8Array>(),
      stdin: new WritableStream<Uint8Array>(),
      wait: async () => ({ exitCode: 0 }),
      kill: async () => {},
    }),
    run: async ({ command }) => {
      if (command.includes('__AI_SDK_CANONICAL_PATH_FRAME__')) {
        const out: string[] = [];
        const lines = command.split('\n');
        for (let i = 0; i < lines.length; i++) {
          const line = lines[i];
          const match = /^resolve '([^']+)'/.exec(line);
          if (match != null) {
            const nextLine = lines[i + 1] ?? '';
            const tag = nextLine.startsWith('printf "H ') ? 'H' : 'W';
            out.push(`${tag} ${Buffer.from(match[1]).toString('base64')}`);
          }
          const targetMatch =
            /^if resolve '([^']+)'; then printf "T (\d+) /.exec(line);
          if (targetMatch != null) {
            out.push(
              `T ${targetMatch[2]} ${Buffer.from(targetMatch[1]).toString('base64')}`,
            );
          }
        }
        out.push('E');
        return { exitCode: 0, stdout: `${out.join('\n')}\n`, stderr: '' };
      }
      return {
        exitCode: 0,
        stdout: command === 'pwd' ? '/workspace' : '',
        stderr: '',
      };
    },
  };
}

const getSandboxSession: NonNullable<
  HarnessAgentSettings<typeof harness>['getSandboxSession']
> = async ({ sandboxId: _sandboxId }) => createMockSandboxSession();

/**
 * Name of `HarnessCapabilityUnsupportedError`, asserted by name because the
 * HarnessV2 entrypoints must not import from parent directories.
 */
const capabilityErrorName = 'AI_HarnessCapabilityUnsupportedError';

/**
 * Returns the error thrown by the given synchronous function.
 */
function captureError(fn: () => unknown): Error {
  try {
    fn();
  } catch (error) {
    return error as Error;
  }
  throw new Error('expected the call to throw');
}

describe('HarnessAgent', () => {
  test('copies static MCP settings into persisted submissions', async () => {
    const mcpServers = {
      remote: {
        url: 'https://mcp.example.com',
        headers: { authorization: 'secret' },
        deferLoading: true,
      },
    };
    let received: unknown;
    const agent = new HarnessAgent({
      harness: createFakeHarness({
        beforeModel: async ({ context }) => {
          received = context.log.getUndeliveredSubmissions()[0].data;
        },
      }),
      getSandboxSession,
      mcpServers,
    });
    mcpServers.remote.headers.authorization = 'changed';
    const session = await agent.createSession({ sandboxId: 'sandbox' });
    await agent.generate({ session, prompt: 'hello' });
    expect((received as { settings: unknown }).settings).toEqual({
      skills: [],
      activeTools: [],
      mcpServers: {
        remote: {
          url: 'https://mcp.example.com',
          headers: { authorization: 'secret' },
          deferLoading: true,
        },
      },
    });
  });

  test('rejects non-boolean deferLoading on MCP server configuration', () => {
    expect(
      () =>
        new HarnessAgent({
          harness,
          getSandboxSession,
          mcpServers: {
            remote: {
              url: 'https://mcp.example.com',
              deferLoading: 'yes' as never,
            },
          },
        }),
    ).toThrow('`deferLoading` must be a boolean');
  });

  test.each([
    { url: '' },
    { command: 'server', type: 'stdio' },
    { url: 'https://secret.example', type: 'sse' },
  ])('rejects unsupported MCP configuration without exposing it', config => {
    expect(
      () =>
        new HarnessAgent({
          harness,
          getSandboxSession,
          mcpServers: { remote: config as never },
        }),
    ).toThrow('must contain Streamable HTTP servers with a URL');
  });

  test('forwards reasoning into persisted turn settings', async () => {
    let received: unknown;
    const agent = new HarnessAgent({
      harness: createFakeHarness({
        beforeModel: async ({ context }) => {
          received = context.log.getUndeliveredSubmissions()[0].data;
        },
      }),
      getSandboxSession,
      reasoning: 'high',
    });
    const session = await agent.createSession({ sandboxId: 'sandbox' });
    await agent.generate({ session, prompt: 'hello' });
    expect((received as { settings: unknown }).settings).toEqual({
      skills: [],
      activeTools: [],
      reasoning: 'high',
    });
  });

  test('rejects invalid reasoning values', () => {
    expect(
      () =>
        new HarnessAgent({
          harness,
          getSandboxSession,
          reasoning: 'ultra' as never,
        }),
    ).toThrow("HarnessAgent: invalid `reasoning` value 'ultra'.");
  });

  test('forwards stream-start warnings into start-step and result warnings', async () => {
    const warningsHarness: HarnessV2 = {
      specificationVersion: 'harness-v2',
      harnessId: 'warnings-v2',
      builtinTools: {},
      capabilities: defaultCapabilities,
      async drive({ context }) {
        for (const event of context.log.getUndeliveredSubmissions()) {
          if (event.data.type !== 'prompt') continue;
          const output = await context.effect({
            key: `model:${event.id}`,
            name: 'model',
            replay: 'safe',
            input: null,
            deliveredSubmissionIds: [event.id],
            fn: async ({ emit }) => {
              emit({
                type: 'stream-start',
                warnings: [
                  {
                    type: 'compatibility',
                    feature: 'reasoning',
                    details:
                      'reasoning "minimal" is not directly supported by this harness. mapped to effort "low".',
                  },
                  {
                    type: 'unsupported-setting',
                    setting: 'reasoning',
                    details:
                      'reasoning "high" is not supported by this harness.',
                  },
                ],
              });
              emit({ type: 'text-start', id: 'text' });
              emit({ type: 'text-delta', id: 'text', delta: 'ok' });
              emit({ type: 'text-end', id: 'text' });
              return 'ok';
            },
          });
          if (output.type !== 'result') return;
          await context.finishStep({ stepNumber: 0, finishReason, usage });
          await context.finishTurn({ finishReason, totalUsage: usage });
        }
      },
    };
    const agent = new HarnessAgent({
      harness: warningsHarness,
      getSandboxSession,
    });
    const session = await agent.createSession({ sandboxId: 'sandbox' });
    const result = await agent.stream({ session, prompt: 'hello' });
    const parts = [];
    for await (const part of result.fullStream) {
      parts.push(part);
    }
    const startStep = parts.find(part => part.type === 'start-step');
    const expectedWarnings = [
      {
        type: 'compatibility',
        feature: 'reasoning',
        details:
          'reasoning "minimal" is not directly supported by this harness. mapped to effort "low".',
      },
      {
        type: 'unsupported',
        feature: 'reasoning',
        details: 'reasoning "high" is not supported by this harness.',
      },
    ];
    expect(startStep).toMatchObject({
      type: 'start-step',
      warnings: expectedWarnings,
    });
    expect(await result.warnings).toEqual(expectedWarnings);
  });

  test('rejects a harness adapter with a different specification version', () => {
    expect(
      () =>
        new HarnessAgent({
          harness: { specificationVersion: 'harness-v1' },
        } as never),
    ).toThrow(
      'expected `harness.specificationVersion` to be `harness-v2`, received `harness-v1`',
    );
  });

  test('requires a sandbox session resolver', () => {
    expect(() => new HarnessAgent({ harness })).toThrow(
      '`getSandboxSession` is required with HarnessV2',
    );
  });

  test('defers throwing on unsupported restrictive approval overrides until invocation', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const shellOnlyHarness: HarnessV2 = {
        ...harness,
        builtinTools: {
          shell: {
            type: 'harness-builtin',
            description: 'Run shell commands.',
            inputSchema: z.object({ command: z.string() }),
            canonicalTool: {
              kind: 'shell',
              getCommand: () => 'ls',
            },
          },
        },
      };

      const agent = new HarnessAgent({
        harness: shellOnlyHarness,
        getSandboxSession,
        builtinToolApprovalPolicy: {
          status: 'approved',
          overrides: {
            fileReads: { status: 'denied' },
          },
        },
      });
      expect(warnSpy).toHaveBeenCalled();

      await expect(agent.createSession({ sandboxId: 'sbx-1' })).rejects.toThrow(
        'overrides.fileReads',
      );
      await expect(
        agent.generate({
          prompt: 'hello',
          session: {
            sessionId: 'session-id',
            sandboxId: 'sandbox-id',
          } as HarnessAgentSession,
        }),
      ).rejects.toThrow('overrides.fileReads');
    } finally {
      warnSpy.mockRestore();
    }
  });

  test('rejects non-serializable call properties before doing any work', async () => {
    const agent = new HarnessAgent({ harness, getSandboxSession });

    await expect(
      agent.generate({
        prompt: 'hello',
        session: {
          sessionId: 'session-id',
          sandboxId: 'sandbox-id',
        } as HarnessAgentSession,
        onStart: () => {},
      }),
    ).rejects.toThrow('call option `onStart` must be serializable');

    await expect(
      agent.stream({
        prompt: 'hello',
        session: {
          sessionId: 'session-id',
          sandboxId: 'sandbox-id',
        } as HarnessAgentSession,
        experimental_sandbox: { readFile: async () => '' } as never,
      }),
    ).rejects.toThrow(
      'call option `experimental_sandbox` must be serializable',
    );

    const callOptions = Object.assign(Object.create({ onStart: () => {} }), {
      prompt: 'hello',
      session: {
        sessionId: 'session-id',
        sandboxId: 'sandbox-id',
      } as HarnessAgentSession,
    });
    await expect(agent.generate(callOptions as never)).rejects.toThrow(
      'call options must be serializable',
    );
  });

  test('stores the provided world', () => {
    const world = {} as World;
    const agent = new HarnessAgent({
      id: 'stores-the-provided-world',
      harness,
      world,
      getSandboxSession,
    });

    expect(agent['world']).toBe(world);
  });

  test('uses an in-memory world when no world is provided', () => {
    const agent = new HarnessAgent({ harness, getSandboxSession });

    expect(agent['world']).toBeInstanceOf(InMemoryWorld);
  });

  test('stores an explicitly provided in-memory world', () => {
    const world = new InMemoryWorld();
    const agent = new HarnessAgent({ harness, world, getSandboxSession });

    expect(agent['world']).toBe(world);
  });

  test.each([
    ['.', '.'],
    ['project', 'project'],
    ['project/app/', 'project/app/'],
    ['project//./app', 'project/app'],
    ['a/../b', 'b'],
  ])(
    'stores the sandbox work directory %j normalized as %j',
    (workDir, expected) => {
      const agent = new HarnessAgent({
        harness,
        getSandboxSession,
        sandboxConfig: { workDir },
      });

      expect(agent['sandboxConfig']).toEqual({
        workDir: expected,
        trustPolicy: {
          workDirAgentInstructions: false,
          workDirAgentSkills: false,
          workDirHarnessSettings: false,
        },
      });
    },
  );

  test('leaves the work directory unset without one configured', () => {
    const agent = new HarnessAgent({
      harness,
      getSandboxSession,
      sandboxConfig: {},
    });

    expect(agent['sandboxConfig']).toEqual({
      trustPolicy: {
        workDirAgentInstructions: false,
        workDirAgentSkills: false,
        workDirHarnessSettings: false,
      },
    });
  });

  test('normalizes sandboxConfig.trustPolicy and forwards it to drive context', async () => {
    let seenTrustPolicy: unknown;
    const capturingHarness = createFakeHarness({
      beforeModel: async ({ context }) => {
        seenTrustPolicy = context.trustPolicy;
      },
    });
    const agent = new HarnessAgent({
      harness: capturingHarness,
      getSandboxSession,
      sandboxConfig: {
        trustPolicy: {
          workDirAgentInstructions: true,
          workDirAgentSkills: true,
        },
      },
    });
    const session = await agent.createSession({ sandboxId: 'sb-1' });

    await agent.generate({ prompt: 'hi', session });

    expect(seenTrustPolicy).toEqual({
      workDirAgentInstructions: true,
      workDirAgentSkills: true,
      workDirHarnessSettings: false,
    });
  });

  test('rejects invalid sandboxConfig.trustPolicy values', () => {
    expect(
      () =>
        new HarnessAgent({
          harness,
          getSandboxSession,
          sandboxConfig: {
            trustPolicy: {
              // @ts-expect-error -- testing runtime validation of non-boolean flag
              workDirAgentInstructions: 'yes',
            },
          },
        }),
    ).toThrow(
      '`sandboxConfig.trustPolicy.workDirAgentInstructions` must be a boolean',
    );
    expect(
      () =>
        new HarnessAgent({
          harness,
          getSandboxSession,
          sandboxConfig: {
            trustPolicy: {
              // @ts-expect-error -- testing runtime rejection of unknown flag
              unknownFlag: true,
            },
          },
        }),
    ).toThrow(
      'setting `sandboxConfig.trustPolicy.unknownFlag` is not supported',
    );
  });

  test('requires sandboxConfig.onBootstrap and sandboxConfig.bootstrapHash together', () => {
    expect(
      () =>
        new HarnessAgent({
          harness,
          getSandboxSession,
          sandboxConfig: { bootstrapHash: 'v1' },
        }),
    ).toThrow(
      '`sandboxConfig.onBootstrap` and `sandboxConfig.bootstrapHash` must be provided together',
    );
    expect(
      () =>
        new HarnessAgent({
          harness,
          getSandboxSession,
          sandboxConfig: { onBootstrap: async () => {} },
        }),
    ).toThrow(
      '`sandboxConfig.onBootstrap` and `sandboxConfig.bootstrapHash` must be provided together',
    );
  });

  test('runs onBootstrap (marker-guarded) and onSession lazily with scoped sandbox sessions, and supports getSandboxTemplate', async () => {
    const files = new Map<string, string>();
    const run = vi.fn(
      async ({
        command,
        env,
      }: {
        command: string;
        env?: Record<string, string>;
      }) => {
        if (command === 'test -e "$SANDBOX_PATH"') {
          return {
            exitCode: files.has(env?.SANDBOX_PATH ?? '') ? 0 : 1,
            stdout: '',
            stderr: '',
          };
        }
        if (command.includes('$HOME')) {
          return { exitCode: 0, stdout: '/home/u', stderr: '' };
        }
        if (command === 'pwd') {
          return { exitCode: 0, stdout: '/workspace\n', stderr: '' };
        }
        return { exitCode: 0, stdout: '', stderr: '' };
      },
    );
    const writeTextFile = vi.fn(
      async ({ path, content }: { path: string; content: string }) => {
        files.set(path, content);
      },
    );
    const readTextFile = vi.fn(async ({ path }: { path: string }) => {
      return files.get(path) ?? null;
    });
    const mockSandbox: SandboxSession = {
      description: 'mock sandbox',
      readFile: async () => null,
      readBinaryFile: async () => null,
      readTextFile,
      writeFile: async () => {},
      writeBinaryFile: async () => {},
      writeTextFile,
      stat: async ({ path }) => {
        const content = files.get(path);
        return content === undefined
          ? null
          : { type: 'file' as const, size: content.length };
      },
      listDirectory: async () => null,
      deleteFile: async () => false,
      spawn: async () => ({
        stdout: new ReadableStream<Uint8Array>(),
        stderr: new ReadableStream<Uint8Array>(),
        stdin: new WritableStream<Uint8Array>(),
        wait: async () => ({ exitCode: 0 }),
        kill: async () => {},
      }),
      run,
    };

    const callOrder: string[] = [];
    const onBootstrap = vi.fn(async ({ session: scoped, workDir }) => {
      callOrder.push(`bootstrap:${workDir}`);
      await scoped.writeTextFile({ path: 'BOOT.txt', content: 'booted' });
    });
    const onSession = vi.fn(async ({ session: scoped, sessionWorkDir }) => {
      callOrder.push(`session:${sessionWorkDir}`);
      await scoped.writeTextFile({ path: 'SESSION.txt', content: 'ready' });
    });

    const sandboxHarness = createFakeHarness({
      beforeModel: async ({ context }) => {
        await context.sandbox();
      },
    });
    const agent = new HarnessAgent({
      harness: sandboxHarness,
      getSandboxSession: async () => mockSandbox,
      sandboxConfig: {
        workDir: 'project',
        bootstrapHash: 'v1',
        onBootstrap,
        onSession,
      },
    });

    const template = await agent.getSandboxTemplate();
    expect(template).toBeDefined();
    expect(template!.identity).toEqual(expect.any(String));

    // Pre-bootstrapping via template.prepare writes the marker so runtime drive skips onBootstrap.
    await template!.prepare({ session: mockSandbox });
    expect(onBootstrap).toHaveBeenCalledTimes(1);
    expect(writeTextFile).toHaveBeenCalledWith({
      path: '/workspace/project/BOOT.txt',
      content: 'booted',
    });

    const session = await agent.createSession({ sandboxId: 'sb-1' });
    await agent.generate({ prompt: 'first turn', session });

    expect(onBootstrap).toHaveBeenCalledTimes(1);
    expect(onSession).toHaveBeenCalledTimes(1);
    expect(writeTextFile).toHaveBeenCalledWith({
      path: '/workspace/project/SESSION.txt',
      content: 'ready',
    });
    expect(callOrder).toEqual([
      'bootstrap:/workspace/project',
      'session:/workspace/project',
    ]);
  });

  test('does not run onBootstrap or onSession on pure-text turns that never touch the sandbox', async () => {
    const onBootstrap = vi.fn(async () => {});
    const onSession = vi.fn(async () => {});
    const getSandbox = vi.fn(getSandboxSession);
    const agent = new HarnessAgent({
      harness: createFakeHarness(),
      getSandboxSession: getSandbox,
      sandboxConfig: {
        bootstrapHash: 'v1',
        onBootstrap,
        onSession,
      },
    });
    const session = await agent.createSession({ sandboxId: 'sb-1' });

    await agent.generate({ prompt: 'hello', session });

    expect(getSandbox).not.toHaveBeenCalled();
    expect(onBootstrap).not.toHaveBeenCalled();
    expect(onSession).not.toHaveBeenCalled();
  });

  test.each([
    ['', 'must not be empty'],
    ['a\0b', 'must not contain NUL'],
    ['a\\b', 'must use POSIX path separators'],
    ['/abs', 'must be relative'],
    ['./', 'must stay inside the sandbox default working directory'],
    ['a/..', 'must stay inside the sandbox default working directory'],
    ['..', 'must stay inside the sandbox default working directory'],
    ['../outside', 'must stay inside the sandbox default working directory'],
  ])('rejects the sandbox work directory %j', (workDir, message) => {
    expect(
      () =>
        new HarnessAgent({
          harness,
          getSandboxSession,
          sandboxConfig: { workDir },
        }),
    ).toThrow(`\`sandboxConfig.workDir\` ${message}`);
  });

  test('rejects an empty or whitespace-only model setting', () => {
    expect(
      () =>
        new HarnessAgent({
          harness,
          getSandboxSession,
          model: '',
        }),
    ).toThrow('HarnessAgent: `model` must be a non-empty string.');

    expect(
      () =>
        new HarnessAgent({
          harness,
          getSandboxSession,
          model: '   ',
        }),
    ).toThrow('HarnessAgent: `model` must be a non-empty string.');
  });

  test('forwards the model setting into prompt turn settings and omits it when unset', async () => {
    const seenSettings: Array<Record<string, unknown>> = [];
    const capturingHarness = createFakeHarness({
      beforeModel: async ({ context }) => {
        const prompt = context.log
          .getUndeliveredSubmissions()
          .find(submission => submission.data.type === 'prompt');
        if (prompt != null && prompt.data.type === 'prompt') {
          seenSettings.push({ ...prompt.data.settings });
        }
      },
    });

    const withModel = new HarnessAgent({
      harness: capturingHarness,
      getSandboxSession,
      model: 'anthropic/claude-opus-4.6',
    });
    const session1 = await withModel.createSession({ sandboxId: 'sb-1' });
    await withModel.generate({ prompt: 'hello', session: session1 });

    const withoutModel = new HarnessAgent({
      harness: capturingHarness,
      getSandboxSession,
    });
    const session2 = await withoutModel.createSession({ sandboxId: 'sb-2' });
    await withoutModel.generate({ prompt: 'hello', session: session2 });

    expect(seenSettings).toHaveLength(2);
    expect(seenSettings[0].model).toBe('anthropic/claude-opus-4.6');
    expect('model' in seenSettings[1]).toBe(false);
  });

  test('rejects invalid instructions settings', () => {
    expect(
      () =>
        new HarnessAgent({
          harness,
          getSandboxSession,
          instructions: { role: 'user', content: 'nope' } as never,
        }),
    ).toThrow(
      'HarnessAgent: `instructions` must be a string or a SystemModelMessage.',
    );

    expect(
      () =>
        new HarnessAgent({
          harness,
          getSandboxSession,
          instructions: 123 as never,
        }),
    ).toThrow(
      'HarnessAgent: `instructions` must be a string or a SystemModelMessage.',
    );
  });

  test('forwards string and SystemModelMessage instructions into prompt turn settings and omits them when unset', async () => {
    const seenSettings: Array<Record<string, unknown>> = [];
    const capturingHarness = createFakeHarness({
      beforeModel: async ({ context }) => {
        const prompt = context.log
          .getUndeliveredSubmissions()
          .find(submission => submission.data.type === 'prompt');
        if (prompt != null && prompt.data.type === 'prompt') {
          seenSettings.push({ ...prompt.data.settings });
        }
      },
    });

    const withString = new HarnessAgent({
      harness: capturingHarness,
      getSandboxSession,
      instructions: 'Respond concisely.',
    });
    const session1 = await withString.createSession({ sandboxId: 'sb-1' });
    await withString.generate({ prompt: 'hello', session: session1 });

    const withSystemMessage = new HarnessAgent({
      harness: capturingHarness,
      getSandboxSession,
      instructions: { role: 'system', content: 'Speak in French.' },
    });
    const session2 = await withSystemMessage.createSession({
      sandboxId: 'sb-2',
    });
    await withSystemMessage.generate({ prompt: 'hello', session: session2 });

    const withoutInstructions = new HarnessAgent({
      harness: capturingHarness,
      getSandboxSession,
    });
    const session3 = await withoutInstructions.createSession({
      sandboxId: 'sb-3',
    });
    await withoutInstructions.generate({ prompt: 'hello', session: session3 });

    expect(seenSettings).toHaveLength(3);
    expect(seenSettings[0].instructions).toBe('Respond concisely.');
    expect(seenSettings[1].instructions).toBe('Speak in French.');
    expect('instructions' in seenSettings[2]).toBe(false);
  });

  test('rejects invalid skills settings', () => {
    expect(
      () =>
        new HarnessAgent({
          harness,
          getSandboxSession,
          skills: 'not-an-array' as never,
        }),
    ).toThrow('HarnessAgent: `skills` must be an array.');

    expect(
      () =>
        new HarnessAgent({
          harness,
          getSandboxSession,
          skills: [{ name: '', description: 'desc', content: 'body' }],
        }),
    ).toThrow('HarnessAgent: each entry in `skills`');
  });

  test('forwards skills into prompt turn settings and defaults to an empty array', async () => {
    const seenSettings: Array<Record<string, unknown>> = [];
    const capturingHarness = createFakeHarness({
      beforeModel: async ({ context }) => {
        const prompt = context.log
          .getUndeliveredSubmissions()
          .find(submission => submission.data.type === 'prompt');
        if (prompt != null && prompt.data.type === 'prompt') {
          seenSettings.push({ ...prompt.data.settings });
        }
      },
    });

    const skills = [
      {
        name: 'release-notes',
        description: 'Write release notes.',
        content: 'Follow template.md.',
        files: [{ path: 'template.md', content: '# Release' }],
      },
    ];
    const withSkills = new HarnessAgent({
      harness: capturingHarness,
      getSandboxSession,
      skills,
    });
    const session1 = await withSkills.createSession({ sandboxId: 'sb-1' });
    await withSkills.generate({ prompt: 'hello', session: session1 });

    const withoutSkills = new HarnessAgent({
      harness: capturingHarness,
      getSandboxSession,
    });
    const session2 = await withoutSkills.createSession({ sandboxId: 'sb-2' });
    await withoutSkills.generate({ prompt: 'hello', session: session2 });

    expect(seenSettings).toHaveLength(2);
    expect(seenSettings[0].skills).toEqual(skills);
    expect(seenSettings[1].skills).toEqual([]);
  });

  test.each([
    ['a boolean', true],
    ['a function', async () => true],
  ])(
    'rejects a host tool whose approval requirement is %s',
    (_kind, needsApproval) => {
      const error = captureError(
        () =>
          new HarnessAgent({
            harness,
            getSandboxSession,
            tools: {
              deleteFile: tool({
                inputSchema: z.object({ path: z.string() }),
                needsApproval,
                execute: async () => 'deleted',
              }),
            },
          }),
      );

      expect(error.name).toBe(capabilityErrorName);
      expect(error.message).toContain(
        '`needsApproval` is not supported with HarnessV2',
      );
    },
  );

  test('names every host tool that requires approval', () => {
    expect(
      () =>
        new HarnessAgent({
          harness,
          getSandboxSession,
          tools: {
            deleteFile: tool({
              inputSchema: z.object({ path: z.string() }),
              needsApproval: true,
              execute: async () => 'deleted',
            }),
            sendEmail: tool({
              inputSchema: z.object({ to: z.string() }),
              needsApproval: true,
              execute: async () => 'sent',
            }),
          },
        }),
    ).toThrow("remove it from tools 'deleteFile', 'sendEmail'");
  });

  test('accepts built-in tools without approval requirements', () => {
    const agent = new HarnessAgent({
      harness: {
        ...harness,
        builtinTools: {
          bash: { type: 'harness-builtin', inputSchema: z.object({}) },
        },
      },
      getSandboxSession,
    });

    expect(Object.keys(agent.tools)).toContain('bash');
  });

  test('rejects user tools with the names of built-in tools', () => {
    const genericHarness: HarnessV2 = {
      ...harness,
      builtinTools: {
        writeFile: { type: 'harness-builtin', inputSchema: z.object({}) },
        readFile: { type: 'harness-builtin', inputSchema: z.object({}) },
      },
    };
    expect(
      () =>
        new HarnessAgent({
          /*
           * Typed as the generic `HarnessV2`, which does not declare its
           * built-in tool names, so only the runtime check rejects the tools.
           */
          harness: genericHarness,
          getSandboxSession,
          tools: {
            writeFile: tool({ inputSchema: z.object({}) }),
            readFile: tool({ inputSchema: z.object({}) }),
            weather: tool({ inputSchema: z.object({}) }),
          },
        }),
    ).toThrow(
      "HarnessAgent: tools 'writeFile', 'readFile' have the name of a built-in tool of harness 'mock-v2'; rename them.",
    );
  });

  test('accepts toolApproval statuses for its own tools', () => {
    expect(
      () =>
        new HarnessAgent({
          harness,
          getSandboxSession,
          tools: {
            deleteFile: tool({ inputSchema: z.object({}) }),
            readFile: tool({ inputSchema: z.object({}) }),
          },
          toolApproval: {
            deleteFile: 'user-approval',
            readFile: { type: 'approved', reason: 'Reads are safe.' },
          },
        }),
    ).not.toThrow();
  });

  test('accepts toolApproval functions', () => {
    const tools = {
      deleteFile: tool({ inputSchema: z.object({ path: z.string() }) }),
      readFile: tool({ inputSchema: z.object({}) }),
    };

    expect(
      () =>
        new HarnessAgent({
          harness,
          getSandboxSession,
          tools,
          toolApproval: ({ toolCall }) =>
            toolCall.toolName === 'deleteFile' ? 'user-approval' : undefined,
        }),
    ).not.toThrow();
    expect(
      () =>
        new HarnessAgent({
          harness,
          getSandboxSession,
          tools,
          toolApproval: {
            deleteFile: ({ path }) =>
              path.startsWith('/tmp/') ? 'approved' : 'user-approval',
            readFile: 'approved',
          },
        }),
    ).not.toThrow();
  });

  test('rejects toolApproval entries for unknown tools and invalid statuses', () => {
    expect(
      () =>
        new HarnessAgent({
          harness,
          getSandboxSession,
          toolApproval: { deleteFile: 'user-approval' },
        }),
    ).toThrow("`toolApproval` names 'deleteFile'");
    expect(
      () =>
        new HarnessAgent({
          harness,
          getSandboxSession,
          toolApproval: { deleteFile: (() => 'user-approval') as never },
        }),
    ).toThrow("`toolApproval` names 'deleteFile'");
    expect(
      () =>
        new HarnessAgent({
          harness,
          getSandboxSession,
          tools: { deleteFile: tool({ inputSchema: z.object({}) }) },
          toolApproval: { deleteFile: 'ask' as never },
        }),
    ).toThrow("invalid `toolApproval` status for tool 'deleteFile'");
  });

  test.each(['allow-all', 'allow-reads', 'allow-edits'] as const)(
    'warns and accepts the deprecated permission mode %s',
    permissionMode => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      try {
        expect(
          () =>
            new HarnessAgent({
              harness,
              getSandboxSession,
              permissionMode,
            }),
        ).not.toThrow();

        expect(warnSpy).toHaveBeenCalledTimes(1);
        expect(warnSpy.mock.calls[0][0]).toContain(
          '`permissionMode` is deprecated with HarnessV2; use `builtinToolApprovalPolicy` instead.',
        );
      } finally {
        warnSpy.mockRestore();
      }
    },
  );

  test('warns and ignores deprecated permissionMode when builtinToolApprovalPolicy is set', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      expect(
        () =>
          new HarnessAgent({
            harness,
            getSandboxSession,
            permissionMode: 'allow-all',
            builtinToolApprovalPolicy: { status: 'user-approval' },
          }),
      ).not.toThrow();

      expect(warnSpy).toHaveBeenCalledTimes(1);
      expect(warnSpy.mock.calls[0][0]).toContain(
        '`permissionMode` is deprecated with HarnessV2; use `builtinToolApprovalPolicy` instead.',
      );
    } finally {
      warnSpy.mockRestore();
    }
  });

  test('rejects an invalid deprecated permissionMode value', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      expect(
        () =>
          new HarnessAgent({
            harness,
            getSandboxSession,
            permissionMode: 'unknown' as never,
          }),
      ).toThrow("HarnessAgent: invalid `permissionMode` value 'unknown'.");
    } finally {
      warnSpy.mockRestore();
    }
  });

  test('creates and starts a World run for a new session', async () => {
    const world = new InMemoryWorld();
    const agent = new HarnessAgent({ harness, world, getSandboxSession });

    const session = await agent.createSession({
      sessionId: 'session-id',
      sandboxId: 'sandbox-id',
    });

    expect(session.runId).toMatch(/^wrun_/);
    expect(await world.runs.get(session.runId)).toMatchObject({
      runId: session.runId,
      status: 'running',
      workflowName: 'workflow//@ai-sdk/harness//mock-v2',
    });
  });

  test("mints the run ID with the World's createRunId when available", async () => {
    const world = new InMemoryWorld();
    vi.spyOn(world, 'createRunId').mockReturnValue(
      '01ARZ3NDEKTSV4RRFFQ69G5FAV',
    );
    const agent = new HarnessAgent({ harness, world, getSandboxSession });

    const session = await agent.createSession({ sandboxId: 'sandbox-id' });

    expect(session.runId).toBe('wrun_01ARZ3NDEKTSV4RRFFQ69G5FAV');
    expect(await world.runs.get(session.runId)).toMatchObject({
      runId: 'wrun_01ARZ3NDEKTSV4RRFFQ69G5FAV',
    });
  });

  test('mints a run ID locally when the World has no createRunId', async () => {
    const world = new InMemoryWorld();
    Object.defineProperty(world, 'createRunId', { value: undefined });
    const create = vi.spyOn(world.events, 'create');
    const agent = new HarnessAgent({ harness, world, getSandboxSession });

    const session = await agent.createSession({ sandboxId: 'sandbox-id' });

    expect(session.runId).toMatch(/^wrun_[0-9A-HJKMNP-TV-Z]{26}$/);
    expect(create.mock.calls[0]?.[0]).toBe(session.runId);
  });

  test('restores an existing session from its run ID without writing to the World', async () => {
    const world = new InMemoryWorld();
    const agent = new HarnessAgent({ harness, world, getSandboxSession });
    const created = await agent.createSession({
      sessionId: 'session-id',
      sandboxId: 'sandbox-id',
    });
    const create = vi.spyOn(world.events, 'create');

    const restored = await agent.createSession({ runId: created.runId });

    expect(restored).toMatchObject({
      sessionId: 'session-id',
      sandboxId: 'sandbox-id',
      runId: created.runId,
    });
    expect(restored.getStreamName()).toBe(created.getStreamName());
    expect(create).not.toHaveBeenCalled();
  });

  test('rejects restoring a run that does not hold a session of its harness', async () => {
    const world = new InMemoryWorld();
    const otherAgent = new HarnessAgent({
      harness: fakeHarness,
      world,
      getSandboxSession,
    });
    const agent = new HarnessAgent({ harness, world, getSandboxSession });
    const otherSession = await otherAgent.createSession({
      sandboxId: 'sandbox-id',
    });

    await expect(
      agent.createSession({ runId: otherSession.runId }),
    ).rejects.toThrow('does not hold a session of harness `mock-v2`');
  });

  test('rejects restoring a session with a mismatching session or sandbox ID', async () => {
    const world = new InMemoryWorld();
    const agent = new HarnessAgent({ harness, world, getSandboxSession });
    const created = await agent.createSession({
      sessionId: 'session-id',
      sandboxId: 'sandbox-id',
    });

    await expect(
      agent.createSession({ runId: created.runId, sessionId: 'other' }),
    ).rejects.toThrow('`sessionId` does not match the session of the given');
    await expect(
      agent.createSession({ runId: created.runId, sandboxId: 'other' }),
    ).rejects.toThrow('`sandboxId` does not match the session of the given');
    await expect(
      agent.createSession({
        runId: created.runId,
        sandboxSession: { id: 'other' } as SandboxSession & { id: string },
      }),
    ).rejects.toThrow('`sandboxId` does not match the session of the given');
  });

  test('creates a session that retains its sandbox session', async () => {
    const sandboxSession = {} as SandboxSession;
    const agent = new HarnessAgent({ harness, getSandboxSession });

    const session = await agent.createSession({
      sessionId: 'session-id',
      sandboxId: 'sandbox-id',
      sandboxSession,
    });

    expect(session.sessionId).toBe('session-id');
    expect(session.sandboxId).toBe('sandbox-id');
    await expect(session.getSandboxSession()).resolves.toBe(sandboxSession);
  });

  test('uses a provided sandbox session before resolving it by id', async () => {
    const sandboxSession = { id: 'sandbox-id' } as SandboxSession & {
      id: string;
    };
    const resolvedSandboxSession = {} as SandboxSession;
    const resolveSandboxSession = vi.fn(async () => resolvedSandboxSession);
    const agent = new HarnessAgent({
      harness,
      world: new InMemoryWorld(),
      getSandboxSession: resolveSandboxSession,
    });

    const session = await agent.createSession({
      sessionId: 'session-id',
      sandboxId: 'sandbox-id',
      sandboxSession,
    });

    expect(session.sessionId).toBe('session-id');
    expect(session.sandboxId).toBe('sandbox-id');
    await expect(session.getSandboxSession()).resolves.toBe(sandboxSession);
    expect(resolveSandboxSession).not.toHaveBeenCalled();
  });

  test('rebinds the session resolver to the current agent on every call', async () => {
    const resolvedSandboxSession = {} as SandboxSession;
    const firstResolver = vi.fn(async () => {
      throw new Error('first agent resolver');
    });
    const currentResolver = vi.fn(async () => resolvedSandboxSession);
    const world = new InMemoryWorld();
    const firstAgent = new HarnessAgent({
      harness,
      world,
      getSandboxSession: firstResolver,
    });
    const currentAgent = new HarnessAgent({
      harness,
      world,
      getSandboxSession: currentResolver,
    });
    const session = await firstAgent.createSession({
      sessionId: 'session-id',
      sandboxId: 'sandbox-id',
    });

    await expect(
      firstAgent.generate({ prompt: 'hello', session }),
    ).rejects.toThrow('the drive ended before the session settled');
    await expect(session.getSandboxSession()).rejects.toThrow(
      'first agent resolver',
    );
    const streamResult = await currentAgent.stream({
      prompt: 'hello',
      session,
    });
    await streamResult.consumeStream();
    await expect(session.getSandboxSession()).resolves.toBe(
      resolvedSandboxSession,
    );
    expect(firstResolver).toHaveBeenCalledWith({
      sandboxId: 'sandbox-id',
      abortSignal: expect.any(AbortSignal),
      getSandboxTemplate: expect.any(Function),
    });
    expect(currentResolver).toHaveBeenCalledWith({
      sandboxId: 'sandbox-id',
      abortSignal: expect.any(AbortSignal),
      getSandboxTemplate: expect.any(Function),
    });
  });

  test('passes getSandboxTemplate into getSandboxSession matching agent.getSandboxTemplate()', async () => {
    const sandboxSession = {} as SandboxSession;
    let templateFromCallback:
      | Awaited<ReturnType<HarnessAgent['getSandboxTemplate']>>
      | undefined;

    const agentWithBootstrap = new HarnessAgent({
      harness: {
        ...createFakeHarness(),
        bootstrap: {
          harnessId: 'fake',
          bootstrapDir: 'fake',
          files: [],
          commands: [{ command: 'echo install' }],
        },
      },
      sandboxConfig: {
        workDir: 'repo',
        bootstrapHash: 'v1',
        onBootstrap: async () => {},
      },
      getSandboxSession: async ({ getSandboxTemplate }) => {
        templateFromCallback = await getSandboxTemplate();
        return sandboxSession;
      },
    });

    const sessionWithBootstrap = await agentWithBootstrap.createSession({
      sandboxId: 'sandbox-with-bootstrap',
    });
    await expect(sessionWithBootstrap.getSandboxSession()).resolves.toBe(
      sandboxSession,
    );
    const directTemplate = await agentWithBootstrap.getSandboxTemplate();
    expect(templateFromCallback).toBeDefined();
    expect(templateFromCallback?.identity).toBe(directTemplate?.identity);

    let plainTemplateCalled = false;
    let plainTemplateResult:
      | Awaited<ReturnType<HarnessAgent['getSandboxTemplate']>>
      | undefined;
    const plainAgent = new HarnessAgent({
      harness: createFakeHarness(),
      getSandboxSession: async ({ getSandboxTemplate }) => {
        plainTemplateCalled = true;
        plainTemplateResult = await getSandboxTemplate();
        return sandboxSession;
      },
    });

    const plainSession = await plainAgent.createSession({
      sandboxId: 'sandbox-plain',
    });
    await expect(plainSession.getSandboxSession()).resolves.toBe(
      sandboxSession,
    );
    expect(plainTemplateCalled).toBe(true);
    expect(plainTemplateResult).toBeUndefined();
  });

  test('requires a stable sandbox id when creating a session without a sandbox id', async () => {
    const agent = new HarnessAgent({ harness, getSandboxSession });

    await expect(
      agent.createSession({ sandboxSession: {} as SandboxSession }),
    ).rejects.toThrow(
      'a stable `sandboxId` is required when `sandboxSession` is omitted or has no `id`',
    );
    await expect(agent.createSession({})).rejects.toThrow(
      'a stable `sandboxId` is required when `sandboxSession` is omitted or has no `id`',
    );
  });

  test('rejects a sandbox id that conflicts with the sandbox session id', async () => {
    const agent = new HarnessAgent({ harness, getSandboxSession });

    await expect(
      agent.createSession({
        sandboxId: 'provided-id',
        sandboxSession: { id: 'session-id' } as SandboxSession & {
          id: string;
        },
      }),
    ).rejects.toThrow(
      '`sandboxId` must match the sandbox session `id` when one is available',
    );
  });

  test('accepts extended serializable values in call options', async () => {
    const agent = new HarnessAgent<
      typeof fakeHarness,
      ToolSet,
      Context,
      never,
      { timestamp: Date }
    >({ harness: fakeHarness, getSandboxSession });
    const session = await agent.createSession({ sandboxId: 'sandbox-id' });

    await expect(
      agent
        .generate({
          prompt: 'hello',
          session,
          options: { timestamp: new Date() },
        })
        .then(result => result.text),
    ).resolves.toBe('echo: hello');
  });

  test('accepts class instances with a Workflow serialization hook', async () => {
    const agent = new HarnessAgent<
      typeof fakeHarness,
      ToolSet,
      Context,
      never,
      { custom: WorkflowSerializableCallOption }
    >({ harness: fakeHarness, getSandboxSession });
    const session = await agent.createSession({ sandboxId: 'sandbox-id' });

    await expect(
      agent
        .generate({
          prompt: 'hello',
          session,
          options: { custom: new WorkflowSerializableCallOption('value') },
        })
        .then(result => result.text),
    ).resolves.toBe('echo: hello');
  });
});

describe('HarnessAgent turns', () => {
  async function setup(
    options: {
      harness?: HarnessV2;
      world?: InMemoryWorld;
      tools?: ToolSet;
    } = {},
  ) {
    const world = options.world ?? new InMemoryWorld();
    const agent = new HarnessAgent({
      harness: options.harness ?? fakeHarness,
      world,
      getSandboxSession,
      tools: options.tools ?? {},
    });
    const session = await agent.createSession({ sandboxId: 'sandbox-id' });
    return { world, agent, session };
  }

  async function readPartTypes(
    stream: AsyncIterable<{ type: string }>,
  ): Promise<string[]> {
    const types: string[] = [];
    for await (const part of stream) types.push(part.type);
    return types;
  }

  test('streams a turn from start to finish', async () => {
    const { agent, session } = await setup();

    const result = await agent.stream({ prompt: 'hello', session });

    expect(await readPartTypes(result.fullStream)).toEqual([
      'start',
      'custom',
      'start-step',
      'text-start',
      'text-delta',
      'text-end',
      'finish-step',
      'custom',
      'finish',
    ]);
    expect(await result.text).toBe('echo: hello');
    expect(await result.finishReason).toBe('stop');
  });

  test('generates a turn and resolves with its steps', async () => {
    const { agent, session } = await setup();

    const result = await agent.generate({
      messages: [
        { role: 'user', content: 'first' },
        { role: 'assistant', content: 'ignored' },
        { role: 'user', content: 'second' },
      ],
      session,
    });

    expect(result.text).toBe('echo: second');
    expect(result.steps).toHaveLength(1);
    expect(result.finishReason).toBe('stop');
    expect(result.totalUsage.inputTokens).toBe(10);
  });

  test('resolves dynamic tool descriptions with each session sandbox and tool context', async () => {
    const descriptions: Array<string | undefined> = [];
    const executions: Array<{ context: string; sandbox: string }> = [];
    const dynamicTool = tool({
      inputSchema: z.object({}),
      contextSchema: z.object({ label: z.string() }),
      description: ({ context, experimental_sandbox }) =>
        `${context.label}: ${experimental_sandbox?.description}`,
      execute: async (_input, { context, experimental_sandbox }) => {
        const execution = {
          context: context.label,
          sandbox: experimental_sandbox?.description ?? 'missing sandbox',
        };
        executions.push(execution);
        return execution;
      },
    });
    const harness = createFakeHarness({
      modelParts: [
        {
          type: 'tool-call',
          toolCallId: 'call-1',
          toolName: 'describe',
          input: '{}',
        },
      ],
      beforeModel: async ({ context }) => {
        const prompt = context.log
          .getUndeliveredSubmissions()
          .find(submission => submission.data.type === 'prompt');
        if (prompt?.data.type === 'prompt') {
          expect(prompt.data.settings).not.toHaveProperty('toolsContext');
          descriptions.push(
            prompt.data.settings.activeTools.find(
              tool => tool.name === 'describe',
            )?.description,
          );
        }
      },
      afterModel: async ({ context }) => {
        await context.executeHostTool({
          toolCallId: 'call-1',
          toolName: 'describe',
          input: {},
        });
      },
    });
    const getSandboxSession = vi.fn(
      async ({
        sandboxId,
      }: {
        sandboxId: string;
        abortSignal: AbortSignal;
      }) => ({ ...createMockSandboxSession(), description: sandboxId }),
    );
    const agent = new HarnessAgent({
      harness,
      getSandboxSession,
      tools: { describe: dynamicTool },
      toolsContext: { describe: { label: 'current context' } },
    });

    for (const sandboxId of ['first sandbox', 'second sandbox']) {
      const session = await agent.createSession({ sandboxId });
      await agent.generate({ prompt: 'describe the sandbox', session });
    }

    expect(descriptions).toEqual([
      'current context: first sandbox',
      'current context: second sandbox',
    ]);
    expect(executions).toEqual([
      { context: 'current context', sandbox: 'first sandbox' },
      { context: 'current context', sandbox: 'second sandbox' },
    ]);
  });

  test('queues a prompt call while a call for the session is in progress', async () => {
    const { agent, session } = await setup();

    const [first, second] = await Promise.all([
      agent.stream({ prompt: 'one', session }),
      agent.stream({ prompt: 'two', session }),
    ]);

    expect((await first.steps).map(step => step.text)).toEqual([
      'echo: one',
      'echo: two',
    ]);
    expect(await second.text).toBe('echo: two');
  });

  test('merges several queued prompts into one turn when the adapter delivers them together', async () => {
    const world = new InMemoryWorld();
    const turn1Started = new DelayedPromise<void>();
    const releaseTurn1 = new DelayedPromise<void>();
    let turnNumber = 0;

    const mergingHarness: HarnessV2 = {
      specificationVersion: 'harness-v2',
      harnessId: 'merging-v2',
      builtinTools: {},
      capabilities: defaultCapabilities,
      async drive({ context }) {
        for (;;) {
          const pending = context.log
            .getUndeliveredSubmissions()
            .filter(submission => submission.data.type === 'prompt');
          if (pending.length === 0) return;

          const current = ++turnNumber;
          const submissionIds = pending.map(submission => submission.id);
          const mergedText = pending
            .map(submission =>
              submission.data.type === 'prompt'
                ? String(submission.data.message.content)
                : '',
            )
            .join(' + ');

          await context.effect({
            key: `model:${current}`,
            name: 'model',
            replay: 'safe',
            input: mergedText,
            deliveredSubmissionIds: submissionIds,
            fn: async ({ emit }) => {
              if (current === 1) {
                turn1Started.resolve();
                await releaseTurn1.promise;
              }
              emit({ type: 'text-start', id: `t-${current}` });
              emit({
                type: 'text-delta',
                id: `t-${current}`,
                delta: `merged: ${mergedText}`,
              });
              emit({ type: 'text-end', id: `t-${current}` });
              return mergedText;
            },
          });
          await context.finishStep({
            stepNumber: 0,
            finishReason: { unified: 'stop', raw: 'stop' },
            usage,
          });
          await context.finishTurn({
            finishReason: { unified: 'stop', raw: 'stop' },
            totalUsage: usage,
          });
        }
      },
    };

    const agent = new HarnessAgent({
      harness: mergingHarness,
      world,
      getSandboxSession,
    });
    const session = await agent.createSession({ sandboxId: 'sandbox-id' });

    const first = await agent.stream({ prompt: 'one', session });
    await turn1Started.promise;

    const second = await agent.stream({ prompt: 'two', session });
    const third = await agent.stream({ prompt: 'three', session });
    releaseTurn1.resolve();

    expect((await first.steps).map(step => step.text)).toEqual([
      'merged: one',
      'merged: two + three',
    ]);
    expect(await second.text).toBe('merged: two + three');
    expect(await third.text).toBe('merged: two + three');

    const turnStarts = await readLogEvents({
      world,
      runId: session.runId,
      types: ['turn-start'],
    });
    expect(turnStarts).toHaveLength(2);
    expect(
      turnStarts[1].type === 'turn-start'
        ? turnStarts[1].data.submissionIds
        : [],
    ).toHaveLength(2);
  });

  test('queues a prompt when the log already has a waiting prompt', async () => {
    const world = new InMemoryWorld();
    const first = await setup({ world });
    const session = first.session;
    await createLog({ encryption, world, runId: session.runId }).append({
      type: 'submission',
      id: 'waiting',
      data: {
        type: 'prompt',
        message: { content: 'waiting' },
        settings: { skills: [], activeTools: [] },
      },
    });

    const result = await first.agent.generate({ prompt: 'hello', session });
    expect(result.text).toBe('echo: hello');
  });

  test('continues a running stream when a follow-up prompt is appended to the log from another process and the adapter runs one turn per drive', async () => {
    const world = new InMemoryWorld();
    const turn1Started = new DelayedPromise<void>();
    const releaseTurn1 = new DelayedPromise<void>();
    let turnCount = 0;

    const singleTurnHarness: HarnessV2 = {
      specificationVersion: 'harness-v2',
      harnessId: 'single-turn-v2',
      builtinTools: {},
      capabilities: defaultCapabilities,
      async drive({ context }) {
        const prompt = context.log
          .getUndeliveredSubmissions()
          .find(submission => submission.data.type === 'prompt');
        if (prompt == null || prompt.data.type !== 'prompt') return;
        const current = ++turnCount;
        const text = String(prompt.data.message.content);
        await context.effect({
          key: `model:${current}`,
          name: 'model',
          replay: 'safe',
          input: text,
          deliveredSubmissionIds: [prompt.id],
          fn: async ({ emit }) => {
            if (current === 1) {
              turn1Started.resolve();
              await releaseTurn1.promise;
            }
            emit({ type: 'text-start', id: `t-${current}` });
            emit({
              type: 'text-delta',
              id: `t-${current}`,
              delta: `turn ${current}: ${text}`,
            });
            emit({ type: 'text-end', id: `t-${current}` });
            return text;
          },
        });
        await context.finishStep({
          stepNumber: 0,
          finishReason: { unified: 'stop', raw: 'stop' },
          usage,
        });
        await context.finishTurn({
          finishReason: { unified: 'stop', raw: 'stop' },
          totalUsage: usage,
        });
      },
    };

    const agent = new HarnessAgent({
      harness: singleTurnHarness,
      world,
      getSandboxSession,
    });
    const session = await agent.createSession({ sandboxId: 'sandbox-id' });

    const first = await agent.stream({ prompt: 'one', session });
    await turn1Started.promise;

    await createLog({ encryption, world, runId: session.runId }).append({
      type: 'submission',
      id: 'remote-prompt',
      data: {
        type: 'prompt',
        message: { content: 'two' },
        settings: { skills: [], activeTools: [] },
      },
    });
    releaseTurn1.resolve();

    expect((await first.steps).map(step => step.text)).toEqual([
      'turn 1: one',
      'turn 2: two',
    ]);
    expect(await first.finishReason).toBe('stop');
  });

  test('readStream continues past the current turn into a follow-up prompt turn until settle', async () => {
    const world = new InMemoryWorld();
    const turn1Started = new DelayedPromise<void>();
    const releaseTurn1 = new DelayedPromise<void>();
    let turnCount = 0;

    const harness: HarnessV2 = {
      specificationVersion: 'harness-v2',
      harnessId: 'read-stream-followup-v2',
      builtinTools: {},
      capabilities: defaultCapabilities,
      async drive({ context }) {
        for (;;) {
          const prompt = context.log
            .getUndeliveredSubmissions()
            .find(submission => submission.data.type === 'prompt');
          if (prompt == null || prompt.data.type !== 'prompt') return;
          const current = ++turnCount;
          const text = String(prompt.data.message.content);
          await context.effect({
            key: `model:${current}`,
            name: 'model',
            replay: 'safe',
            input: text,
            deliveredSubmissionIds: [prompt.id],
            fn: async ({ emit }) => {
              if (current === 1) {
                turn1Started.resolve();
                await releaseTurn1.promise;
              }
              emit({ type: 'text-start', id: `t-${current}` });
              emit({
                type: 'text-delta',
                id: `t-${current}`,
                delta: `echo: ${text}`,
              });
              emit({ type: 'text-end', id: `t-${current}` });
              return text;
            },
          });
          await context.finishStep({
            stepNumber: 0,
            finishReason: { unified: 'stop', raw: 'stop' },
            usage,
          });
          await context.finishTurn({
            finishReason: { unified: 'stop', raw: 'stop' },
            totalUsage: usage,
          });
        }
      },
    };

    const agent = new HarnessAgent({
      harness,
      world,
      getSandboxSession,
    });
    const session = await agent.createSession({ sandboxId: 'sandbox-id' });

    const first = await agent.stream({ prompt: 'one', session });
    await turn1Started.promise;

    const observed = await agent.readStream({ session });
    const second = await agent.stream({ prompt: 'two', session });
    releaseTurn1.resolve();

    expect((await first.steps).map(step => step.text)).toEqual([
      'echo: one',
      'echo: two',
    ]);
    const observedSteeringParts: unknown[] = [];
    for await (const part of observed.fullStream) {
      if (part.type === 'steering-message') observedSteeringParts.push(part);
    }
    expect(observedSteeringParts).toEqual([
      expect.objectContaining({
        type: 'steering-message',
        message: { role: 'user', content: 'two' },
        stepNumber: 1,
      }),
    ]);
    expect((await observed.steps).map(step => step.text)).toEqual([
      'echo: one',
      'echo: two',
    ]);
    expect(await second.text).toBe('echo: two');

    /*
     * Calling `readStream()` after the multi-turn API response settled still
     * replays the entire response (both turns and the follow-up steering part).
     */
    const replayedAfterSettle = await agent.readStream({ session });
    const replayedSteeringParts: unknown[] = [];
    for await (const part of replayedAfterSettle.fullStream) {
      if (part.type === 'steering-message') replayedSteeringParts.push(part);
    }
    expect(replayedSteeringParts).toEqual([
      expect.objectContaining({
        type: 'steering-message',
        message: { role: 'user', content: 'two' },
        stepNumber: 1,
      }),
    ]);
    expect((await replayedAfterSettle.steps).map(step => step.text)).toEqual([
      'echo: one',
      'echo: two',
    ]);
  });

  test('runs a session in later calls', async () => {
    const { agent, session } = await setup();

    await agent.generate({ prompt: 'one', session });
    const result = await agent.generate({ prompt: 'two', session });

    expect(result.text).toBe('echo: two');
  });

  test('executes user tools through executeHostTool', async () => {
    const tools = {
      weather: tool({
        inputSchema: z.object({ city: z.string() }),
        execute: async ({ city }: { city: string }) => ({
          city,
          temperature: 20,
        }),
      }),
    };
    const harness = createFakeHarness({
      modelParts: [
        {
          type: 'tool-call',
          toolCallId: 'call-1',
          toolName: 'weather',
          input: '{"city":"Berlin"}',
        },
      ],
      afterModel: async ({ context }) => {
        await context.executeHostTool({
          toolCallId: 'call-1',
          toolName: 'weather',
          input: { city: 'Berlin' },
        });
      },
    });
    const { agent, session } = await setup({ harness, tools });

    const result = await agent.generate({ prompt: 'weather?', session });

    expect(result.toolCalls).toMatchObject([
      { toolCallId: 'call-1', toolName: 'weather', input: { city: 'Berlin' } },
    ]);
    expect(result.toolResults).toMatchObject([
      {
        toolCallId: 'call-1',
        toolName: 'weather',
        output: { city: 'Berlin', temperature: 20 },
      },
    ]);
  });

  test('scopes experimental_sandbox in executeHostTool to the session workDir', async () => {
    const writeTextFile = vi.fn(async () => {});
    const run = vi.fn(async () => ({ exitCode: 0, stdout: '', stderr: '' }));
    const mockSandbox: SandboxSession & { defaultWorkingDirectory: string } = {
      description: 'test sandbox',
      defaultWorkingDirectory: '/workspace',
      readFile: async () => null,
      readBinaryFile: async () => null,
      readTextFile: async () => null,
      writeFile: async () => {},
      writeBinaryFile: async () => {},
      writeTextFile,
      stat: async () => null,
      listDirectory: async () => null,
      deleteFile: async () => false,
      spawn: async () => ({
        stdout: new ReadableStream<Uint8Array>(),
        stderr: new ReadableStream<Uint8Array>(),
        stdin: new WritableStream<Uint8Array>(),
        wait: async () => ({ exitCode: 0 }),
        kill: async () => {},
      }),
      run,
    };
    const tools = {
      addNote: tool({
        inputSchema: z.object({ content: z.string() }),
        execute: async ({ content }, { experimental_sandbox }) => {
          await experimental_sandbox!.writeTextFile({
            path: 'NOTE.md',
            content,
          });
          await experimental_sandbox!.run({ command: 'ls' });
          return { ok: true };
        },
      }),
    };
    const customHarness = createFakeHarness({
      modelParts: [
        {
          type: 'tool-call',
          toolCallId: 'call-1',
          toolName: 'addNote',
          input: '{"content":"hello"}',
        },
      ],
      afterModel: async ({ context }) => {
        await context.executeHostTool({
          toolCallId: 'call-1',
          toolName: 'addNote',
          input: { content: 'hello' },
        });
        const { session: driveSandbox } = await context.sandbox();
        await driveSandbox.writeTextFile({ path: 'DRIVE.md', content: 'ok' });
      },
    });
    const agent = new HarnessAgent({
      harness: customHarness,
      tools,
      sandboxConfig: { workDir: 'project' },
      getSandboxSession: async () => mockSandbox,
    });
    const session = await agent.createSession({ sandboxId: 'sb-1' });

    await agent.generate({ prompt: 'add a note', session });

    expect(writeTextFile).toHaveBeenCalledWith({
      path: '/workspace/project/NOTE.md',
      content: 'hello',
    });
    expect(writeTextFile).toHaveBeenCalledWith({
      path: '/workspace/project/DRIVE.md',
      content: 'ok',
    });
    expect(run).toHaveBeenCalledWith(
      expect.objectContaining({
        command: 'ls',
        workingDirectory: '/workspace/project',
      }),
    );
  });

  test('hands the adapter a scoped network sandbox and user code its restricted view', async () => {
    const run = vi.fn(async ({ command }: { command: string }) => ({
      exitCode: command === 'test -e "$SANDBOX_PATH"' ? 1 : 0,
      stdout: command.includes('$HOME') ? '/home/u' : '',
      stderr: '',
    }));
    const writeTextFile = vi.fn(async () => {});
    const restricted = { ...createMockSandboxSession(), run, writeTextFile };
    const networkSandbox: HarnessV2NetworkSandboxSession = {
      ...createMockSandboxSession(),
      run,
      id: 'sb-1',
      defaultWorkingDirectory: '/workspace',
      ports: [],
      getPortEndpoint: async () => ({ url: 'https://sandbox.test' }),
      getPortUrl: async () => 'https://sandbox.test',
      stop: async () => {},
      destroy: async () => {},
      addRequestTransformations: async () => {},
      restricted: () => restricted,
    };
    const received: Array<{ name: string; session: SandboxSession }> = [];
    const tools = {
      addNote: tool({
        inputSchema: z.object({}),
        execute: async (_input, { experimental_sandbox }) => {
          received.push({ name: 'tool', session: experimental_sandbox! });
          await experimental_sandbox!.writeTextFile({
            path: 'NOTE.md',
            content: 'hello',
          });
          return { ok: true };
        },
      }),
    };
    const agent = new HarnessAgent({
      harness: createFakeHarness({
        modelParts: [
          {
            type: 'tool-call',
            toolCallId: 'call-1',
            toolName: 'addNote',
            input: '{}',
          },
        ],
        afterModel: async ({ context }) => {
          const { session } = await context.sandbox();
          received.push({ name: 'adapter', session });
          await context.executeHostTool({
            toolCallId: 'call-1',
            toolName: 'addNote',
            input: {},
          });
        },
      }),
      tools,
      getSandboxSession: async () => networkSandbox,
      sandboxConfig: {
        workDir: 'project',
        bootstrapHash: 'v1',
        onBootstrap: async ({ session }) => {
          received.push({ name: 'onBootstrap', session });
        },
        onSession: async ({ session }) => {
          received.push({ name: 'onSession', session });
        },
      },
    });

    const template = await agent.getSandboxTemplate();
    await template!.prepare({ session: networkSandbox });
    const session = await agent.createSession({ sandboxId: 'sb-1' });
    await agent.generate({ prompt: 'add a note', session });

    expect(
      received.map(
        ({ name, session }) =>
          `${name}: ${
            [
              'restricted',
              'stop',
              'destroy',
              'addRequestTransformations',
              'defaultWorkingDirectory',
            ]
              .filter(member => Object.hasOwn(session, member))
              .join(', ') || 'plain'
          }`,
      ),
    ).toMatchInlineSnapshot(`
      [
        "onBootstrap: plain",
        "onBootstrap: plain",
        "onSession: plain",
        "adapter: restricted, stop, destroy, addRequestTransformations, defaultWorkingDirectory",
        "tool: plain",
      ]
    `);
    expect(writeTextFile).toHaveBeenCalledWith({
      path: '/workspace/project/NOTE.md',
      content: 'hello',
    });
  });

  test('refuses a host tool that requires approval after construction', async () => {
    const execute = vi.fn(async () => 'sunny');
    const tools = {
      weather: tool({
        inputSchema: z.object({ city: z.string() }),
        execute,
      }),
    } as ToolSet;
    const harness = createFakeHarness({
      modelParts: [
        {
          type: 'tool-call',
          toolCallId: 'call-1',
          toolName: 'weather',
          input: '{"city":"Berlin"}',
        },
      ],
      afterModel: async ({ context }) => {
        await context.executeHostTool({
          toolCallId: 'call-1',
          toolName: 'weather',
          input: { city: 'Berlin' },
        });
      },
    });
    const { agent, session } = await setup({ harness, tools });

    // The agent was built without approval requirements, so this tool set
    // changed afterwards and must be refused instead of run without consent.
    (tools.weather as { needsApproval?: boolean }).needsApproval = true;

    const result = await agent.stream({ prompt: 'weather?', session });
    const parts: Array<{ type: string }> = [];
    for await (const part of result.fullStream) parts.push(part);

    expect(execute).not.toHaveBeenCalled();
    expect(parts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: 'tool-error',
          toolCallId: 'call-1',
          toolName: 'weather',
          error: expect.stringContaining("remove it from tool 'weather'"),
        }),
      ]),
    );
  });

  test('keeps a session replayable when a tool result has prototype-sensitive keys', async () => {
    /*
     * A host tool can return JSON from an untrusted source, e.g.
     * `await (await fetch(url)).json()`, which may contain these valid own
     * keys. The durable log and stream must still replay afterwards.
     */
    const toolResult = JSON.parse(
      '{"__proto__":{"polluted":true},"constructor":{"prototype":{"polluted":true}},"value":"kept"}',
    );
    const tools = {
      fetchJson: tool({
        inputSchema: z.object({}),
        execute: async () => toolResult,
      }),
    };
    const createHarnessWithTool = () =>
      createFakeHarness({
        modelParts: [
          {
            type: 'tool-call',
            toolCallId: 'call-1',
            toolName: 'fetchJson',
            input: '{}',
          },
        ],
        afterModel: async ({ context }) => {
          await context.executeHostTool({
            toolCallId: 'call-1',
            toolName: 'fetchJson',
            input: {},
          });
        },
      });
    const world = new InMemoryWorld();
    const { agent, session } = await setup({
      harness: createHarnessWithTool(),
      world,
      tools,
    });

    const result = await agent.generate({ prompt: 'fetch', session });
    const output = result.toolResults[0]?.output;
    expect(Object.hasOwn(output as object, '__proto__')).toBe(true);
    expect((output as { value: string }).value).toBe('kept');

    // The stream of the turn decodes, including its stored tool result.
    const stored = await agent.readStream({ session });
    expect(await readPartTypes(stored.fullStream)).toContain('tool-result');

    /*
     * A new agent recreates the log from the World, as a restarted process
     * does, and replays the recorded tool result for a later turn.
     */
    const restarted = new HarnessAgent({
      harness: createHarnessWithTool(),
      world,
      getSandboxSession,
      tools,
    });
    const restored = await restarted.createSession({ runId: session.runId });
    await expect(
      createLog({ encryption, world, runId: session.runId }).refresh(),
    ).resolves.toBeUndefined();
    const replay = await restarted.generate({
      prompt: 'again',
      session: restored,
    });
    expect(replay.text).toBe('echo: again');
  });

  /**
   * Creates a resumable HarnessV2 adapter that starts an undelivered prompt or
   * continues an unfinished turn, invoking `afterModel` before finishing it.
   */
  function createResumableFakeHarness(options: {
    afterModel: (options: { context: HarnessV2DriveContext }) => Promise<void>;
  }): HarnessV2 {
    return {
      specificationVersion: 'harness-v2',
      harnessId: 'resumable-fake-v2',
      builtinTools: {},
      capabilities: defaultCapabilities,
      async drive({ context }) {
        const current = context.log.getCurrentTurn();
        const prompt =
          current != null && current.finish == null
            ? current.submissions[0]
            : context.log
                .getUndeliveredSubmissions()
                .find(event => event.data.type === 'prompt');
        if (prompt == null || prompt.data.type !== 'prompt') return;
        const { content } = prompt.data.message;
        const output = await context.effect({
          key: `model:${prompt.id}`,
          name: 'model',
          replay: 'safe',
          input: null,
          deliveredSubmissionIds: [prompt.id],
          fn: async ({ emit }) => {
            const text = `echo: ${typeof content === 'string' ? content : ''}`;
            emit({ type: 'text-start', id: 'text' });
            emit({ type: 'text-delta', id: 'text', delta: text });
            emit({ type: 'text-end', id: 'text' });
            return text;
          },
        });
        if (output.type !== 'result') return;
        await options.afterModel({ context });
        await context.finishStep({ stepNumber: 0, finishReason, usage });
        await context.finishTurn({ finishReason, totalUsage: usage });
      },
    };
  }

  test('leaves a started turn unfinished on a transient error so a later drive continues it', async () => {
    let attempts = 0;
    const harness = createResumableFakeHarness({
      afterModel: async () => {
        attempts++;
        if (attempts === 1) throw new Error('transient adapter failure');
      },
    });
    const { agent, session, world } = await setup({ harness });

    const result = await agent.stream({ prompt: 'hello', session });
    expect(await readPartTypes(result.fullStream)).toEqual([
      'start',
      'custom',
      'start-step',
      'text-start',
      'text-delta',
      'text-end',
      'error',
    ]);

    expect(
      (
        await readLogEvents({
          world,
          runId: session.runId,
          types: ['finish-turn', 'drive-error'],
        })
      ).map(event => event.type),
    ).toEqual(['drive-error']);

    await agent.drive({ session });
    const replayed = await agent.readStream({ session });
    expect(await replayed.text).toBe('echo: hello');
    expect(await replayed.finishReason).toBe('stop');
  });

  test.each([
    {
      label: 'caller error (HarnessCapabilityUnsupportedError)',
      createError: () =>
        new HarnessCapabilityUnsupportedError({ message: 'unsupported input' }),
    },
    {
      label: 'adapter contract error (HarnessAdapterContractError)',
      createError: () =>
        new HarnessAdapterContractError({ message: 'bad step order' }),
    },
    {
      label: 'environment error (ERR_MODULE_NOT_FOUND)',
      createError: () =>
        Object.assign(new Error('missing module'), {
          code: 'ERR_MODULE_NOT_FOUND',
        }),
    },
  ])(
    'immediately finishes a started turn with an error on a permanent $label',
    async ({ createError }) => {
      const harness = createResumableFakeHarness({
        afterModel: async () => {
          throw createError();
        },
      });
      const { agent, session } = await setup({ harness });

      const result = await agent.stream({ prompt: 'hello', session });
      expect(await readPartTypes(result.fullStream)).toEqual([
        'start',
        'custom',
        'start-step',
        'text-start',
        'text-delta',
        'text-end',
        'error',
        'custom',
        'finish',
      ]);

      await expect(
        agent.generate({ prompt: 'again', session }),
      ).rejects.toThrow(createError().message);
    },
  );

  test('finishes a started turn with an error after 8 consecutive transient drive errors', async () => {
    const harness = createResumableFakeHarness({
      afterModel: async () => {
        throw new Error('keeps failing');
      },
    });
    const { agent, session, world } = await setup({ harness });

    await expect(agent.generate({ prompt: 'hello', session })).rejects.toThrow(
      'keeps failing',
    );
    for (let i = 0; i < 6; i++) {
      await expect(agent.drive({ session })).rejects.toThrow('keeps failing');
    }
    expect(
      await readLogEvents({
        world,
        runId: session.runId,
        types: ['finish-turn'],
      }),
    ).toEqual([]);

    await expect(agent.drive({ session })).resolves.toBe('ran');
    const finishes = await readLogEvents({
      world,
      runId: session.runId,
      types: ['finish-turn'],
    });
    expect(finishes).toHaveLength(1);
    expect(
      finishes[0]?.type === 'finish-turn' && finishes[0].data.finishReason,
    ).toEqual({
      unified: 'error',
      raw: undefined,
    });
  });

  test('resets the consecutive drive error cap when the turn makes progress', async () => {
    let shouldFail = true;
    let runExtraEffect = false;
    const harness = createResumableFakeHarness({
      afterModel: async ({ context }) => {
        if (runExtraEffect) {
          await context.effect({
            key: 'progress-step',
            name: 'progress',
            replay: 'safe',
            input: null,
            fn: async () => 'ok',
          });
        }
        if (shouldFail) throw new Error('keeps failing');
      },
    });
    const { agent, session, world } = await setup({ harness });

    await expect(agent.generate({ prompt: 'hello', session })).rejects.toThrow(
      'keeps failing',
    );
    for (let i = 0; i < 6; i++) {
      await expect(agent.drive({ session })).rejects.toThrow('keeps failing');
    }

    runExtraEffect = true;
    await expect(agent.drive({ session })).rejects.toThrow('keeps failing');
    expect(
      await readLogEvents({
        world,
        runId: session.runId,
        types: ['finish-turn'],
      }),
    ).toEqual([]);

    shouldFail = false;
    await agent.drive({ session });
    const replayed = await agent.readStream({ session });
    expect(await replayed.finishReason).toBe('stop');
  });

  test('durable direct drive schedules a retry queue job on a transient error, while a queue drive rejects', async () => {
    const inner = new InMemoryWorld();
    const queueSpy = vi.fn(async () => ({ messageId: 'msg_retry' }));
    const world = new Proxy(inner, {
      // oxlint-disable-next-line ai-sdk/require-object-parameter -- Proxy handler signature.
      get(target, key, receiver) {
        if (key === Symbol.for('@ai-sdk/harness//in-memory-world')) {
          return;
        }
        if (key === 'queue') return queueSpy;
        if (key === 'registerHandler') return vi.fn();
        if (key === 'registerRoute') return vi.fn();
        if (key === 'start') return vi.fn(async () => {});
        return Reflect.get(target, key, receiver);
      },
    }) as never as World;
    let failMode: 'transient' | 'permanent' = 'transient';
    const harness = createResumableFakeHarness({
      afterModel: async () => {
        if (failMode === 'permanent') {
          throw new HarnessCapabilityUnsupportedError({
            message: 'permanent failure',
          });
        }
        throw new Error('transient failure');
      },
    });
    const agent = new HarnessAgent({
      id: `retry-agent-${Math.random().toString(36).slice(2)}`,
      harness,
      world,
      getSandboxSession,
    });
    const session = await agent.createSession({
      sandboxId: 'sandbox-retry',
    });

    await expect(agent.generate({ prompt: 'hello', session })).rejects.toThrow(
      'transient failure',
    );
    expect(queueSpy).toHaveBeenCalledWith(
      expect.stringContaining('retry-agent-'),
      { runId: session.runId },
      { delaySeconds: 5 },
    );

    queueSpy.mockClear();
    await expect(agent.drive({ session, queueJobId: 'msg_1' })).rejects.toThrow(
      'transient failure',
    );
    expect(queueSpy).not.toHaveBeenCalled();

    failMode = 'permanent';
    await expect(agent.drive({ session, queueJobId: 'msg_1' })).resolves.toBe(
      'ran',
    );
    expect(
      await readLogEvents({
        world,
        runId: session.runId,
        types: ['finish-turn'],
      }),
    ).toHaveLength(1);
  });

  test('reports the exact adapter error when the adapter throws before the turn started', async () => {
    const error = new Error('adapter failed early');
    const harness = createFakeHarness({
      beforeModel: async () => {
        throw error;
      },
    });

    const generating = await setup({ harness });
    await expect(
      generating.agent.generate({
        prompt: 'hello',
        session: generating.session,
      }),
    ).rejects.toBe(error);

    const streaming = await setup({ harness });
    const result = await streaming.agent.stream({
      prompt: 'hello',
      session: streaming.session,
    });
    const errors: unknown[] = [];
    for await (const part of result.fullStream) {
      if (part.type === 'error') errors.push(part.error);
    }
    expect(errors).toEqual([error]);
    expect(errors[0]).toBe(error);
  });

  test('ends the result without a finish part when the drive yields', async () => {
    const world = new InMemoryWorld();
    (
      world as { getRuntimeDeadline: () => Promise<Date | undefined> }
    ).getRuntimeDeadline = async () => new Date(Date.now() + 15_200);
    const harness = createFakeHarness({
      afterModel: async ({ context }) => {
        await new Promise(resolve =>
          context.yieldAbortSignal.addEventListener('abort', resolve, {
            once: true,
          }),
        );
        const output = await context.effect({
          key: 'after-yield',
          name: 'tool',
          replay: 'safe',
          input: null,
          fn: async () => 'unexpected',
        });
        expect(output).toEqual({ type: 'interrupted', retryable: true });
        return 'stop';
      },
    });
    const { agent, session } = await setup({ harness, world });

    const result = await agent.stream({ prompt: 'hello', session });

    expect(await readPartTypes(result.fullStream)).toEqual([
      'start',
      'custom',
      'start-step',
      'text-start',
      'text-delta',
      'text-end',
    ]);
  });

  test('ends only the call when its abort signal fires', async () => {
    const release = new DelayedPromise<void>();
    const harness = createFakeHarness({
      afterModel: () => release.promise,
    });
    const { world, agent, session } = await setup({ harness });
    const abortController = new AbortController();

    const result = await agent.stream({
      prompt: 'hello',
      session,
      abortSignal: abortController.signal,
    });
    const types: string[] = [];
    for await (const part of result.fullStream) {
      types.push(part.type);
      if (part.type === 'text-end') abortController.abort();
    }

    expect(types.at(-1)).toBe('abort');
    expect(types).not.toContain('finish');
    release.resolve();
    await vi.waitFor(async () => {
      const events = await readLogEvents({
        world,
        runId: session.runId,
        types: ['finish-turn'],
      });
      expect(events).toHaveLength(1);
    });
  });

  test('closes immediately without cancelling the background drive when abortSignal is already aborted before openStream', async () => {
    const release = new DelayedPromise<void>();
    const harness = createFakeHarness({
      afterModel: () => release.promise,
    });
    const { world, agent, session } = await setup({ harness });
    const abortController = new AbortController();
    abortController.abort();

    const result = await agent.stream({
      prompt: 'hello',
      session,
      abortSignal: abortController.signal,
    });
    const types: string[] = [];
    for await (const part of result.fullStream) {
      types.push(part.type);
    }

    expect(types).toEqual(['start', 'abort']);
    release.resolve();
    await vi.waitFor(async () => {
      const events = await readLogEvents({
        world,
        runId: session.runId,
        types: ['finish-turn'],
      });
      expect(events).toHaveLength(1);
    });
  });

  test('records an approved built-in tool call that never ended as interrupted', async () => {
    const harness = createFakeHarness({
      builtinTools: {
        Bash: {
          type: 'harness-builtin',
          inputSchema: z.object({ command: z.string() }),
        },
      },
      afterModel: async ({ context }) => {
        const gate = await context.gateBuiltinTool({
          toolCallId: 'call-1',
          toolName: 'Bash',
          input: { command: 'ls' },
        });
        expect(gate.type).toBe('approved');
      },
    });
    const { world, agent, session } = await setup({ harness });

    await agent.generate({ prompt: 'hello', session });

    await vi.waitFor(async () => {
      const events = await readLogEvents({
        world,
        runId: session.runId,
        types: ['effect-end'],
      });
      expect(
        events.flatMap(event =>
          event.type === 'effect-end' ? [event.data.output] : [],
        ),
      ).toContainEqual(expect.objectContaining({ type: 'interrupted' }));
    });
  });

  test('rejects unsupported call options', async () => {
    const { agent, session } = await setup();

    await expect(
      agent.generate({ prompt: 'hello', session, temperature: 1 } as never),
    ).rejects.toThrow('call option `temperature` is not supported');
  });

  test('ignores unsupported call options whose value is undefined', async () => {
    const { agent, session } = await setup();

    await expect(
      agent.generate({
        prompt: 'hello',
        session,
        experimental_sandbox: undefined,
      }),
    ).resolves.toBeDefined();
  });
});

describe('HarnessAgent crash recovery', () => {
  /**
   * Creates a HarnessV2 adapter that runs the prompt of the unfinished current
   * turn, or else the first undelivered prompt, as a turn: one replay-safe
   * model effect, whose callback is `model`, delivers the prompt, then the
   * turn finishes with one step.
   */
  function createRecoverableHarness(options: {
    model: (options: {
      emit: (part: HarnessV2StreamPart) => void;
    }) => Promise<string>;
  }): HarnessV2 {
    return {
      specificationVersion: 'harness-v2',
      harnessId: 'fake-v2',
      builtinTools: {},
      capabilities: defaultCapabilities,
      async drive({ context }) {
        const turn = context.log.getCurrentTurn();
        const promptId =
          turn != null && turn.finish == null
            ? turn.submissions[0]?.id
            : context.log
                .getUndeliveredSubmissions()
                .find(submission => submission.data.type === 'prompt')?.id;
        if (promptId == null) return;
        const output = await context.effect({
          key: `model:${promptId}`,
          name: 'model',
          replay: 'safe',
          input: null,
          deliveredSubmissionIds: [promptId],
          fn: ({ emit }) => options.model({ emit }),
        });
        if (output.type !== 'result') return;
        await context.finishStep({ stepNumber: 0, finishReason, usage });
        await context.finishTurn({ finishReason, totalUsage: usage });
      },
    };
  }

  /**
   * Creates a harness whose first model call emits partial text and then
   * blocks until `release` resolves, and whose later calls emit `Recovered`.
   */
  function createBlockingHarness() {
    const started = new DelayedPromise<void>();
    const release = new DelayedPromise<string>();
    let calls = 0;
    const harness = createRecoverableHarness({
      model: async ({ emit }) => {
        calls++;
        if (calls === 1) {
          emit({ type: 'text-start', id: 'cut' });
          emit({ type: 'text-delta', id: 'cut', delta: 'Cut off' });
          started.resolve();
          return release.promise;
        }
        emit({ type: 'text-start', id: 'retry' });
        emit({ type: 'text-delta', id: 'retry', delta: 'Recovered' });
        emit({ type: 'text-end', id: 'retry' });
        return 'Recovered';
      },
    });
    return { harness, started, release };
  }

  /**
   * Copies the session's run into a new world, as seen by another process.
   */
  async function copyWorld(options: { world: InMemoryWorld; runId: string }) {
    const copy = new InMemoryWorld();
    await copy.seed({
      runId: options.runId,
      data: await options.world.export({ runId: options.runId }),
    });
    return copy;
  }

  test('recovers a turn whose drive recorded its crash in a later drive', async () => {
    const { harness, started, release } = createBlockingHarness();
    const kill = vi.spyOn(process, 'kill').mockImplementation(() => true);
    try {
      const world = new InMemoryWorld();
      const agent = new HarnessAgent({ harness, world, getSandboxSession });
      const session = await agent.createSession({ sandboxId: 'sandbox-id' });
      await agent.stream({ prompt: 'hello', session });
      await started.promise;

      await agent.experimental_crash({ session, recordCrash: true });
      await vi.waitFor(() =>
        expect(kill).toHaveBeenCalledWith(process.pid, 'SIGKILL'),
      );

      const recoveryWorld = await copyWorld({ world, runId: session.runId });
      const recoveryAgent = new HarnessAgent({
        harness,
        world: recoveryWorld,
        getSandboxSession,
      });
      const restored = await recoveryAgent.createSession({
        runId: session.runId,
      });
      const reading = await recoveryAgent.readStream({ session: restored });
      await recoveryAgent.drive({ session: restored });

      expect(await reading.text).toBe('Recovered');
      const events = await readLogEvents({
        world: recoveryWorld,
        runId: session.runId,
        types: ['drive-crash', 'effect-end', 'finish-turn'],
      });
      expect(events.map(event => event.type)).toEqual([
        'drive-crash',
        'effect-end',
        'effect-end',
        'finish-turn',
      ]);
      expect(events[1].data).toMatchObject({
        output: { type: 'interrupted', retryable: true },
      });

      const finished = await recoveryAgent.readStream({ session: restored });
      const chunks: string[] = [];
      for await (const chunk of finished.toUIMessageStream()) {
        chunks.push(
          chunk.type === 'text-delta'
            ? `text-delta:${chunk.delta}`
            : chunk.type,
        );
      }
      expect(chunks).toEqual([
        'start',
        'custom',
        'start-step',
        'text-start',
        'text-delta:Cut off',
        'reset-step',
        'text-start',
        'text-delta:Recovered',
        'text-end',
        'finish-step',
        'custom',
        'finish',
      ]);
    } finally {
      release.resolve('late');
      kill.mockRestore();
    }
  });

  test('recovers a turn whose drive crashed without a record under a redelivery of its queue job', async () => {
    const { harness, started, release } = createBlockingHarness();
    const kill = vi.spyOn(process, 'kill').mockImplementation(() => true);
    try {
      const world = new InMemoryWorld();
      const agent = new HarnessAgent({ harness, world, getSandboxSession });
      const session = await agent.createSession({ sandboxId: 'sandbox-id' });
      await createLog({ encryption, world, runId: session.runId }).append({
        type: 'submission',
        id: 'prompt',
        data: {
          type: 'prompt',
          message: { content: 'hello' },
          settings: { skills: [], activeTools: [] },
        },
      });
      void agent.drive({ session, queueJobId: 'message' });
      await started.promise;

      await agent.experimental_crash({ session });
      await vi.waitFor(() =>
        expect(kill).toHaveBeenCalledWith(process.pid, 'SIGKILL'),
      );

      const recoveryWorld = await copyWorld({ world, runId: session.runId });
      const recoveryAgent = new HarnessAgent({
        harness,
        world: recoveryWorld,
        getSandboxSession,
      });
      const restored = await recoveryAgent.createSession({
        runId: session.runId,
      });
      const readEvents = (types?: HarnessAgentLogEvent['type'][]) =>
        readLogEvents({ world: recoveryWorld, runId: session.runId, types });
      const before = await readEvents();

      await recoveryAgent.drive({
        session: restored,
        queueJobId: 'other-message',
      });
      expect(await readEvents()).toEqual(before);

      const reading = await recoveryAgent.readStream({ session: restored });
      await recoveryAgent.drive({
        session: restored,
        queueJobId: 'message',
      });

      expect(await reading.text).toBe('Recovered');
      const events = await readEvents([
        'drive-start',
        'drive-crash',
        'effect-end',
        'finish-turn',
      ]);
      expect(events.map(event => event.type)).toEqual([
        'drive-start',
        'drive-start',
        'effect-end',
        'effect-end',
        'finish-turn',
      ]);
      expect(events[0].data).toMatchObject({ queueJobId: 'message' });
      expect(events[2].data).toMatchObject({
        output: { type: 'interrupted', retryable: true },
      });
    } finally {
      release.resolve('late');
      kill.mockRestore();
    }
  });

  test('leaves the session unchanged while the drive of unfinished attempts is not provably gone', async () => {
    const { harness, started, release } = createBlockingHarness();
    try {
      const world = new InMemoryWorld();
      const agent = new HarnessAgent({ harness, world, getSandboxSession });
      const session = await agent.createSession({ sandboxId: 'sandbox-id' });
      await agent.stream({ prompt: 'hello', session });
      await started.promise;

      const otherWorld = await copyWorld({ world, runId: session.runId });
      const otherAgent = new HarnessAgent({
        harness,
        world: otherWorld,
        getSandboxSession,
      });
      const restored = await otherAgent.createSession({ runId: session.runId });
      const before = await readLogEvents({
        world: otherWorld,
        runId: session.runId,
      });

      await otherAgent.drive({ session: restored });

      expect(
        await readLogEvents({ world: otherWorld, runId: session.runId }),
      ).toEqual(before);
    } finally {
      release.resolve('late');
    }
  });

  test('does nothing when a drive of the session runs in this process', async () => {
    const { harness, started, release } = createBlockingHarness();
    const world = new InMemoryWorld();
    const agent = new HarnessAgent({ harness, world, getSandboxSession });
    const session = await agent.createSession({ sandboxId: 'sandbox-id' });
    await agent.stream({ prompt: 'hello', session });
    await started.promise;

    await agent.drive({ session });

    const events = await readLogEvents({
      world,
      runId: session.runId,
      types: ['drive-start'],
    });
    expect(events).toHaveLength(1);
    release.resolve('done');
  });

  test('starts the turn of a prompt that has not started one', async () => {
    const harness = createRecoverableHarness({ model: async () => 'done' });
    const world = new InMemoryWorld();
    const agent = new HarnessAgent({ harness, world, getSandboxSession });
    const session = await agent.createSession({ sandboxId: 'sandbox-id' });
    const log = createLog({ encryption, world, runId: session.runId });
    await log.append({
      type: 'submission',
      id: 'prompt',
      data: {
        type: 'prompt',
        message: { content: 'hello' },
        settings: { skills: [], activeTools: [] },
      },
    });

    await agent.drive({ session });

    const turnStarts = await readLogEvents({
      world,
      runId: session.runId,
      types: ['turn-start'],
    });
    const finishTurns = await readLogEvents({
      world,
      runId: session.runId,
      types: ['finish-turn'],
    });
    expect(turnStarts).toHaveLength(1);
    const turnId =
      turnStarts[0].type === 'turn-start' ? turnStarts[0].data.turnId : '';
    expect(
      turnStarts[0].type === 'turn-start' && turnStarts[0].data.submissionIds,
    ).toEqual(['prompt']);
    expect(
      finishTurns.map(
        event => event.type === 'finish-turn' && event.data.turnId,
      ),
    ).toEqual([turnId]);
  });

  test('drives nothing without a turn or a prompt to run', async () => {
    const world = new InMemoryWorld();
    const agent = new HarnessAgent({
      harness: fakeHarness,
      world,
      getSandboxSession,
    });
    const session = await agent.createSession({ sandboxId: 'sandbox-id' });

    await agent.drive({ session });

    expect(await readLogEvents({ world, runId: session.runId })).toEqual([]);
  });

  test('reads a finished latest turn from the stream', async () => {
    const world = new InMemoryWorld();
    const agent = new HarnessAgent({
      harness: fakeHarness,
      world,
      getSandboxSession,
    });
    const session = await agent.createSession({ sandboxId: 'sandbox-id' });
    await agent.generate({ prompt: 'first', session });
    await agent.generate({ prompt: 'second', session });

    const result = await agent.readStream({ session });

    expect(await result.text).toBe('echo: second');
  });

  test('rejects reading a session without a turn', async () => {
    const world = new InMemoryWorld();
    const agent = new HarnessAgent({
      harness: fakeHarness,
      world,
      getSandboxSession,
    });
    const session = await agent.createSession({ sandboxId: 'sandbox-id' });

    await expect(agent.readStream({ session })).rejects.toThrow(
      'the session has no turn',
    );
  });

  test('rejects a crash without a current drive', async () => {
    const world = new InMemoryWorld();
    const agent = new HarnessAgent({
      harness: fakeHarness,
      world,
      getSandboxSession,
    });
    const session = await agent.createSession({ sandboxId: 'sandbox-id' });

    await expect(agent.experimental_crash({ session })).rejects.toThrow(
      'there is no current drive to crash',
    );
    await agent.generate({ prompt: 'hello', session });
    await expect(agent.experimental_crash({ session })).rejects.toThrow(
      'there is no current drive to crash',
    );
    expect(
      await readLogEvents({
        world,
        runId: session.runId,
        types: ['crash-request'],
      }),
    ).toEqual([]);
  });

  test('rejects a crash once the current drive recorded a crash', async () => {
    const { harness, started, release } = createBlockingHarness();
    const kill = vi.spyOn(process, 'kill').mockImplementation(() => true);
    try {
      const world = new InMemoryWorld();
      const agent = new HarnessAgent({ harness, world, getSandboxSession });
      const session = await agent.createSession({ sandboxId: 'sandbox-id' });
      await agent.stream({ prompt: 'hello', session });
      await started.promise;
      await agent.experimental_crash({ session, recordCrash: true });
      await vi.waitFor(() => expect(kill).toHaveBeenCalled());

      await expect(agent.experimental_crash({ session })).rejects.toThrow(
        'there is no current drive to crash',
      );
      const events = await readLogEvents({
        world,
        runId: session.runId,
        types: ['crash-request', 'drive-crash'],
      });
      expect(events.map(event => event.type)).toEqual([
        'crash-request',
        'drive-crash',
      ]);
    } finally {
      release.resolve('late');
      kill.mockRestore();
    }
  });

  test('accepts another crash request while the current drive recorded no crash', async () => {
    const { harness, started, release } = createBlockingHarness();
    const kill = vi.spyOn(process, 'kill').mockImplementation(() => true);
    try {
      const world = new InMemoryWorld();
      const agent = new HarnessAgent({ harness, world, getSandboxSession });
      const session = await agent.createSession({ sandboxId: 'sandbox-id' });
      await agent.stream({ prompt: 'hello', session });
      await started.promise;
      await agent.experimental_crash({ session });
      await vi.waitFor(() => expect(kill).toHaveBeenCalled());

      await agent.experimental_crash({ session });

      const events = await readLogEvents({
        world,
        runId: session.runId,
        types: ['crash-request', 'drive-crash'],
      });
      expect(events.map(event => event.type)).toEqual([
        'crash-request',
        'crash-request',
      ]);
    } finally {
      release.resolve('late');
      kill.mockRestore();
    }
  });
});

describe('HarnessAgent durability', () => {
  /**
   * Creates a World that is not an `InMemoryWorld` (so that an agent given
   * it is durable), backed by one, with spies for the queue methods.
   */
  function createDurableWorld(options: { deadline?: Date } = {}) {
    const inner = new InMemoryWorld();
    const overrides: Record<string | symbol, unknown> = {
      queue: vi.fn(async () => ({ messageId: 'msg_backstop' })),
      registerHandler: vi.fn(),
      registerRoute: vi.fn(),
      start: vi.fn(async () => {}),
      getRuntimeDeadline: async () => options.deadline,
    };
    const world = new Proxy(inner, {
      // oxlint-disable-next-line ai-sdk/require-object-parameter -- Proxy handler signature.
      get(target, key, receiver) {
        if (key === Symbol.for('@ai-sdk/harness//in-memory-world')) {
          return;
        }
        if (Object.hasOwn(overrides, key)) return overrides[key];
        return Reflect.get(target, key, receiver);
      },
    }) as never as World;
    return {
      world,
      queue: overrides.queue as ReturnType<typeof vi.fn>,
      registerHandler: overrides.registerHandler as ReturnType<typeof vi.fn>,
      registerRoute: overrides.registerRoute as ReturnType<typeof vi.fn>,
      start: overrides.start as ReturnType<typeof vi.fn>,
    };
  }

  test('is not durable without a world or with an in-memory world', () => {
    expect(new HarnessAgent({ harness, getSandboxSession }).isDurable()).toBe(
      false,
    );
    expect(
      new HarnessAgent({
        harness,
        world: new InMemoryWorld(),
        getSandboxSession,
      }).isDurable(),
    ).toBe(false);
  });

  test('is durable with a world other than an in-memory world', () => {
    const { world } = createDurableWorld();
    const agent = new HarnessAgent({
      id: 'durable-agent',
      harness,
      world,
      getSandboxSession,
    });

    expect(agent.isDurable()).toBe(true);
    expect(agent.id).toBe('durable-agent');
  });

  test('requires an id for a durable agent', () => {
    const { world } = createDurableWorld();

    expect(
      () => new HarnessAgent({ harness, world, getSandboxSession } as never),
    ).toThrow('`id` is required with a durable `world`');
  });

  test.each(['with space', 'with/slash', 'with.dot', ''])(
    'rejects the id %j',
    id => {
      expect(
        () => new HarnessAgent({ id, harness, getSandboxSession }),
      ).toThrow('`id` must only contain letters, digits, `_` and `-`');
    },
  );

  test('rejects two durable agents with the same id in one tick', () => {
    const { world } = createDurableWorld();
    new HarnessAgent({ id: 'same-tick', harness, world, getSandboxSession });

    expect(
      () =>
        new HarnessAgent({
          id: 'same-tick',
          harness,
          world,
          getSandboxSession,
        }),
    ).toThrow('two durable HarnessAgents have the `id` `same-tick`');
  });

  test('connects the queue and starts the world once, on first use', async () => {
    const { world, registerHandler, registerRoute, start } =
      createDurableWorld();
    const agent = new HarnessAgent({
      id: 'connects-on-first-use',
      harness,
      world,
      getSandboxSession,
    });
    expect(start).not.toHaveBeenCalled();

    await agent.createSession({ sandboxId: 'sandbox-id' });
    await agent.createSession({ sandboxId: 'sandbox-id' });

    expect(registerHandler).toHaveBeenCalledTimes(1);
    expect(registerHandler).toHaveBeenCalledWith(
      '__harnessagent_wkf_workflow_',
      expect.any(Function),
    );
    expect(registerRoute).not.toHaveBeenCalled();
    expect(start).toHaveBeenCalledTimes(1);
  });

  test('records the agent on the runs of a durable agent', async () => {
    const { world } = createDurableWorld();
    const agent = new HarnessAgent({
      id: 'records-the-agent',
      harness,
      world,
      getSandboxSession,
    });

    const session = await agent.createSession({ sandboxId: 'sandbox-id' });
    const run = await world.runs.get(session.runId);

    expect(run.workflowName).toBe(
      'workflow//@ai-sdk/harness//records-the-agent',
    );
    expect(run.executionContext).toEqual({ queueNamespace: 'harnessagent' });
    expect(
      JSON.parse(new TextDecoder().decode(run.input as Uint8Array)),
    ).toEqual({
      version: 1,
      harnessId: 'mock-v2',
      agentId: 'records-the-agent',
      sessionId: session.sessionId,
      sandboxId: 'sandbox-id',
    });
  });

  test('records no agent on the runs of an agent that is not durable', async () => {
    const world = new InMemoryWorld();
    const agent = new HarnessAgent({
      id: 'not-durable',
      harness,
      world,
      getSandboxSession,
    });

    const session = await agent.createSession({ sandboxId: 'sandbox-id' });
    const run = await world.runs.get(session.runId);

    expect(run.workflowName).toBe('workflow//@ai-sdk/harness//mock-v2');
    expect(run.executionContext).toBeUndefined();
    expect(
      JSON.parse(new TextDecoder().decode(run.input as Uint8Array)),
    ).not.toHaveProperty('agentId');
  });

  test('rejects a run of another agent', async () => {
    const { world } = createDurableWorld();
    const agent = new HarnessAgent({
      id: 'owner-agent',
      harness,
      world,
      getSandboxSession,
    });
    const other = new HarnessAgent({
      id: 'other-agent',
      harness,
      world,
      getSandboxSession,
    });
    const session = await agent.createSession({ sandboxId: 'sandbox-id' });

    await expect(other.createSession({ runId: session.runId })).rejects.toThrow(
      'holds a session of the agent `owner-agent`',
    );
  });

  test('sends a backstop before the drive of a turn', async () => {
    const deadline = new Date(Date.now() + 60 * 60 * 1000);
    const { world, queue } = createDurableWorld({ deadline });
    const agent = new HarnessAgent({
      id: 'backstop-turn',
      harness: fakeHarness,
      world,
      getSandboxSession,
    });
    const session = await agent.createSession({ sandboxId: 'sandbox-id' });

    const result = await agent.stream({ prompt: 'hello', session });
    expect(await result.text).toBe('echo: hello');

    expect(queue).toHaveBeenCalledTimes(1);
    const [queueName, payload, queueOptions] = queue.mock.calls[0];
    expect(queueName).toBe(
      '__harnessagent_wkf_workflow_workflow//@ai-sdk/harness//backstop-turn',
    );
    expect(payload).toEqual({ runId: session.runId });
    expect(queueOptions.delaySeconds).toBeGreaterThan(60 * 60);
    expect(queueOptions.delaySeconds).toBeLessThanOrEqual(60 * 60 + 5);
  });

  test('sends a backstop before a drive with pending work, and skips backstops on idle sessions', async () => {
    const deadline = new Date(Date.now() + 60 * 60 * 1000);
    const { world, queue } = createDurableWorld({ deadline });
    const agent = new HarnessAgent({
      id: 'backstop-drive',
      harness: fakeHarness,
      world,
      getSandboxSession,
    });
    const session = await agent.createSession({ sandboxId: 'sandbox-id' });

    await agent.drive({ session, queueJobId: 'idle-job' });
    expect(queue).not.toHaveBeenCalled();

    await agent.prompt({ session, prompt: 'hello' });
    await agent.drive({ session, queueJobId: 'pending-job' });

    expect(queue).toHaveBeenCalledTimes(1);
    expect(queue.mock.calls[0][1]).toEqual({ runId: session.runId });

    await agent.drive({ session, queueJobId: 'after-finish-backstop' });
    expect(queue).toHaveBeenCalledTimes(1);
  });

  test('sends no backstop without a runtime deadline', async () => {
    const { world, queue } = createDurableWorld();
    const agent = new HarnessAgent({
      id: 'no-deadline',
      harness: fakeHarness,
      world,
      getSandboxSession,
    });
    const session = await agent.createSession({ sandboxId: 'sandbox-id' });

    const result = await agent.stream({ prompt: 'hello', session });
    await result.consumeStream();

    expect(queue).not.toHaveBeenCalled();
  });
});

describe('HarnessAgent cancel', () => {
  const cancelled = { unified: 'cancelled' as const, raw: undefined };

  /**
   * Creates a session whose log holds a prompt and the start of its turn,
   * i.e. a running turn without a drive.
   */
  async function setupRunningTurn() {
    const world = new InMemoryWorld();
    const agent = new HarnessAgent({ harness, world, getSandboxSession });
    const session = await agent.createSession({ sandboxId: 'sandbox-id' });
    const log = createLog({ encryption, world, runId: session.runId });
    await log.append({
      type: 'submission',
      id: 'p1',
      data: {
        type: 'prompt',
        message: { content: 'hello' },
        settings: { skills: [], activeTools: [] },
      },
    });
    await log.append({
      type: 'turn-start',
      id: 'turn-start:p1',
      data: { turnId: 'p1', submissionIds: ['p1'] },
    });
    return { world, agent, session, log };
  }

  test('rejects without writing when the session has no running turn', async () => {
    const world = new InMemoryWorld();
    const agent = new HarnessAgent({ harness, world, getSandboxSession });
    const session = await agent.createSession({ sandboxId: 'sandbox-id' });

    await expect(agent.cancel({ session })).rejects.toThrow(
      'HarnessAgent.cancel: the session has no running turn.',
    );

    const running = await setupRunningTurn();
    await running.log.append({
      type: 'finish-turn',
      id: 'finish-turn:p1',
      data: { turnId: 'p1', finishReason, totalUsage: usage },
    });
    await expect(
      running.agent.cancel({ session: running.session }),
    ).rejects.toThrow('HarnessAgent.cancel: the session has no running turn.');
    expect(
      (
        await readLogEvents({
          world: running.world,
          runId: running.session.runId,
          types: ['submission'],
        })
      ).map(event => event.id),
    ).toEqual(['p1']);
  });

  test('appends one cancel submission while a cancel is waiting and returns its submission ID', async () => {
    const { world, agent, session } = await setupRunningTurn();

    const first = await agent.cancel({ session });
    const second = await agent.cancel({ session });

    const submissions = await readLogEvents({
      world,
      runId: session.runId,
      types: ['submission'],
    });
    expect(submissions.map(event => event.data)).toEqual([
      expect.objectContaining({ type: 'prompt' }),
      { type: 'cancel' },
    ]);
    expect(first).toEqual({ submissionId: submissions[1].id });
    expect(second).toEqual(first);
  });

  test('ends the turn with the finish reason the adapter reports for the cancel', async () => {
    const started = new DelayedPromise<void>();
    const cancelHarness: HarnessV2 = {
      specificationVersion: 'harness-v2',
      harnessId: 'fake-v2',
      builtinTools: {},
      capabilities: defaultCapabilities,
      async drive({ context }) {
        const prompt = context.log
          .getUndeliveredSubmissions()
          .find(submission => submission.data.type === 'prompt');
        if (prompt == null) return;
        const hasCancel = () =>
          context.log
            .getUndeliveredSubmissions()
            .some(submission => submission.data.type === 'cancel');
        await context.effect({
          key: 'model:0',
          name: 'model',
          replay: 'safe',
          input: null,
          deliveredSubmissionIds: [prompt.id],
          fn: async ({ emit }) => {
            emit({ type: 'text-start', id: 'text' });
            emit({ type: 'text-delta', id: 'text', delta: 'Partial' });
            const cancelSeen = new DelayedPromise<void>();
            const stopListening = context.log.onAppend(() => {
              if (hasCancel()) cancelSeen.resolve();
            });
            started.resolve();
            try {
              await cancelSeen.promise;
            } finally {
              stopListening();
            }
            throw new HarnessCancellationError();
          },
        });
        await context.finishStep({
          stepNumber: 0,
          finishReason: cancelled,
          usage,
        });
        await context.finishTurn({
          finishReason: cancelled,
          totalUsage: usage,
        });
      },
    };
    const world = new InMemoryWorld();
    const agent = new HarnessAgent({
      harness: cancelHarness,
      world,
      getSandboxSession,
    });
    const session = await agent.createSession({ sandboxId: 'sandbox-id' });

    const result = await agent.stream({ prompt: 'hello', session });
    await started.promise;
    await agent.cancel({ session });

    expect(await result.text).toBe('Partial');
    expect(await result.finishReason).toBe('other');
    expect(await result.rawFinishReason).toBe('cancelled');
    const log = createLog({ encryption, world, runId: session.runId });
    await log.refresh();
    expect(log.getUndeliveredSubmissions()).toEqual([]);
    expect(log.getEffect({ key: 'model:0' })?.end?.data.output).toEqual({
      type: 'interrupted',
      retryable: true,
    });
  });
});

describe('HarnessAgent storage encryption', () => {
  const secret = 'encrypted-storage-sentinel';
  const rawKey = new Uint8Array(32).fill(7);
  const finishReason = { unified: 'stop' as const, raw: 'stop' };
  const usage = {
    inputTokens: {
      total: 1,
      noCache: 1,
      cacheRead: undefined,
      cacheWrite: undefined,
    },
    outputTokens: { total: 1, text: 1, reasoning: undefined },
  };

  function setup(options: { pauseAfterTool?: boolean } = {}) {
    const inner = new InMemoryWorld({ deploymentId: 'original' });
    const world: World = inner;
    const resolveKey = vi.fn(async () => rawKey);
    world.getEncryptionKeyForRun = resolveKey;
    const execute = vi.fn(async () => ({ value: secret }));
    const harness: HarnessV2 = {
      specificationVersion: 'harness-v2',
      harnessId: 'encryption-test',
      builtinTools: {},
      capabilities: defaultCapabilities,
      async drive({ context }) {
        const finished = new Set(
          context.log
            .getTurns()
            .filter(turn => turn.finish != null)
            .flatMap(turn => turn.submissions.map(submission => submission.id)),
        );
        for (const prompt of context.log.getSubmissions()) {
          if (prompt.data.type !== 'prompt' || finished.has(prompt.id))
            continue;
          await context.effect({
            key: `model:${prompt.id}`,
            name: 'model',
            replay: 'safe',
            input: secret,
            deliveredSubmissionIds: [prompt.id],
            fn: async ({ emit }) => {
              emit({ type: 'text-start', id: prompt.id });
              emit({ type: 'text-delta', id: prompt.id, delta: secret });
              emit({ type: 'text-end', id: prompt.id });
              return secret;
            },
          });
          await context.executeHostTool({
            toolCallId: prompt.id,
            toolName: 'readSecret',
            input: {},
          });
          await context.log.append({
            type: 'harness:journal',
            id: `checkpoint:${prompt.id}`,
            data: { checkpoint: secret },
          });
          if (options.pauseAfterTool) return;
          await context.finishStep({ stepNumber: 0, finishReason, usage });
          await context.finishTurn({ finishReason, totalUsage: usage });
        }
      },
    };
    const settings = {
      harness,
      world,
      tools: { readSecret: tool({ inputSchema: z.object({}), execute }) },
      getSandboxSession,
    };
    return { inner, world, resolveKey, execute, settings };
  }

  test('encrypts cancel submissions without resolving the session key again', async () => {
    const { world, settings, resolveKey } = setup({ pauseAfterTool: true });
    const agent = new HarnessAgent({ ...settings, id: 'cancel-encrypted' });
    const session = await agent.createSession({ sandboxId: 'sandbox' });
    await (await agent.stream({ session, prompt: secret })).consumeStream();
    await agent.cancel({ session });
    expect(resolveKey).toHaveBeenCalledTimes(1);
    const encryption = await createStorageEncryption({
      world,
      runId: session.runId,
      deploymentId: 'original',
    });
    const log = createLog({ world, runId: session.runId, encryption });
    await log.refresh();
    expect(
      log.getUndeliveredSubmissions().map(submission => submission.data.type),
    ).toContain('cancel');
  });

  test('encrypts run input, log envelopes, and output while restoring and reading normally', async () => {
    const { inner, world, resolveKey, settings } = setup();
    const mcpServers = {
      remote: {
        url: 'https://mcp.example.com',
        headers: { authorization: secret },
      },
    };
    const agent = new HarnessAgent({
      ...settings,
      id: 'encrypted',
      mcpServers,
    });
    const session = await agent.createSession({
      sandboxId: secret,
      sessionId: secret,
    });
    expect((await agent.generate({ session, prompt: secret })).text).toBe(
      secret,
    );
    expect(resolveKey).toHaveBeenCalledExactlyOnceWith(session.runId, {
      deploymentId: 'original',
    });
    const run = await world.runs.get(session.runId);
    expect(new TextDecoder().decode(run.input as Uint8Array)).not.toContain(
      secret,
    );
    const events = await world.events.list({
      runId: session.runId,
      pagination: { limit: 1000 },
    });
    const payloads = events.data.flatMap(event =>
      event.eventType === 'step_created' ? [event.eventData.input] : [],
    );
    expect(payloads.length).toBeGreaterThan(5);
    for (const payload of payloads)
      expect(new TextDecoder().decode(payload as Uint8Array)).not.toContain(
        secret,
      );
    const chunks = await world.streams.getChunks(
      session.runId,
      session.getStreamName(),
      { limit: 1000 },
    );
    for (const chunk of chunks.data) {
      expect(
        new TextDecoder().decode(
          convertBase64ToUint8Array(
            new TextDecoder().decode(chunk.data).trim(),
          ),
        ),
      ).not.toContain(secret);
    }
    const data = await inner.export({ runId: session.runId });
    expect(JSON.stringify(data)).not.toContain(secret);
    const next = new InMemoryWorld({ deploymentId: 'later' });
    await next.seed({ runId: session.runId, data });
    const nextWorld: World = next;
    const nextKey = vi.fn(async () => rawKey);
    nextWorld.getEncryptionKeyForRun = nextKey;
    const restoredAgent = new HarnessAgent({
      ...settings,
      world: nextWorld,
      id: 'encrypted',
      mcpServers,
    });
    const restored = await restoredAgent.createSession({
      runId: session.runId,
    });
    expect(restored.sessionId).toBe(secret);
    const result = await restoredAgent.readStream({ session: restored });
    expect(await result.text).toBe(secret);
    expect(
      (await restoredAgent.generate({ session: restored, prompt: 'next' }))
        .text,
    ).toBe(secret);
    expect(nextKey).toHaveBeenCalledExactlyOnceWith(session.runId, {
      deploymentId: 'original',
    });
    expect(
      DefaultHarnessAgentSession[WORKFLOW_SERIALIZE](
        restored as DefaultHarnessAgentSession,
      ),
    ).toEqual({ runId: session.runId, sessionId: secret, sandboxId: secret });
  });

  test('resolves encryption for deserialized handles using original deployment metadata', async () => {
    const { world, resolveKey, settings } = setup();
    const agent = new HarnessAgent({ ...settings, id: 'serialized-encrypted' });
    const session = await agent.createSession({ sandboxId: 'sandbox' });
    const restored = DefaultHarnessAgentSession[WORKFLOW_DESERIALIZE]({
      runId: session.runId,
      sandboxId: session.sandboxId,
      sessionId: session.sessionId,
    });
    vi.spyOn(world, 'getDeploymentId').mockResolvedValue('later');
    resolveKey.mockClear();
    const get = vi.spyOn(world.runs, 'get');
    expect(
      (await agent.generate({ session: restored, prompt: secret })).text,
    ).toBe(secret);
    expect(get).toHaveBeenCalledWith(session.runId, { resolveData: 'none' });
    expect(resolveKey).toHaveBeenCalledExactlyOnceWith(session.runId, {
      deploymentId: 'original',
    });
  });

  test('shares pending key lookups and retries failed resolution for deserialized handles', async () => {
    const { settings, resolveKey } = setup();
    const agent = new HarnessAgent({ ...settings, id: 'retry-key' });
    const session = await agent.createSession({ sandboxId: 'sandbox' });
    const restored = DefaultHarnessAgentSession[WORKFLOW_DESERIALIZE]({
      runId: session.runId,
      sessionId: session.sessionId,
      sandboxId: session.sandboxId,
    });
    resolveKey.mockClear();
    resolveKey.mockRejectedValueOnce(new Error('key temporarily unavailable'));
    const failed = await Promise.allSettled([
      agent.readStream({ session: restored }),
      agent.cancel({ session: restored }),
    ]);
    expect(failed.map(result => result.status)).toEqual([
      'rejected',
      'rejected',
    ]);
    expect(resolveKey).toHaveBeenCalledTimes(1);
    expect(
      (await agent.generate({ session: restored, prompt: secret })).text,
    ).toBe(secret);
    expect(resolveKey).toHaveBeenCalledTimes(2);
  });

  test('recovers encrypted output without rerunning a completed host tool', async () => {
    const options = { pauseAfterTool: true };
    const { settings, execute } = setup(options);
    const agent = new HarnessAgent({ ...settings, id: 'recovery-encrypted' });
    const session = await agent.createSession({ sandboxId: 'sandbox' });
    const result = await agent.stream({ session, prompt: secret });
    await result.consumeStream();
    expect(execute).toHaveBeenCalledTimes(1);
    options.pauseAfterTool = false;
    const restoredAgent = new HarnessAgent({
      ...settings,
      id: 'recovery-encrypted',
    });
    const restored = await restoredAgent.createSession({
      runId: session.runId,
    });
    await restoredAgent.drive({ session: restored });
    expect(
      await (
        await restoredAgent.readStream({ session: restored })
      ).text,
    ).toBe(secret);
    expect(execute).toHaveBeenCalledTimes(1);
  });

  test('restores encrypted sessions through the background queue callback', async () => {
    const { world, settings } = setup({ pauseAfterTool: true });
    Object.defineProperty(
      world,
      Symbol.for('@ai-sdk/harness//in-memory-world'),
      { value: undefined },
    );
    let callback: Parameters<World['createQueueHandler']>[1] | undefined;
    world.createQueueHandler = (...args) => {
      callback = args[1];
      return async () => new Response(null);
    };
    world.start = async () => {};
    world.registerHandler = () => {};
    const agent = new HarnessAgent({ ...settings, id: 'queue-encrypted' });
    const session = await agent.createSession({ sandboxId: 'sandbox' });
    await (await agent.stream({ session, prompt: secret })).consumeStream();
    const queueName =
      '__harnessagent_wkf_workflow_workflow//@ai-sdk/harness//queue-encrypted';
    const queued = await world.queue(queueName, { runId: session.runId });
    const harness = { ...settings.harness, drive: async () => {} };
    const background = new HarnessAgent({
      ...settings,
      harness,
      id: 'queue-encrypted',
    });
    const drive = vi.spyOn(background, 'drive');
    await callback!(
      { runId: session.runId },
      { queueName, messageId: queued.messageId!, attempt: 1 },
    );
    expect(drive).toHaveBeenCalledTimes(1);
    expect(drive.mock.calls[0][0].session.runId).toBe(session.runId);
  });

  test('fails before creating a run when key resolution fails and permits a later retry', async () => {
    const { world, resolveKey, settings } = setup();
    resolveKey.mockRejectedValueOnce(new Error('key service offline'));
    const create = vi.spyOn(world.events, 'create');
    const agent = new HarnessAgent({ ...settings, id: 'key-failure' });
    await expect(
      agent.createSession({ sandboxId: 'sandbox' }),
    ).rejects.toBeInstanceOf(HarnessStorageEncryptionError);
    expect(create).not.toHaveBeenCalled();
    await expect(
      agent.createSession({ sandboxId: 'sandbox' }),
    ).resolves.toBeDefined();
  });

  test('rejects wrong or missing keys on restoration', async () => {
    const { world, settings } = setup();
    const agent = new HarnessAgent({ ...settings, id: 'wrong-key' });
    const session = await agent.createSession({ sandboxId: 'sandbox' });
    world.getEncryptionKeyForRun = async () => new Uint8Array(32).fill(8);
    await expect(
      agent.createSession({ runId: session.runId }),
    ).rejects.toBeInstanceOf(HarnessStorageEncryptionError);
    world.getEncryptionKeyForRun = async () => undefined;
    await expect(
      agent.createSession({ runId: session.runId }),
    ).rejects.toThrow();
  });

  test('propagates stream encryption failure without committing a successful effect', async () => {
    const { world, settings } = setup();
    const agent = new HarnessAgent({ ...settings, id: 'stream-failure' });
    const session = await agent.createSession({ sandboxId: 'sandbox' });
    const encrypt = globalThis.crypto.subtle.encrypt.bind(
      globalThis.crypto.subtle,
    );
    const spy = vi
      .spyOn(globalThis.crypto.subtle, 'encrypt')
      .mockImplementation(async (...args) => {
        const bytes = args[2] as Uint8Array;
        if (new TextDecoder().decode(bytes).includes('"part":'))
          throw new Error('crypto unavailable');
        return encrypt(...args);
      });
    try {
      await expect(
        agent.generate({ session, prompt: secret }),
      ).rejects.toThrow();
    } finally {
      spy.mockRestore();
    }
    const encryption = await createStorageEncryption({
      world,
      runId: session.runId,
      deploymentId: 'original',
    });
    const log = createLog({ world, runId: session.runId, encryption });
    await log.refresh();
    expect(log.getCurrentTurn()?.finish).toBeUndefined();
    expect(log.getEffects().every(effect => effect.end == null)).toBe(true);
  });

  test('encrypts non-durable exported checkpoints with WORKFLOW_ENCRYPTION_SECRET across agents', async () => {
    const previous = process.env.WORKFLOW_ENCRYPTION_SECRET;
    try {
      const secretA = btoa(String.fromCharCode(...new Uint8Array(32).fill(5)));
      const secretB = btoa(String.fromCharCode(...new Uint8Array(32).fill(6)));
      process.env.WORKFLOW_ENCRYPTION_SECRET = secretA;

      const { settings } = setup();
      const nonDurableSettings = {
        harness: settings.harness,
        tools: settings.tools,
        getSandboxSession: settings.getSandboxSession,
      };
      const firstAgent = new HarnessAgent(nonDurableSettings);
      const session = await firstAgent.createSession({ sandboxId: 'sandbox' });
      const firstTurn = await firstAgent.generate({
        session,
        prompt: secret,
      });
      expect(firstTurn.text).toBe(secret);

      const checkpoint = await firstAgent.exportCheckpoint({
        session,
        evict: true,
      });
      expect(JSON.stringify(checkpoint)).not.toContain(secret);

      const secondAgent = new HarnessAgent(nonDurableSettings);
      const restored = await secondAgent.createSession({
        sessionId: session.sessionId,
        sandboxId: 'sandbox',
        resumeFrom: checkpoint,
      });
      const secondTurn = await secondAgent.generate({
        session: restored,
        prompt: 'follow-up',
      });
      expect(secondTurn.text).toBe(secret);

      process.env.WORKFLOW_ENCRYPTION_SECRET = secretB;
      const wrongKeyAgent = new HarnessAgent(nonDurableSettings);
      await expect(
        wrongKeyAgent.createSession({
          sessionId: session.sessionId,
          sandboxId: 'sandbox',
          resumeFrom: checkpoint,
        }),
      ).rejects.toBeInstanceOf(HarnessStorageEncryptionError);

      delete process.env.WORKFLOW_ENCRYPTION_SECRET;
      const unkeyedAgent = new HarnessAgent(nonDurableSettings);
      await expect(
        unkeyedAgent.createSession({
          sessionId: session.sessionId,
          sandboxId: 'sandbox',
          resumeFrom: checkpoint,
        }),
      ).rejects.toThrow();
    } finally {
      if (previous === undefined) {
        delete process.env.WORKFLOW_ENCRYPTION_SECRET;
      } else {
        process.env.WORKFLOW_ENCRYPTION_SECRET = previous;
      }
    }
  });
});

describe('HarnessAgent tool approvals', () => {
  const toolCallsReason = { unified: 'tool-calls' as const, raw: 'tool_use' };

  /**
   * Creates a HarnessV2 adapter whose turns call the `weather` and `time`
   * host tools in their first step and answer with text in their second
   * step. A step whose tool calls wait for approval ends the drive without
   * finishing the turn; a later drive resumes the turn by replaying its first
   * model effect, and finishes a turn whose cancel waits as cancelled.
   */
  function createApprovalHarness(): HarnessV2 {
    return {
      specificationVersion: 'harness-v2',
      harnessId: 'approval-v2',
      builtinTools: {},
      capabilities: defaultCapabilities,
      async drive({ context }) {
        for (;;) {
          const turn = context.log.getCurrentTurn();
          const resuming = turn != null && turn.finish == null;
          const prompt = resuming
            ? undefined
            : context.log
                .getUndeliveredSubmissions()
                .find(submission => submission.data.type === 'prompt');
          const promptId = resuming ? turn.submissions[0]?.id : prompt?.id;
          if (promptId == null) return;
          if (
            resuming &&
            context.log
              .getUndeliveredSubmissions()
              .some(submission => submission.data.type === 'cancel')
          ) {
            await context.finishTurn({
              finishReason: { unified: 'cancelled', raw: undefined },
              totalUsage: usage,
            });
            continue;
          }

          const isFirstTurn =
            context.log.getTurns().length === 0 ||
            context.log.getTurns()[0]?.submissions[0]?.id === promptId;
          if (!isFirstTurn) {
            await context.effect({
              key: `model:${promptId}:0`,
              name: 'model',
              replay: 'safe',
              input: null,
              deliveredSubmissionIds: [promptId],
              fn: async ({ emit }) => {
                emit({ type: 'text-start', id: `text-${promptId}` });
                emit({
                  type: 'text-delta',
                  id: `text-${promptId}`,
                  delta: 'done',
                });
                emit({ type: 'text-end', id: `text-${promptId}` });
                return null;
              },
            });
            await context.finishStep({ stepNumber: 0, finishReason, usage });
            await context.finishTurn({ finishReason, totalUsage: usage });
            continue;
          }

          const calls = [
            { toolCallId: 'call-weather', toolName: 'weather', input: {} },
            { toolCallId: 'call-time', toolName: 'time', input: {} },
          ];
          await context.effect({
            key: `model:${promptId}:0`,
            name: 'model',
            replay: 'safe',
            input: null,
            deliveredSubmissionIds: resuming ? [] : [promptId],
            fn: async ({ emit }) => {
              for (const call of calls) {
                emit({ type: 'tool-call', ...call, input: '{}' });
              }
              return null;
            },
          });
          let suspended = false;
          for (const call of calls) {
            const output = await context.executeHostTool(call);
            if (output.type === 'suspended') suspended = true;
          }
          await context.finishStep({
            stepNumber: 0,
            finishReason: toolCallsReason,
            usage,
          });
          if (suspended) return;

          await context.effect({
            key: `model:${promptId}:1`,
            name: 'model',
            replay: 'safe',
            input: null,
            fn: async ({ emit }) => {
              emit({ type: 'text-start', id: 'text' });
              emit({ type: 'text-delta', id: 'text', delta: 'done' });
              emit({ type: 'text-end', id: 'text' });
              return null;
            },
          });
          await context.finishStep({ stepNumber: 1, finishReason, usage });
          await context.finishTurn({ finishReason, totalUsage: usage });
        }
      },
    };
  }

  async function setup() {
    const weather = vi.fn(async () => 'sunny');
    const time = vi.fn(async () => 'noon');
    const world = new InMemoryWorld();
    const agent = new HarnessAgent({
      harness: createApprovalHarness(),
      world,
      getSandboxSession,
      tools: {
        weather: tool({ inputSchema: z.object({}), execute: weather }),
        time: tool({ inputSchema: z.object({}), execute: time }),
      },
      toolApproval: { weather: 'user-approval', time: 'user-approval' },
    });
    const session = await agent.createSession({ sandboxId: 'sandbox-id' });
    return { world, agent, session, weather, time };
  }

  /**
   * Content part of a result, with the fields of an approval request.
   */
  type ApprovalContentPart = {
    type: string;
    approvalId?: string;
    toolCall?: { toolName: string };
  };

  /**
   * Returns the approval IDs of a result's approval requests, by tool name.
   */
  async function getApprovalIds(result: {
    content:
      | ReadonlyArray<ApprovalContentPart>
      | PromiseLike<ReadonlyArray<ApprovalContentPart>>;
  }): Promise<Record<string, string>> {
    const ids = Object.create(null) as Record<string, string>;
    for (const part of await result.content) {
      if (
        part.type !== 'tool-approval-request' ||
        part.approvalId == null ||
        part.toolCall == null
      ) {
        continue;
      }
      ids[part.toolCall.toolName] = part.approvalId;
    }
    return ids;
  }

  test('requests every approval of a step and continues the turn with stream()', async () => {
    const { agent, session, weather, time } = await setup();

    const first = await agent.stream({ prompt: 'go', session });
    const parts: Array<{ type: string }> = [];
    for await (const part of first.fullStream) parts.push(part);
    expect(parts.map(part => part.type)).toEqual([
      'start',
      'custom',
      'start-step',
      'tool-call',
      'tool-call',
      'tool-approval-request',
      'tool-approval-request',
      'finish-step',
      'finish',
    ]);
    expect(await first.finishReason).toBe('tool-calls');
    const ids = await getApprovalIds(first);
    expect(Object.keys(ids)).toEqual(['weather', 'time']);

    await expect(
      agent.stream({
        session,
        messages: [
          {
            role: 'tool',
            content: [
              {
                type: 'tool-approval-response',
                approvalId: ids.weather,
                approved: true,
              },
            ],
          },
        ],
      }),
    ).rejects.toThrow('every pending tool approval must be answered');

    const second = await agent.stream({
      session,
      messages: [
        { role: 'user', content: 'go' },
        {
          role: 'tool',
          content: [
            {
              type: 'tool-approval-response',
              approvalId: ids.weather,
              approved: true,
            },
            {
              type: 'tool-approval-response',
              approvalId: ids.time,
              approved: false,
              reason: 'Not now',
            },
          ],
        },
      ],
    });
    const continued: Array<{ type: string }> = [];
    for await (const part of second.fullStream) continued.push(part);
    expect(continued.map(part => part.type)).toEqual([
      'start',
      'start-step',
      'tool-result',
      'tool-output-denied',
      'text-start',
      'text-delta',
      'text-end',
      'finish-step',
      'custom',
      'finish',
    ]);
    expect(await second.text).toBe('done');
    expect(await second.finishReason).toBe('stop');
    expect(weather).toHaveBeenCalledTimes(1);
    expect(time).not.toHaveBeenCalled();

    const stored = await agent.readStream({ session });
    expect((await stored.steps).length).toBe(2);
    expect(await stored.text).toBe('done');
  });

  test('records responses with sendToolApprovalResponses() and continues the turn with drive()', async () => {
    const { world, agent, session, weather } = await setup();
    const first = await agent.generate({ prompt: 'go', session });
    const ids = await getApprovalIds(first);

    await agent.sendToolApprovalResponses({
      session,
      responses: [{ approvalId: ids.weather, approved: true }],
    });
    await agent.drive({ session });
    expect(weather).not.toHaveBeenCalled();
    expect(
      await readLogEvents({
        world,
        runId: session.runId,
        types: ['drive-start'],
      }),
    ).toHaveLength(1);

    await agent.sendToolApprovalResponses({
      session,
      responses: [
        { approvalId: ids.weather, approved: false },
        { approvalId: ids.time, approved: true },
      ],
    });
    await agent.drive({ session });
    expect(weather).toHaveBeenCalledTimes(1);

    const stored = await agent.readStream({ session });
    expect(await stored.text).toBe('done');
    await expect(
      agent.sendToolApprovalResponses({
        session,
        responses: [{ approvalId: 'unknown', approved: true }],
      }),
    ).rejects.toThrow("the tool approval 'unknown' does not exist");
  });

  test('waits for an in-flight recovery drive on an idle session before recording tool approval responses', async () => {
    const { world, agent, session, weather, time } = await setup();
    const first = await agent.generate({ prompt: 'go', session });
    const ids = await getApprovalIds(first);

    let releaseGetInfo!: () => void;
    const getInfoEntered = new Promise<void>(resolve => {
      const originalGetInfo = world.streams.getInfo.bind(world.streams);
      let blocked = false;
      world.streams.getInfo = async (...args) => {
        if (!blocked) {
          blocked = true;
          resolve();
          await new Promise<void>(r => {
            releaseGetInfo = r;
          });
        }
        return originalGetInfo(...args);
      };
    });

    const recoveryDrive = agent.drive({ session });
    await getInfoEntered;

    const approvalStreamPromise = agent.stream({
      session,
      messages: [
        { role: 'user', content: 'go' },
        {
          role: 'tool',
          content: [
            {
              type: 'tool-approval-response',
              approvalId: ids.weather,
              approved: true,
            },
            {
              type: 'tool-approval-response',
              approvalId: ids.time,
              approved: false,
              reason: 'Not now',
            },
          ],
        },
      ],
    });

    await Promise.resolve();
    releaseGetInfo();

    expect(await recoveryDrive).toBe('skipped');
    const second = await approvalStreamPromise;
    expect(await second.text).toBe('done');
    expect(await second.finishReason).toBe('stop');
    expect(weather).toHaveBeenCalledTimes(1);
    expect(time).not.toHaveBeenCalled();
  });

  test('runs a prompt queued while an in-flight recovery drive skips an idle session', async () => {
    const { world, agent, session } = await setup();
    const first = await agent.generate({ prompt: 'go', session });
    const ids = await getApprovalIds(first);
    const resumed = await agent.generate({
      session,
      messages: [
        { role: 'user', content: 'go' },
        {
          role: 'tool',
          content: [
            {
              type: 'tool-approval-response',
              approvalId: ids.weather,
              approved: true,
            },
            {
              type: 'tool-approval-response',
              approvalId: ids.time,
              approved: false,
            },
          ],
        },
      ],
    });
    expect(resumed.text).toBe('done');

    let releaseList!: () => void;
    const listEntered = new Promise<void>(resolve => {
      const originalList = world.events.list.bind(world.events);
      let blocked = false;
      world.events.list = async (...args) => {
        const result = await originalList(...args);
        if (!blocked) {
          blocked = true;
          resolve();
          await new Promise<void>(r => {
            releaseList = r;
          });
        }
        return result;
      };
    });

    const recoveryDrive = agent.drive({ session });
    await listEntered;

    const nextStreamPromise = agent.stream({
      prompt: 'after recovery',
      session,
    });

    await Promise.resolve();
    releaseList();

    const next = await nextStreamPromise;
    expect(await next.finishReason).toBe('stop');
    expect(await recoveryDrive).toBe('ran');
  });

  test('finishes a turn that waits for approval when it is cancelled', async () => {
    const { agent, session, weather } = await setup();
    const first = await agent.generate({ prompt: 'go', session });
    const ids = await getApprovalIds(first);

    await agent.cancel({ session });
    await agent.drive({ session });

    const stored = await agent.readStream({ session });
    expect(await stored.rawFinishReason).toBe('cancelled');
    await expect(
      agent.sendToolApprovalResponses({
        session,
        responses: [{ approvalId: ids.weather, approved: true }],
      }),
    ).rejects.toThrow('belongs to a turn that is not running anymore');
    expect(weather).not.toHaveBeenCalled();
  });

  test('queues a prompt while waiting for tool approvals and runs it once approvals finish', async () => {
    const { agent, session } = await setup();
    const first = await agent.generate({ prompt: 'go', session });
    const ids = await getApprovalIds(first);

    const queued = await agent.stream({ prompt: 'after approvals', session });

    const resumed = await agent.stream({
      session,
      messages: [
        {
          role: 'tool',
          content: [
            {
              type: 'tool-approval-response',
              approvalId: ids.weather,
              approved: true,
            },
            {
              type: 'tool-approval-response',
              approvalId: ids.time,
              approved: true,
            },
          ],
        },
      ],
    });

    expect((await resumed.steps).map(step => step.text)).toContain('done');
    expect(await queued.text).toBe('done');
    expect(await queued.finishReason).toBe('stop');
  });
});

describe('HarnessAgent v2 prompt, withdraw, and readStream({ submissionId })', () => {
  test('prompt() appends a prompt without driving, and withdraw() removes it before drive() runs', async () => {
    const drive = vi.fn<HarnessV2['drive']>(async ({ context }) => {
      for (const submission of context.log.getUndeliveredSubmissions()) {
        if (submission.data.type !== 'prompt') continue;
        await context.effect({
          key: `model:${submission.id}`,
          name: 'model',
          replay: 'safe',
          input: null,
          deliveredSubmissionIds: [submission.id],
          fn: async ({ emit }) => {
            emit({ type: 'text-start', id: 't' });
            emit({ type: 'text-delta', id: 't', delta: 'delivered' });
            emit({ type: 'text-end', id: 't' });
            return 'delivered';
          },
        });
        await context.finishStep({
          stepNumber: 0,
          finishReason: { unified: 'stop', raw: undefined },
          usage,
        });
        await context.finishTurn({
          finishReason: { unified: 'stop', raw: undefined },
          totalUsage: usage,
        });
      }
    });
    const world = new InMemoryWorld();
    const agent = new HarnessAgent({
      id: 'agent',
      harness: {
        specificationVersion: 'harness-v2',
        harnessId: 'fake-v2',
        builtinTools: {},
        capabilities: defaultCapabilities,
        drive,
      },
      world,
      getSandboxSession,
    });
    const session = await agent.createSession({ sandboxId: 'sandbox-1' });

    const { submissionId } = await agent.prompt({
      session,
      prompt: 'do not run',
    });
    expect(drive).not.toHaveBeenCalled();

    expect(await agent.withdraw({ session, submissionId })).toBe('withdrawn');
    expect(await agent.withdraw({ session, submissionId })).toBe('withdrawn');

    await agent.drive({ session });
    expect(drive).not.toHaveBeenCalled();
  });

  test('withdraw() returns already-delivered after a prompt is delivered and throws for unknown IDs', async () => {
    const world = new InMemoryWorld();
    const agent = new HarnessAgent({
      id: 'agent',
      harness: createFakeHarness(),
      world,
      getSandboxSession,
    });
    const session = await agent.createSession({ sandboxId: 'sandbox-1' });

    await expect(
      agent.withdraw({ session, submissionId: 'missing' }),
    ).rejects.toThrow('unknown submission ID "missing"');

    const { submissionId } = await agent.prompt({
      session,
      prompt: 'run me',
    });
    await agent.drive({ session });

    expect(await agent.withdraw({ session, submissionId })).toBe(
      'already-delivered',
    );
  });

  test('withdraw() removes an undelivered cancel and returns already-delivered after a cancelled turn', async () => {
    const world = new InMemoryWorld();
    const agent = new HarnessAgent({
      id: 'agent',
      harness: createFakeHarness(),
      world,
      getSandboxSession,
    });
    const session = await agent.createSession({ sandboxId: 'sandbox-1' });
    const { submissionId: promptId } = await agent.prompt({
      session,
      prompt: 'hi',
    });
    const log = createLog({ world, runId: session.runId, encryption });
    await log.refresh();
    await log.append({
      type: 'turn-start',
      id: 'turn-start:t1',
      data: { turnId: 't1', submissionIds: [promptId] },
    });

    const firstCancel = await agent.cancel({ session });
    expect(
      await agent.withdraw({ session, submissionId: firstCancel.submissionId }),
    ).toBe('withdrawn');

    await log.refresh();
    expect(log.getUndeliveredSubmissions()).toEqual([]);

    const secondCancel = await agent.cancel({ session });
    expect(secondCancel.submissionId).not.toBe(firstCancel.submissionId);

    await log.append({
      type: 'finish-turn',
      id: 'finish-turn:t1',
      data: {
        turnId: 't1',
        finishReason: { unified: 'cancelled', raw: undefined },
        totalUsage: usage,
      },
    });

    expect(
      await agent.withdraw({
        session,
        submissionId: secondCancel.submissionId,
      }),
    ).toBe('already-delivered');
  });

  test('readStream({ session, start: { type: "submission", submissionId } }) reads a prompt submitted before drive() starts a turn', async () => {
    const world = new InMemoryWorld();
    const agent = new HarnessAgent({
      id: 'agent',
      harness: createFakeHarness(),
      world,
      getSandboxSession,
    });
    const session = await agent.createSession({ sandboxId: 'sandbox-1' });

    const { submissionId } = await agent.prompt({
      session,
      prompt: 'hello',
    });
    const stream = await agent.readStream({
      session,
      start: { type: 'submission', submissionId },
    });
    const outcome = await agent.drive({ session });

    expect(outcome).toBe('ran');
    expect(await stream.text).toBe('echo: hello');
    expect(await stream.finishReason).toBe('stop');
  });

  test('readStream() with local-drive start and end reads that drive and returns skipped when idle', async () => {
    const world = new InMemoryWorld();
    const agent = new HarnessAgent({
      id: 'agent',
      harness: createFakeHarness(),
      world,
      getSandboxSession,
    });
    const session = await agent.createSession({ sandboxId: 'sandbox-1' });

    expect(await agent.drive({ session })).toBe('skipped');

    await agent.prompt({ session, prompt: 'first' });
    const drive = agent.drive({ session });
    const stream = await agent.readStream({
      session,
      start: { type: 'local-drive', drive },
      end: { type: 'local-drive', drive },
    });

    expect(await drive).toBe('ran');
    expect(await stream.text).toBe('echo: first');
    expect(await stream.finishReason).toBe('stop');
  });
});

describe('HarnessAgent.steer()', () => {
  test.each(['activeTools', 'inactiveTools', 'unfiltered'] as const)(
    'preserves %s and prepared contexts after steer and cancel',
    async filter => {
      const started = new DelayedPromise<void>();
      const observedContexts: string[] = [];
      const outcomes: string[] = [];
      const disabledExecute = vi.fn(async () => 'must not execute');
      const builtinExecute = vi.fn(async () => ({ raw: 'must not execute' }));
      const steeringHarness: HarnessV2 = {
        specificationVersion: 'harness-v2',
        harnessId: 'steering-context-harness',
        builtinTools: {
          shell: {
            type: 'harness-builtin',
            description: 'Run a command.',
            inputSchema: z.object({}),
            replay: 'never',
          },
        },
        capabilities: defaultCapabilities,
        async drive({ context }) {
          for (;;) {
            const submission = context.log
              .getUndeliveredSubmissions()
              .find(
                item =>
                  item.data.type === 'prompt' || item.data.type === 'steer',
              );
            if (submission == null) return;
            const initial = submission.data.type === 'prompt';
            await context.effect({
              key: `model:${submission.id}`,
              name: 'model',
              replay: 'safe',
              input: null,
              deliveredSubmissionIds: [submission.id],
              fn: async () => {
                if (initial) {
                  const cancelled = new DelayedPromise<void>();
                  const hasCancel = () =>
                    context.log
                      .getUndeliveredSubmissions()
                      .some(item => item.data.type === 'cancel');
                  const stop = context.log.onAppend(() => {
                    if (hasCancel()) cancelled.resolve();
                  });
                  started.resolve();
                  try {
                    if (!hasCancel()) await cancelled.promise;
                  } finally {
                    stop();
                  }
                  throw new HarnessCancellationError();
                }
                return 'steered';
              },
            });
            if (!initial) {
              outcomes.push(
                (
                  await context.executeHostTool({
                    toolCallId: 'lookup',
                    toolName: 'lookup',
                    input: {},
                  })
                ).type,
              );
              outcomes.push(
                (
                  await context.executeHostTool({
                    toolCallId: 'disabled',
                    toolName: 'disabled',
                    input: {},
                  })
                ).type,
              );
              outcomes.push(
                (
                  await context.executeBuiltinTool({
                    toolCallId: 'execute-shell',
                    toolName: 'shell',
                    input: {},
                    execute: builtinExecute,
                  })
                ).type,
              );
              const gate = await context.gateBuiltinTool({
                toolCallId: 'gate-shell',
                toolName: 'shell',
                input: {},
              });
              outcomes.push(gate.type);
              if (gate.type === 'approved')
                await gate.result({ raw: 'not run' });
            }
            const reason = initial
              ? { unified: 'cancelled' as const, raw: undefined }
              : finishReason;
            await context.finishStep({
              stepNumber: 0,
              finishReason: reason,
              usage,
            });
            await context.finishTurn({
              finishReason: reason,
              totalUsage: usage,
            });
          }
        },
      };
      const world = new InMemoryWorld();
      const agent = new HarnessAgent({
        harness: steeringHarness,
        world,
        getSandboxSession,
        tools: {
          lookup: tool({
            inputSchema: z.object({}),
            contextSchema: z.object({ customer: z.string() }),
            execute: async (_input, { context }) => {
              observedContexts.push(context.customer);
              return context.customer;
            },
          }),
          disabled: tool({
            inputSchema: z.object({}),
            execute: disabledExecute,
          }),
        },
        toolsContext: { lookup: { customer: 'service-account' } },
        runtimeContext: { customer: 'service-account' },
        callOptionsSchema: z.object({ customer: z.string() }),
        prepareCall: ({ options, ...call }) => ({
          ...call,
          ...(filter === 'activeTools'
            ? { activeTools: ['lookup'] }
            : filter === 'inactiveTools'
              ? { inactiveTools: ['disabled', 'shell'] }
              : {}),
          toolsContext: { lookup: { customer: options.customer } },
          runtimeContext: { customer: options.customer },
        }),
      });
      const session = await agent.createSession({ sandboxId: 'sandbox-id' });
      const stream = await agent.stream({
        session,
        prompt: 'initial',
        options: { customer: 'visitor' },
      });
      await started.promise;
      await agent.steer({ session, prompt: 'run tools' });
      await agent.cancel({ session });
      await stream.consumeStream();

      expect(observedContexts).toEqual(['visitor']);
      expect(outcomes).toEqual(
        filter === 'unfiltered'
          ? ['result', 'result', 'result', 'approved']
          : ['result', 'denied', 'denied', 'denied'],
      );
      expect(disabledExecute).toHaveBeenCalledTimes(
        filter === 'unfiltered' ? 1 : 0,
      );
      expect(builtinExecute).toHaveBeenCalledTimes(
        filter === 'unfiltered' ? 1 : 0,
      );
      expect((await stream.finalStep).runtimeContext.customer).toBe('visitor');

      // Reconstruct the context from durable submissions, not a live cache.
      const reader = new HarnessAgent({
        harness: steeringHarness,
        world,
        getSandboxSession,
        runtimeContext: { customer: 'service-account' },
        callOptionsSchema: z.object({ customer: z.string() }),
        prepareCall: ({ options, ...call }) => ({
          ...call,
          runtimeContext: { customer: options.customer },
        }),
      });
      const replay = await reader.readStream({ session });
      await replay.consumeStream();
      expect((await replay.finalStep).runtimeContext.customer).toBe('visitor');
    },
  );

  test('rejects without writing when the session has no open turn', async () => {
    const world = new InMemoryWorld();
    const agent = new HarnessAgent({
      harness: createFakeHarness(),
      world,
      getSandboxSession,
    });
    const session = await agent.createSession({ sandboxId: 'sandbox-id' });

    await expect(agent.steer({ session, prompt: 'too early' })).rejects.toThrow(
      'HarnessAgent.steer: the session has no running turn.',
    );

    const result = await agent.generate({ session, prompt: 'first turn' });
    expect(result.text).toBe('echo: first turn');

    await expect(agent.steer({ session, prompt: 'too late' })).rejects.toThrow(
      'HarnessAgent.steer: the session has no running turn.',
    );

    const submissions = await readLogEvents({
      world,
      runId: session.runId,
      types: ['submission'],
    });
    expect(
      submissions.map(event =>
        event.type === 'submission' ? event.data.type : undefined,
      ),
    ).toEqual(['prompt']);
  });

  test('delivers a mid-turn steer, emits steering-message, and promotes an undelivered steer to the next turn', async () => {
    const step0Started = new DelayedPromise<void>();
    const step1Started = new DelayedPromise<void>();
    const steeringHarness: HarnessV2 = {
      specificationVersion: 'harness-v2',
      harnessId: 'fake-v2',
      builtinTools: {},
      capabilities: defaultCapabilities,
      async drive({ context }) {
        const waitForSteer = async () => {
          if (
            context.log
              .getUndeliveredSubmissions()
              .some(submission => submission.data.type === 'steer')
          ) {
            return;
          }
          const seen = new DelayedPromise<void>();
          const stop = context.log.onAppend(() => {
            if (
              context.log
                .getUndeliveredSubmissions()
                .some(submission => submission.data.type === 'steer')
            ) {
              seen.resolve();
            }
          });
          try {
            await seen.promise;
          } finally {
            stop();
          }
        };

        for (;;) {
          const pending = context.log
            .getUndeliveredSubmissions()
            .filter(
              submission =>
                submission.data.type === 'prompt' ||
                submission.data.type === 'steer',
            );
          if (pending.length === 0) return;

          const turnKey = `turn:${pending[0].id}`;
          const firstMessage =
            pending[0].data.type === 'prompt' ||
            pending[0].data.type === 'steer'
              ? String(pending[0].data.message.content)
              : '';
          await context.effect({
            key: `${turnKey}:step0`,
            name: 'model',
            replay: 'safe',
            input: firstMessage,
            deliveredSubmissionIds: pending.map(submission => submission.id),
            async fn(effectContext) {
              if (firstMessage === 'initial') {
                step0Started.resolve();
                await waitForSteer();
              }
              effectContext.emit({ type: 'text-start', id: `${turnKey}:t0` });
              effectContext.emit({
                type: 'text-delta',
                id: `${turnKey}:t0`,
                delta: `step0:${firstMessage}`,
              });
              effectContext.emit({ type: 'text-end', id: `${turnKey}:t0` });
              return 'ok';
            },
          });
          await context.finishStep({
            stepNumber: 0,
            finishReason: { unified: 'stop', raw: undefined },
            usage,
          });

          const midTurnSteers = context.log
            .getUndeliveredSubmissions()
            .filter(submission => submission.data.type === 'steer');
          if (midTurnSteers.length > 0) {
            const steerText = midTurnSteers
              .map(submission =>
                submission.data.type === 'steer'
                  ? String(submission.data.message.content)
                  : '',
              )
              .join('\n');
            await context.effect({
              key: `${turnKey}:step1`,
              name: 'model',
              replay: 'safe',
              input: steerText,
              deliveredSubmissionIds: midTurnSteers.map(
                submission => submission.id,
              ),
              async fn(effectContext) {
                step1Started.resolve();
                await waitForSteer();
                effectContext.emit({ type: 'text-start', id: `${turnKey}:t1` });
                effectContext.emit({
                  type: 'text-delta',
                  id: `${turnKey}:t1`,
                  delta: `|step1:${steerText}`,
                });
                effectContext.emit({ type: 'text-end', id: `${turnKey}:t1` });
                return 'ok';
              },
            });
            await context.finishStep({
              stepNumber: 1,
              finishReason: { unified: 'stop', raw: undefined },
              usage,
            });
          }

          await context.finishTurn({
            finishReason: { unified: 'stop', raw: undefined },
            totalUsage: usage,
          });
        }
      },
    };

    const world = new InMemoryWorld();
    const agent = new HarnessAgent({
      harness: steeringHarness,
      world,
      getSandboxSession,
    });
    const session = await agent.createSession({ sandboxId: 'sandbox-id' });
    const stream = await agent.stream({ session, prompt: 'initial' });

    await step0Started.promise;
    const midTurn = await agent.steer({ session, prompt: 'mid-turn steer' });

    await step1Started.promise;
    const late = await agent.steer({ session, prompt: 'late steer' });

    const parts = [];
    for await (const part of stream.fullStream) {
      parts.push(part);
    }

    expect((await stream.steps).map(step => step.text)).toEqual([
      'step0:initial',
      '|step1:mid-turn steer',
      'step0:late steer',
    ]);
    expect(await stream.text).toBe('step0:late steer');
    expect(parts.filter(part => part.type === 'steering-message')).toEqual([
      {
        type: 'steering-message',
        id: midTurn.submissionId,
        message: { role: 'user', content: 'mid-turn steer' },
        stepNumber: 1,
      },
      {
        type: 'steering-message',
        id: late.submissionId,
        message: { role: 'user', content: 'late steer' },
        stepNumber: 2,
      },
    ]);
  });
});

describe('HarnessV2Capabilities and user message boundary checks', () => {
  const imagePrompt = [
    {
      role: 'user' as const,
      content: [
        { type: 'text' as const, text: 'describe this' },
        {
          type: 'image' as const,
          image: 'data:image/png;base64,iVBORw0KGgo=',
        },
      ],
    },
  ];

  const imageFilePrompt = [
    {
      role: 'user' as const,
      content: [
        {
          type: 'file' as const,
          data: 'iVBORw0KGgo=',
          mediaType: 'image/png',
        },
      ],
    },
  ];

  const pdfFilePrompt = [
    {
      role: 'user' as const,
      content: [
        {
          type: 'file' as const,
          data: 'JVBERi0xLjQ=',
          mediaType: 'application/pdf',
        },
      ],
    },
  ];

  test('rejects image parts in prompt(), generate(), stream(), and steer() when capabilities.vision is false without writing to the log', async () => {
    const world = new InMemoryWorld();
    const agent = new HarnessAgent({
      harness: createFakeHarness({
        capabilities: { vision: false, steering: true },
      }),
      world,
      getSandboxSession,
    });
    const session = await agent.createSession({ sandboxId: 'sandbox-1' });

    for (const prompt of [imagePrompt, imageFilePrompt]) {
      const promptError = await agent
        .prompt({ session, prompt })
        .catch(error => error);
      expect(HarnessCapabilityUnsupportedError.isInstance(promptError)).toBe(
        true,
      );
      expect(promptError.harnessId).toBe('fake-v2');

      const generateError = await agent
        .generate({ session, prompt })
        .catch(error => error);
      expect(HarnessCapabilityUnsupportedError.isInstance(generateError)).toBe(
        true,
      );
      expect(generateError.harnessId).toBe('fake-v2');

      const streamError = await agent
        .stream({ session, prompt })
        .catch(error => error);
      expect(HarnessCapabilityUnsupportedError.isInstance(streamError)).toBe(
        true,
      );
      expect(streamError.harnessId).toBe('fake-v2');

      const steerError = await agent
        .steer({ session, prompt })
        .catch(error => error);
      expect(HarnessCapabilityUnsupportedError.isInstance(steerError)).toBe(
        true,
      );
      expect(steerError.harnessId).toBe('fake-v2');
    }

    expect(await readLogEvents({ world, runId: session.runId })).toEqual([]);
  });

  test('allows image parts when capabilities.vision is true', async () => {
    const world = new InMemoryWorld();
    const agent = new HarnessAgent({
      harness: createFakeHarness({
        capabilities: { vision: true, steering: true },
      }),
      world,
      getSandboxSession,
    });
    const session = await agent.createSession({ sandboxId: 'sandbox-1' });

    await expect(
      agent.prompt({ session, prompt: imagePrompt }),
    ).resolves.toMatchObject({ submissionId: expect.any(String) });
    await expect(
      agent.prompt({ session, prompt: imageFilePrompt }),
    ).resolves.toMatchObject({ submissionId: expect.any(String) });
  });

  test('categorically rejects non-image file parts even when capabilities.vision is true without writing to the log', async () => {
    const world = new InMemoryWorld();
    const agent = new HarnessAgent({
      harness: createFakeHarness({
        capabilities: { vision: true, steering: true },
      }),
      world,
      getSandboxSession,
    });
    const session = await agent.createSession({ sandboxId: 'sandbox-1' });

    for (const invoke of [
      () => agent.prompt({ session, prompt: pdfFilePrompt }),
      () => agent.generate({ session, prompt: pdfFilePrompt }),
      () => agent.stream({ session, prompt: pdfFilePrompt }),
      () => agent.steer({ session, prompt: pdfFilePrompt }),
    ]) {
      const error = await invoke().catch(err => err);
      expect(HarnessCapabilityUnsupportedError.isInstance(error)).toBe(true);
      expect(error.harnessId).toBe('fake-v2');
      expect(error.message).toContain('application/pdf');
    }

    expect(await readLogEvents({ world, runId: session.runId })).toEqual([]);
  });

  test('rejects steer() immediately when capabilities.steering is false without writing to the log', async () => {
    const world = new InMemoryWorld();
    const agent = new HarnessAgent({
      harness: createFakeHarness({
        capabilities: { steering: false },
      }),
      world,
      getSandboxSession,
    });
    const session = await agent.createSession({ sandboxId: 'sandbox-1' });

    const error = await agent
      .steer({ session, prompt: 'change direction' })
      .catch(err => err);

    expect(HarnessCapabilityUnsupportedError.isInstance(error)).toBe(true);
    expect(error.harnessId).toBe('fake-v2');
    expect(await readLogEvents({ world, runId: session.runId })).toEqual([]);
  });
});

describe('HarnessAgent v2 structured output', () => {
  test('sets hasOutput based on whether output is configured', () => {
    const withoutOutput = new HarnessAgent({
      harness: createFakeHarness({ capabilities: { structuredOutput: true } }),
      getSandboxSession,
    });
    const withOutput = new HarnessAgent({
      harness: createFakeHarness({ capabilities: { structuredOutput: true } }),
      output: Output.object({
        schema: z.object({ answer: z.string() }),
      }),
      getSandboxSession,
    });

    expect(withoutOutput.hasOutput).toBe(false);
    expect(withOutput.hasOutput).toBe(true);
  });

  test('rejects JSON output when capabilities.structuredOutput is false without writing to the log', async () => {
    const world = new InMemoryWorld();
    const agent = new HarnessAgent({
      harness: createFakeHarness({ capabilities: { structuredOutput: false } }),
      output: Output.object({
        schema: z.object({ answer: z.string() }),
      }),
      world,
      getSandboxSession,
    });
    const session = await agent.createSession({ sandboxId: 'sandbox-1' });

    for (const invoke of [
      () => agent.prompt({ session, prompt: 'hello' }),
      () => agent.generate({ session, prompt: 'hello' }),
      () => agent.stream({ session, prompt: 'hello' }),
    ]) {
      const error = await invoke().catch(err => err);
      expect(HarnessCapabilityUnsupportedError.isInstance(error)).toBe(true);
      expect(error.harnessId).toBe('fake-v2');
      expect(error.message).toContain('structured output');
    }

    expect(await readLogEvents({ world, runId: session.runId })).toEqual([]);
  });

  test('allows Output.text() even when capabilities.structuredOutput is false', async () => {
    const world = new InMemoryWorld();
    const observedSettings: Array<unknown> = [];
    const customHarness: HarnessV2 = {
      specificationVersion: 'harness-v2',
      harnessId: 'text-only-v2',
      builtinTools: {},
      capabilities: { ...defaultCapabilities, structuredOutput: false },
      async drive({ context }) {
        const prompts = context.log
          .getUndeliveredSubmissions()
          .filter(s => s.data.type === 'prompt');
        if (prompts.length === 0) return;
        const prompt = prompts.at(-1)!;
        if (prompt.data.type === 'prompt') {
          observedSettings.push(prompt.data.settings);
        }
        await context.effect({
          key: 'model-0',
          name: 'model',
          replay: 'safe',
          input: {},
          deliveredSubmissionIds: prompts.map(p => p.id),
          fn: async ({ emit }) => {
            emit({ type: 'text-start', id: 'text-1' });
            emit({ type: 'text-delta', id: 'text-1', delta: 'plain text' });
            emit({ type: 'text-end', id: 'text-1' });
            return 'ok';
          },
        });
        const usage = {
          inputTokens: {
            total: 1,
            noCache: 1,
            cacheRead: 0,
            cacheWrite: 0,
          },
          outputTokens: { total: 1, text: 1, reasoning: 0 },
        };
        await context.finishStep({
          stepNumber: 0,
          finishReason: { unified: 'stop', raw: 'stop' },
          usage,
        });
        await context.finishTurn({
          finishReason: { unified: 'stop', raw: 'stop' },
          totalUsage: usage,
        });
      },
    };
    const agent = new HarnessAgent({
      harness: customHarness,
      output: Output.text(),
      world,
      getSandboxSession,
    });
    const session = await agent.createSession({ sandboxId: 'sandbox-1' });

    const result = await agent.generate({ session, prompt: 'hello' });
    expect(result.text).toBe('plain text');
    expect(result.output).toBe('plain text');
    expect(observedSettings[0]).toMatchObject({
      responseFormat: { type: 'text' },
    });
  });

  test('persists responseFormat on turn settings and parses output, partialOutputStream, and generate() output', async () => {
    const world = new InMemoryWorld();
    const observedSettings: Array<unknown> = [];
    const output = Output.object({
      name: 'recipe',
      description: 'A recipe object',
      schema: z.object({
        name: z.string(),
        servings: z.number(),
      }),
    });
    const customHarness: HarnessV2 = {
      specificationVersion: 'harness-v2',
      harnessId: 'structured-v2',
      builtinTools: {},
      capabilities: { ...defaultCapabilities, structuredOutput: true },
      async drive({ context }) {
        const prompts = context.log
          .getUndeliveredSubmissions()
          .filter(s => s.data.type === 'prompt');
        if (prompts.length === 0) return;
        const prompt = prompts.at(-1)!;
        if (prompt.data.type === 'prompt') {
          observedSettings.push(prompt.data.settings);
        }
        await context.effect({
          key: 'model-0',
          name: 'model',
          replay: 'safe',
          input: {},
          deliveredSubmissionIds: prompts.map(p => p.id),
          fn: async ({ emit }) => {
            emit({ type: 'text-start', id: 'text-1' });
            emit({
              type: 'text-delta',
              id: 'text-1',
              delta: '{"name":"Lasagna",',
            });
            emit({
              type: 'text-delta',
              id: 'text-1',
              delta: '"servings":6}',
            });
            emit({ type: 'text-end', id: 'text-1' });
            return 'ok';
          },
        });
        const usage = {
          inputTokens: {
            total: 10,
            noCache: 10,
            cacheRead: 0,
            cacheWrite: 0,
          },
          outputTokens: { total: 5, text: 5, reasoning: 0 },
        };
        await context.finishStep({
          stepNumber: 0,
          finishReason: { unified: 'stop', raw: 'stop' },
          usage,
        });
        await context.finishTurn({
          finishReason: { unified: 'stop', raw: 'stop' },
          totalUsage: usage,
        });
      },
    };
    const agent = new HarnessAgent({
      harness: customHarness,
      output,
      world,
      getSandboxSession,
    });
    const session = await agent.createSession({ sandboxId: 'sandbox-1' });

    const streamResult = await agent.stream({ session, prompt: 'recipe' });
    const partials: Array<unknown> = [];
    for await (const partial of streamResult.partialOutputStream) {
      partials.push(partial);
    }

    expect(partials.length).toBeGreaterThan(0);
    expect(partials.at(-1)).toEqual({ name: 'Lasagna', servings: 6 });
    await expect(streamResult.output).resolves.toEqual({
      name: 'Lasagna',
      servings: 6,
    });
    expect(observedSettings[0]).toMatchObject({
      responseFormat: {
        type: 'json',
        name: 'recipe',
        description: 'A recipe object',
        schema: expect.objectContaining({
          type: 'object',
          properties: expect.objectContaining({
            name: expect.objectContaining({ type: 'string' }),
            servings: expect.objectContaining({ type: 'number' }),
          }),
        }),
      },
    });

    const session2 = await agent.createSession({ sandboxId: 'sandbox-2' });
    const genResult = await agent.generate({
      session: session2,
      prompt: 'recipe',
    });
    expect(genResult.output).toEqual({ name: 'Lasagna', servings: 6 });
  });

  test('streams elementStream when using Output.array()', async () => {
    const world = new InMemoryWorld();
    const output = Output.array({
      element: z.object({ title: z.string() }),
    });
    const customHarness: HarnessV2 = {
      specificationVersion: 'harness-v2',
      harnessId: 'array-v2',
      builtinTools: {},
      capabilities: { ...defaultCapabilities, structuredOutput: true },
      async drive({ context }) {
        const prompts = context.log
          .getUndeliveredSubmissions()
          .filter(s => s.data.type === 'prompt');
        if (prompts.length === 0) return;
        await context.effect({
          key: 'model-0',
          name: 'model',
          replay: 'safe',
          input: {},
          deliveredSubmissionIds: prompts.map(p => p.id),
          fn: async ({ emit }) => {
            emit({ type: 'text-start', id: 'text-1' });
            emit({
              type: 'text-delta',
              id: 'text-1',
              delta: '{"elements":[{"title":"One"},',
            });
            emit({
              type: 'text-delta',
              id: 'text-1',
              delta: '{"title":"Two"}]}',
            });
            emit({ type: 'text-end', id: 'text-1' });
            return 'ok';
          },
        });
        const usage = {
          inputTokens: {
            total: 10,
            noCache: 10,
            cacheRead: 0,
            cacheWrite: 0,
          },
          outputTokens: { total: 5, text: 5, reasoning: 0 },
        };
        await context.finishStep({
          stepNumber: 0,
          finishReason: { unified: 'stop', raw: 'stop' },
          usage,
        });
        await context.finishTurn({
          finishReason: { unified: 'stop', raw: 'stop' },
          totalUsage: usage,
        });
      },
    };
    const agent = new HarnessAgent({
      harness: customHarness,
      output,
      world,
      getSandboxSession,
    });
    const session = await agent.createSession({ sandboxId: 'sandbox-1' });

    const streamResult = await agent.stream({ session, prompt: 'list items' });
    const elements: Array<{ title: string }> = [];
    for await (const element of streamResult.elementStream) {
      elements.push(element);
    }

    expect(elements).toEqual([{ title: 'One' }, { title: 'Two' }]);
    await expect(streamResult.output).resolves.toEqual([
      { title: 'One' },
      { title: 'Two' },
    ]);
  });

  test('enforces builtinToolApprovalPolicy across executeBuiltinTool and gateBuiltinTool', async () => {
    const world = new InMemoryWorld();
    const outcomes: Record<string, string> = Object.create(null);
    const customHarness: HarnessV2 = {
      specificationVersion: 'harness-v2',
      harnessId: 'builtin-policy-test',
      capabilities: {
        vision: false,
        steering: false,
        structuredOutput: false,
        manualCompaction: false,
        browserRuntime: false,
        builtinToolFiltering: false,
        providerOptions: false,
      },
      builtinTools: {
        read: {
          type: 'harness-builtin',
          description: 'Read a file.',
          inputSchema: z.object({ path: z.string() }),
          canonicalTool: {
            kind: 'readFile',
            getFilePath: input => (input as { path: string }).path,
          },
        },
        bash: {
          type: 'harness-builtin',
          description: 'Run a shell command.',
          inputSchema: z.object({ command: z.string() }),
          canonicalTool: {
            kind: 'shell',
            getCommand: input => (input as { command: string }).command,
          },
        },
      },
      async drive({ context }) {
        const prompts = context.log.getUndeliveredSubmissions();
        if (prompts.length > 0 && context.log.getCurrentTurn() == null) {
          await context.effect({
            key: 'turn-start',
            name: 'turn.start',
            replay: 'never',
            input: {},
            deliveredSubmissionIds: prompts.map(p => p.id),
            fn: async () => 'started',
          });
        }

        const usage = {
          inputTokens: { total: 5, noCache: 5, cacheRead: 0, cacheWrite: 0 },
          outputTokens: { total: 2, text: 2, reasoning: 0 },
        };

        const envRead = await context.executeBuiltinTool({
          toolCallId: 'call-env',
          toolName: 'read',
          input: { path: '.env' },
          execute: async () => ({ raw: 'SECRET' }),
        });
        outcomes.envRead = envRead.type;

        const srcRead = await context.executeBuiltinTool({
          toolCallId: 'call-src',
          toolName: 'read',
          input: { path: 'src/index.ts' },
          execute: async () => ({ raw: 'export {}' }),
        });
        outcomes.srcRead = srcRead.type;

        const bashGate = await context.gateBuiltinTool({
          toolCallId: 'call-bash',
          toolName: 'bash',
          input: { command: 'rm -rf dist' },
        });
        outcomes.bashGate = bashGate.type;
        if (bashGate.type === 'suspended') {
          await context.finishStep({
            stepNumber: 0,
            finishReason: { unified: 'tool-calls', raw: 'tool-calls' },
            usage,
          });
          return;
        }
        if (bashGate.type === 'approved') {
          await bashGate.result({ raw: 'done' });
        }

        await context.finishStep({
          stepNumber: 1,
          finishReason: { unified: 'stop', raw: 'stop' },
          usage,
        });
        await context.finishTurn({
          finishReason: { unified: 'stop', raw: 'stop' },
          totalUsage: usage,
        });
      },
    };

    const agent = new HarnessAgent({
      harness: customHarness,
      world,
      getSandboxSession,
      builtinToolApprovalPolicy: {
        status: 'user-approval',
        overrides: {
          fileReads: {
            status: 'user-approval',
            rules: [
              { path: '$WORKDIR/**', status: 'approved' },
              { path: '/**/.env*', status: 'denied' },
            ],
          },
          bashCommands: {
            status: 'user-approval',
            rules: [{ prefix: ['git', 'status'], status: 'approved' }],
          },
        },
      },
    });
    const session = await agent.createSession({ sandboxId: 'sandbox-1' });

    const first = await agent.generate({ session, prompt: 'check files' });
    expect(outcomes.envRead).toBe('denied');
    expect(outcomes.srcRead).toBe('result');
    expect(outcomes.bashGate).toBe('suspended');

    const pendingApproval = first.content.find(
      part =>
        part.type === 'tool-approval-request' &&
        part.toolCall.toolCallId === 'call-bash',
    );
    expect(pendingApproval).toBeDefined();
    if (pendingApproval?.type !== 'tool-approval-request') {
      throw new Error('Expected pending approval request for call-bash');
    }

    await agent.generate({
      session,
      messages: [
        {
          role: 'tool',
          content: [
            {
              type: 'tool-approval-response',
              approvalId: pendingApproval.approvalId,
              approved: true,
            },
          ],
        },
      ],
    });
    expect(outcomes.bashGate).toBe('approved');
  });

  test('fences concurrent drives from separate agents on the same World so only one runs', async () => {
    const baseWorld = new InMemoryWorld();
    let releaseListBarrier: (() => void) | undefined;
    let waitingLists = 0;
    const listBarrier = new Promise<void>(resolve => {
      releaseListBarrier = resolve;
    });
    const bothEnteredList = new Promise<void>(resolve => {
      const originalList = baseWorld.events.list.bind(baseWorld.events);
      baseWorld.events.list = async params => {
        const result = await originalList(params);
        if (result.data.length === 3 && waitingLists < 2) {
          waitingLists++;
          if (waitingLists >= 2) resolve();
          await listBarrier;
        }
        return result;
      };
    });

    const startedDrives: string[] = [];
    const worldA = new Proxy(baseWorld, {});
    const worldB = new Proxy(baseWorld, {});
    const getSandboxSession = async () => createMockSandboxSession();
    const agentA = new HarnessAgent({
      harness: createFakeHarness({
        beforeModel: async () => {
          startedDrives.push('A');
        },
      }),
      world: worldA,
      getSandboxSession,
    });
    const agentB = new HarnessAgent({
      harness: createFakeHarness({
        beforeModel: async () => {
          startedDrives.push('B');
        },
      }),
      world: worldB,
      getSandboxSession,
    });
    const session = await agentA.createSession({ sandboxId: 'sandbox-1' });
    await agentA.prompt({ session, prompt: 'hello' });

    const driveA = agentA.drive({ session });
    const driveB = agentB.drive({ session });
    await bothEnteredList;
    releaseListBarrier?.();

    const outcomes = await Promise.all([driveA, driveB]);
    expect(outcomes.sort()).toEqual(['ran', 'skipped']);
    expect(startedDrives).toHaveLength(1);

    const events = await readLogEvents({
      world: baseWorld,
      runId: session.runId,
      types: ['drive-start', 'drive-error'],
    });
    expect(events.filter(event => event.type === 'drive-start')).toHaveLength(
      1,
    );
    expect(events.filter(event => event.type === 'drive-error')).toHaveLength(
      0,
    );
  });

  test('stops a stalled drive cleanly when a takeover drive supersedes its World log fence', async () => {
    const world = new InMemoryWorld();
    const stalledEntered = new DelayedPromise<void>();
    const releaseStalled = new DelayedPromise<void>();
    let stalledAbortSignal: AbortSignal | undefined;
    let stalledSecondEffectRan = false;

    const stalledHarness: HarnessV2 = {
      specificationVersion: 'harness-v2',
      harnessId: 'stalled-harness',
      builtinTools: {},
      capabilities: defaultCapabilities,
      async drive({ context }) {
        const prompt = context.log.getUndeliveredSubmissions()[0];
        if (!prompt) return;
        await context.effect({
          key: 'step-1',
          name: 'model',
          replay: 'safe',
          input: null,
          deliveredSubmissionIds: [prompt.id],
          fn: async ({ abortSignal }) => {
            stalledAbortSignal = abortSignal;
            return 'first-ok';
          },
        });
        stalledEntered.resolve();
        await releaseStalled.promise;
        await context.effect({
          key: 'step-2',
          name: 'tool',
          replay: 'never',
          input: null,
          fn: async () => {
            stalledSecondEffectRan = true;
            return 'should-not-run';
          },
        });
      },
    };

    const takeoverHarness: HarnessV2 = {
      specificationVersion: 'harness-v2',
      harnessId: 'takeover-harness',
      builtinTools: {},
      capabilities: defaultCapabilities,
      async drive({ context }) {
        const prompt = context.log.getUndeliveredSubmissions()[0];
        if (!prompt) return;
        await context.effect({
          key: 'step-1',
          name: 'model',
          replay: 'safe',
          input: null,
          deliveredSubmissionIds: [prompt.id],
          fn: async () => 'first-ok',
        });
        await context.effect({
          key: 'step-2',
          name: 'tool',
          replay: 'never',
          input: null,
          fn: async () => 'takeover-ok',
        });
        await context.finishStep({ stepNumber: 0, finishReason, usage });
        await context.finishTurn({ finishReason, totalUsage: usage });
      },
    };

    const stalledWorld = new Proxy(world, {});
    const takeoverWorld = new Proxy(world, {});
    const getSandboxSession = async () => createMockSandboxSession();
    const stalledAgent = new HarnessAgent({
      harness: stalledHarness,
      world: stalledWorld,
      getSandboxSession,
    });
    const takeoverAgent = new HarnessAgent({
      harness: takeoverHarness,
      world: takeoverWorld,
      getSandboxSession,
    });
    const session = await stalledAgent.createSession({
      sandboxId: 'sandbox-1',
    });
    await stalledAgent.prompt({ session, prompt: 'work' });

    const stalledDrive = stalledAgent.drive({ session });
    await stalledEntered.promise;

    await expect(takeoverAgent.drive({ session })).resolves.toBe('ran');

    releaseStalled.resolve();
    await expect(stalledDrive).resolves.toBe('skipped');
    expect(stalledSecondEffectRan).toBe(false);
    expect(stalledAbortSignal?.aborted).toBe(true);

    const driveErrors = await readLogEvents({
      world,
      runId: session.runId,
      types: ['drive-error'],
    });
    expect(driveErrors).toHaveLength(0);
  });
});

describe('HarnessAgent v2 prepareCall, callOptionsSchema, and runtimeContext', () => {
  test('attaches configured runtimeContext to generate(), stream(), and readStream() steps', async () => {
    const world = new InMemoryWorld();
    const runtimeContext = { tenantId: 'tenant-1', trace: () => 'live' };
    const agent = new HarnessAgent({
      harness: createFakeHarness(),
      world,
      getSandboxSession,
      runtimeContext,
    });
    const session = await agent.createSession({ sandboxId: 'sandbox-1' });

    const generated = await agent.generate({ session, prompt: 'hello' });
    expect(generated.finalStep.runtimeContext).toBe(runtimeContext);

    const streamed = await agent.stream({ session, prompt: 'again' });
    await streamed.consumeStream();
    expect((await streamed.finalStep).runtimeContext).toBe(runtimeContext);

    const read = await agent.readStream({ session });
    await read.consumeStream();
    expect((await read.finalStep).runtimeContext).toBe(runtimeContext);
  });

  test('validates call options with callOptionsSchema and prepares per-turn settings including reasoning and mcpServers', async () => {
    const observedSettings: Array<Record<string, unknown>> = [];
    const observedAdapterSubmissions: Array<Record<string, unknown>> = [];
    const observedToolContexts: Array<string> = [];
    const observedDescriptions: Array<string | undefined> = [];

    const harness: HarnessV2 = {
      specificationVersion: 'harness-v2',
      harnessId: 'prepare-call-harness',
      capabilities: {
        vision: false,
        structuredOutput: false,
        steering: false,
        manualCompaction: false,
        browserRuntime: false,
        builtinToolFiltering: false,
        providerOptions: false,
      },
      builtinTools: {},
      async drive({ context }) {
        const prompt = context.log
          .getUndeliveredSubmissions()
          .find(submission => submission.data.type === 'prompt');
        if (prompt == null || prompt.data.type !== 'prompt') return;
        observedAdapterSubmissions.push(prompt.data);
        observedSettings.push(prompt.data.settings);
        observedDescriptions.push(
          prompt.data.settings.activeTools[0]?.description,
        );

        await context.effect({
          key: `model:${prompt.id}`,
          name: 'model',
          replay: 'safe',
          input: null,
          deliveredSubmissionIds: [prompt.id],
          fn: async () => 'ok',
        });
        await context.executeHostTool({
          toolCallId: `call:${prompt.id}`,
          toolName: 'greet',
          input: { name: 'world' },
        });
        await context.finishStep({ stepNumber: 0, finishReason, usage });
        await context.finishTurn({ finishReason, totalUsage: usage });
      },
    };

    const callOptionsSchema = z.object({
      tenantId: z.string().min(1),
      reasoning: z.enum(['low', 'high']),
      mcpUrl: z.string().url(),
    });

    const agent = new HarnessAgent({
      harness,
      world: new InMemoryWorld(),
      getSandboxSession,
      model: 'default-model',
      reasoning: 'low',
      instructions: 'default instructions',
      skills: [
        { name: 'base-skill', description: 'base', content: 'base content' },
      ],
      mcpServers: {
        base: { url: 'https://base.example/mcp' },
      },
      tools: {
        greet: tool({
          description: ({ context }) => `Greet for ${context.label}`,
          contextSchema: z.object({ label: z.string() }),
          inputSchema: z.object({ name: z.string() }),
          execute: async ({ name }, { context }) => {
            observedToolContexts.push(context.label);
            return `hi ${name}`;
          },
        }),
      },
      toolsContext: { greet: { label: 'default-label' } },
      runtimeContext: { tenantId: 'default', label: 'default' },
      callOptionsSchema,
      prepareCall: ({ options, ...rest }) => ({
        ...rest,
        model: `model-${options.tenantId}`,
        reasoning: options.reasoning,
        instructions: {
          role: 'system',
          content: `Instructions for ${options.tenantId}`,
        },
        skills: [
          {
            name: `skill-${options.tenantId}`,
            description: 'dynamic',
            content: 'dynamic content',
          },
        ],
        mcpServers: {
          tenant: {
            url: options.mcpUrl,
            headers: { 'x-tenant': options.tenantId },
          },
        },
        toolsContext: { greet: { label: `ctx-${options.tenantId}` } },
        runtimeContext: {
          tenantId: options.tenantId,
          label: `rt-${options.tenantId}`,
        },
        prompt: `Prepared: ${String(rest.prompt)}`,
      }),
    });

    const session = await agent.createSession({ sandboxId: 'sandbox-1' });

    await expect(
      agent.generate({
        session,
        prompt: 'invalid',
        options: {
          tenantId: '',
          reasoning: 'high',
          mcpUrl: 'https://tenant.example/mcp',
        },
      }),
    ).rejects.toThrow();
    expect(observedSettings).toHaveLength(0);

    const result = await agent.generate({
      session,
      prompt: 'hello',
      options: {
        tenantId: 'acme',
        reasoning: 'high',
        mcpUrl: 'https://acme.example/mcp',
      },
    });

    expect(result.finalStep.runtimeContext).toEqual({
      tenantId: 'acme',
      label: 'rt-acme',
    });
    expect(observedToolContexts).toEqual(['ctx-acme']);
    expect(observedDescriptions).toEqual(['Greet for ctx-acme']);
    expect(observedSettings).toEqual([
      {
        model: 'model-acme',
        reasoning: 'high',
        instructions: 'Instructions for acme',
        skills: [
          {
            name: 'skill-acme',
            description: 'dynamic',
            content: 'dynamic content',
          },
        ],
        mcpServers: {
          tenant: {
            url: 'https://acme.example/mcp',
            headers: { 'x-tenant': 'acme' },
          },
        },
        activeTools: [
          expect.objectContaining({
            name: 'greet',
            description: 'Greet for ctx-acme',
          }),
        ],
      },
    ]);
    expect(observedAdapterSubmissions[0]).not.toHaveProperty('callInput');
  });

  test('re-derives toolsContext and runtimeContext across processes via prompt(), drive(), and readStream()', async () => {
    const world = new InMemoryWorld();
    const observedToolContexts: Array<string> = [];
    const seenTransforms: Array<string> = [];

    const makeHarness = (): HarnessV2 => ({
      specificationVersion: 'harness-v2',
      harnessId: 'durable-prepare-harness',
      capabilities: {
        vision: false,
        structuredOutput: false,
        steering: false,
        manualCompaction: false,
        browserRuntime: false,
        builtinToolFiltering: false,
        providerOptions: false,
      },
      builtinTools: {},
      async drive({ context }) {
        const prompt = context.log
          .getUndeliveredSubmissions()
          .find(submission => submission.data.type === 'prompt');
        if (prompt == null || prompt.data.type !== 'prompt') return;

        await context.effect({
          key: `model:${prompt.id}`,
          name: 'model',
          replay: 'safe',
          input: null,
          deliveredSubmissionIds: [prompt.id],
          fn: async () => 'ok',
        });
        await context.executeHostTool({
          toolCallId: `call:${prompt.id}`,
          toolName: 'lookup',
          input: {},
        });
        await context.finishStep({ stepNumber: 0, finishReason, usage });
        await context.finishTurn({ finishReason, totalUsage: usage });
      },
    });

    const createAgent = () =>
      new HarnessAgent({
        id: 'durable-prepare-agent',
        harness: makeHarness(),
        world,
        getSandboxSession,
        tools: {
          lookup: tool({
            contextSchema: z.object({ token: z.string() }),
            inputSchema: z.object({}),
            execute: async (_input, { context }) => {
              observedToolContexts.push(context.token);
              return 'found';
            },
          }),
        },
        toolsContext: { lookup: { token: 'default' } },
        runtimeContext: { requestId: 'default', helper: () => 'default' },
        callOptionsSchema: z.object({ requestId: z.string() }),
        prepareCall: ({ options, ...rest }) => {
          const getHelper = () => `helper-${options.requestId}`;
          seenTransforms.push(getHelper());
          return {
            ...rest,
            toolsContext: { lookup: { token: `secret-${options.requestId}` } },
            runtimeContext: {
              requestId: options.requestId,
              helper: getHelper,
            },
          };
        },
      });

    const submitterAgent = createAgent();
    const session = await submitterAgent.createSession({
      sandboxId: 'sandbox-1',
    });
    await submitterAgent.prompt({
      session,
      prompt: 'run in worker',
      options: { requestId: 'req-42' },
    });

    const workerAgent = createAgent();
    const restoredSession = await workerAgent.createSession({
      runId: session.runId,
    });
    await expect(workerAgent.drive({ session: restoredSession })).resolves.toBe(
      'ran',
    );
    expect(observedToolContexts).toEqual(['secret-req-42']);

    const readerAgent = createAgent();
    const readerSession = await readerAgent.createSession({
      runId: session.runId,
    });
    const stream = await readerAgent.readStream({ session: readerSession });
    await stream.consumeStream();
    const finalStep = await stream.finalStep;
    expect(finalStep.runtimeContext.requestId).toBe('req-42');
    expect(finalStep.runtimeContext.helper()).toBe('helper-req-42');
    expect(seenTransforms).toEqual([
      'helper-req-42',
      'helper-req-42',
      'helper-req-42',
    ]);
  });

  test("passes a toolApproval function each turn's prepared contexts", async () => {
    const execute = vi.fn(async () => 'sunny');
    const observedOutputs: unknown[] = [];
    const observedContexts: unknown[] = [];

    const harness: HarnessV2 = {
      specificationVersion: 'harness-v2',
      harnessId: 'tool-approval-harness',
      capabilities: {
        vision: false,
        structuredOutput: false,
        steering: false,
        manualCompaction: false,
        browserRuntime: false,
        builtinToolFiltering: false,
        providerOptions: false,
      },
      builtinTools: {},
      async drive({ context }) {
        const prompt = context.log
          .getUndeliveredSubmissions()
          .find(submission => submission.data.type === 'prompt');
        if (prompt == null) return;

        await context.effect({
          key: `model:${prompt.id}`,
          name: 'model',
          replay: 'safe',
          input: null,
          deliveredSubmissionIds: [prompt.id],
          fn: async () => 'ok',
        });
        observedOutputs.push(
          await context.executeHostTool({
            toolCallId: `call:${prompt.id}`,
            toolName: 'weather',
            input: { city: 'Paris' },
          }),
        );
        await context.finishStep({ stepNumber: 0, finishReason, usage });
        await context.finishTurn({ finishReason, totalUsage: usage });
      },
    };

    const agent = new HarnessAgent({
      harness,
      world: new InMemoryWorld(),
      getSandboxSession,
      tools: {
        weather: tool({
          inputSchema: z.object({ city: z.string() }),
          contextSchema: z.object({ userId: z.string() }),
          execute,
        }),
      },
      toolsContext: { weather: { userId: 'default' } },
      runtimeContext: { role: 'admin' },
      callOptionsSchema: z.object({
        userId: z.string(),
        role: z.enum(['admin', 'member']),
      }),
      prepareCall: ({ options, ...rest }) => ({
        ...rest,
        toolsContext: { weather: { userId: options.userId } },
        runtimeContext: { role: options.role },
      }),
      toolApproval: ({ runtimeContext, toolsContext }) => {
        observedContexts.push({ runtimeContext, toolsContext });
        return runtimeContext.role === 'admin'
          ? 'approved'
          : { type: 'denied', reason: 'Admins only' };
      },
    });
    const session = await agent.createSession({ sandboxId: 'sandbox-1' });

    await agent.generate({
      session,
      prompt: 'first',
      options: { userId: 'user-1', role: 'admin' },
    });
    await agent.generate({
      session,
      prompt: 'second',
      options: { userId: 'user-2', role: 'member' },
    });

    expect(observedContexts).toEqual([
      {
        runtimeContext: { role: 'admin' },
        toolsContext: { weather: { userId: 'user-1' } },
      },
      {
        runtimeContext: { role: 'member' },
        toolsContext: { weather: { userId: 'user-2' } },
      },
    ]);
    expect(observedOutputs).toEqual([
      { type: 'result', value: { raw: 'sunny' } },
      { type: 'denied', reason: 'The tool call was denied: Admins only' },
    ]);
    expect(execute).toHaveBeenCalledTimes(1);
  });

  test('passes a toolApproval function the contexts its tool runs with', async () => {
    let invocations = 0;
    const approvalInvocations: unknown[][] = [];
    const toolInvocations: unknown[] = [];

    const harness: HarnessV2 = {
      specificationVersion: 'harness-v2',
      harnessId: 'tool-approval-context-harness',
      capabilities: {
        vision: false,
        structuredOutput: false,
        steering: false,
        manualCompaction: false,
        browserRuntime: false,
        builtinToolFiltering: false,
        providerOptions: false,
      },
      builtinTools: {},
      async drive({ context }) {
        const prompt = context.log
          .getUndeliveredSubmissions()
          .find(submission => submission.data.type === 'prompt');
        if (prompt == null) return;

        await context.effect({
          key: `model:${prompt.id}`,
          name: 'model',
          replay: 'safe',
          input: null,
          deliveredSubmissionIds: [prompt.id],
          fn: async () => 'ok',
        });
        await context.executeHostTool({
          toolCallId: `call:${prompt.id}`,
          toolName: 'weather',
          input: { city: 'Paris' },
        });
        await context.finishStep({ stepNumber: 0, finishReason, usage });
        await context.finishTurn({ finishReason, totalUsage: usage });
      },
    };

    const agent = new HarnessAgent({
      harness,
      world: new InMemoryWorld(),
      getSandboxSession,
      tools: {
        weather: tool({
          inputSchema: z.object({ city: z.string() }),
          contextSchema: z.object({ invocation: z.number() }),
          execute: async (_input, { context }) => {
            toolInvocations.push(context.invocation);
            return 'sunny';
          },
        }),
      },
      toolsContext: { weather: { invocation: 0 } },
      prepareCall: call => {
        invocations++;
        return {
          ...call,
          toolsContext: { weather: { invocation: invocations } },
          runtimeContext: { invocation: invocations },
        };
      },
      toolApproval: ({ runtimeContext, toolsContext }) => {
        approvalInvocations.push([
          runtimeContext.invocation,
          toolsContext.weather.invocation,
        ]);
        return 'approved';
      },
    });
    const session = await agent.createSession({ sandboxId: 'sandbox-1' });

    await agent.generate({ session, prompt: 'hello' });

    expect(approvalInvocations).toHaveLength(1);
    const [[runtimeInvocation, toolsInvocation]] = approvalInvocations;
    expect(toolsInvocation).toBe(runtimeInvocation);
    expect(toolInvocations).toEqual([runtimeInvocation]);
  });

  test('clears runtimeContext to empty object when prepareCall returns undefined', async () => {
    const agent = new HarnessAgent({
      harness: createFakeHarness(),
      world: new InMemoryWorld(),
      getSandboxSession,
      runtimeContext: { tenantId: 'configured' },
      prepareCall: call => ({ ...call, runtimeContext: undefined }),
    });
    const session = await agent.createSession({ sandboxId: 'sandbox-1' });

    const result = await agent.generate({ session, prompt: 'clear it' });
    expect(result.finalStep.runtimeContext).toEqual({});
  });

  test('rejects overriding tools or returning tool continuations from prepareCall', async () => {
    const extraTool = tool({
      inputSchema: z.object({}),
      execute: async () => 'nope',
    });
    const agentWithToolOverride = new HarnessAgent({
      harness: createFakeHarness(),
      world: new InMemoryWorld(),
      getSandboxSession,
      prepareCall: call => ({
        ...call,
        tools: { extra: extraTool },
      }),
    });
    const session1 = await agentWithToolOverride.createSession({
      sandboxId: 'sandbox-1',
    });
    await expect(
      agentWithToolOverride.generate({ session: session1, prompt: 'hi' }),
    ).rejects.toThrow(
      'HarnessAgent: `prepareCall` cannot override `tools` with HarnessV2.',
    );

    const agentWithContinuation = new HarnessAgent({
      harness: createFakeHarness(),
      world: new InMemoryWorld(),
      getSandboxSession,
      prepareCall: call => ({
        ...call,
        prompt: undefined,
        messages: [
          {
            role: 'tool',
            content: [
              {
                type: 'tool-approval-response',
                approvalId: 'approval-1',
                approved: true,
              },
            ],
          },
        ],
      }),
    });
    const session2 = await agentWithContinuation.createSession({
      sandboxId: 'sandbox-1',
    });
    await expect(
      agentWithContinuation.generate({ session: session2, prompt: 'hi' }),
    ).rejects.toThrow(
      'HarnessAgent.prepareCall must return a fresh user prompt, not a tool continuation.',
    );
  });

  test('rejects toolsContext and runtimeContext on createSession()', async () => {
    const agent = new HarnessAgent({
      harness: createFakeHarness(),
      world: new InMemoryWorld(),
      getSandboxSession,
    });

    await expect(
      agent.createSession({
        sandboxId: 'sandbox-1',
        toolsContext: {},
      } as Parameters<typeof agent.createSession>[0]),
    ).rejects.toThrow(
      'HarnessAgent.createSession: `toolsContext` is not supported with HarnessV2.',
    );

    await expect(
      agent.createSession({
        sandboxId: 'sandbox-1',
        runtimeContext: {},
      } as Parameters<typeof agent.createSession>[0]),
    ).rejects.toThrow(
      'HarnessAgent.createSession: `runtimeContext` is not supported with HarnessV2.',
    );
  });
});

describe('HarnessAgent v2 activeTools and inactiveTools', () => {
  const builtinTools = {
    read: {
      type: 'harness-builtin' as const,
      description: 'Read a file.',
      inputSchema: z.object({ path: z.string() }),
      replay: 'safe' as const,
    },
    bash: {
      type: 'harness-builtin' as const,
      description: 'Run a shell command.',
      inputSchema: z.object({ command: z.string() }),
      replay: 'never' as const,
    },
  };

  const userTools = {
    weather: tool({
      description: 'Get weather.',
      inputSchema: z.object({ city: z.string() }),
      execute: async () => 'sunny',
    }),
    search: tool({
      description: 'Search docs.',
      inputSchema: z.object({ query: z.string() }),
      execute: async () => 'found',
    }),
  };

  test('filters host tools into settings.activeTools and built-in tools into settings.activeBuiltinToolNames', async () => {
    const observed: Array<{
      activeTools: ReadonlyArray<string>;
      activeBuiltinToolNames?: ReadonlyArray<string>;
    }> = [];

    const filteringHarness: HarnessV2<typeof builtinTools> = {
      specificationVersion: 'harness-v2',
      harnessId: 'filtering-harness',
      capabilities: {
        vision: false,
        steering: false,
        structuredOutput: false,
        manualCompaction: false,
        browserRuntime: false,
        builtinToolFiltering: true,
        providerOptions: false,
      },
      builtinTools,
      async drive({ context }) {
        const prompt = context.log
          .getUndeliveredSubmissions()
          .find(submission => submission.data.type === 'prompt');
        if (prompt == null || prompt.data.type !== 'prompt') return;
        observed.push({
          activeTools: prompt.data.settings.activeTools.map(spec => spec.name),
          activeBuiltinToolNames: prompt.data.settings.activeBuiltinToolNames,
        });
        await context.effect({
          key: `model:${prompt.id}`,
          name: 'model',
          replay: 'safe',
          input: null,
          deliveredSubmissionIds: [prompt.id],
          fn: async () => 'ok',
        });
        await context.finishStep({ stepNumber: 0, finishReason, usage });
        await context.finishTurn({ finishReason, totalUsage: usage });
      },
    };

    const allowAgent = new HarnessAgent({
      harness: filteringHarness,
      world: new InMemoryWorld(),
      getSandboxSession,
      tools: userTools,
      activeTools: ['weather', 'read'],
    });
    const session1 = await allowAgent.createSession({ sandboxId: 'sandbox-1' });
    await allowAgent.generate({ session: session1, prompt: 'turn 1' });

    const denyAgent = new HarnessAgent({
      harness: filteringHarness,
      world: new InMemoryWorld(),
      getSandboxSession,
      tools: userTools,
      inactiveTools: ['bash', 'search'],
    });
    const session2 = await denyAgent.createSession({ sandboxId: 'sandbox-2' });
    await denyAgent.generate({ session: session2, prompt: 'turn 2' });

    expect(observed).toEqual([
      { activeTools: ['weather'], activeBuiltinToolNames: ['read'] },
      { activeTools: ['weather'], activeBuiltinToolNames: ['read'] },
    ]);
  });

  test('forwards deferLoading: true onto HarnessV2ToolSpec and omits it when false or undefined', async () => {
    const observedTools: Array<
      ReadonlyArray<{
        name: string;
        description?: string;
        deferLoading?: boolean;
      }>
    > = [];

    const deferHarness: HarnessV2 = {
      specificationVersion: 'harness-v2',
      harnessId: 'defer-harness',
      capabilities: {
        vision: false,
        steering: false,
        structuredOutput: false,
        manualCompaction: false,
        browserRuntime: false,
        builtinToolFiltering: false,
        providerOptions: false,
      },
      builtinTools: {},
      async drive({ context }) {
        const prompt = context.log
          .getUndeliveredSubmissions()
          .find(submission => submission.data.type === 'prompt');
        if (prompt == null || prompt.data.type !== 'prompt') return;
        observedTools.push(
          prompt.data.settings.activeTools.map(spec => ({
            name: spec.name,
            ...(spec.description !== undefined && {
              description: spec.description,
            }),
            ...(Object.hasOwn(spec, 'deferLoading') && {
              deferLoading: spec.deferLoading,
            }),
          })),
        );
        await context.effect({
          key: `model:${prompt.id}`,
          name: 'model',
          replay: 'safe',
          input: null,
          deliveredSubmissionIds: [prompt.id],
          fn: async () => 'ok',
        });
        await context.finishStep({ stepNumber: 0, finishReason, usage });
        await context.finishTurn({ finishReason, totalUsage: usage });
      },
    };

    const agent = new HarnessAgent({
      harness: deferHarness,
      world: new InMemoryWorld(),
      getSandboxSession,
      tools: {
        deferredStatic: tool({
          deferLoading: true,
          description: 'Static deferred tool.',
          inputSchema: z.object({ query: z.string() }),
          execute: async () => 'ok',
        }),
        deferredDynamic: tool({
          deferLoading: true,
          description: () => 'Dynamic deferred tool.',
          inputSchema: z.object({ query: z.string() }),
          execute: async () => 'ok',
        }),
        eagerExplicit: tool({
          deferLoading: false,
          description: 'Explicitly eager tool.',
          inputSchema: z.object({}),
          execute: async () => 'ok',
        }),
        eagerDefault: tool({
          description: 'Default eager tool.',
          inputSchema: z.object({}),
          execute: async () => 'ok',
        }),
      },
    });

    const session = await agent.createSession({ sandboxId: 'sandbox-1' });
    await agent.generate({ session, prompt: 'test deferLoading' });

    expect(observedTools).toEqual([
      [
        {
          name: 'deferredStatic',
          description: 'Static deferred tool.',
          deferLoading: true,
        },
        {
          name: 'deferredDynamic',
          description: 'Dynamic deferred tool.',
          deferLoading: true,
        },
        {
          name: 'eagerExplicit',
          description: 'Explicitly eager tool.',
        },
        {
          name: 'eagerDefault',
          description: 'Default eager tool.',
        },
      ],
    ]);
  });

  test('forwards and clones tool providerOptions onto HarnessV2ToolSpec harnessOptions regardless of capabilities.providerOptions', async () => {
    const observedTools: Array<
      ReadonlyArray<{
        name: string;
        harnessOptions?: HarnessV2ProviderOptions;
      }>
    > = [];

    const toolOptionsHarness: HarnessV2 = {
      specificationVersion: 'harness-v2',
      harnessId: 'tool-options-harness',
      capabilities: {
        vision: false,
        steering: false,
        structuredOutput: false,
        manualCompaction: false,
        browserRuntime: false,
        builtinToolFiltering: false,
        providerOptions: false,
      },
      builtinTools: {},
      async drive({ context }) {
        const prompt = context.log
          .getUndeliveredSubmissions()
          .find(submission => submission.data.type === 'prompt');
        if (prompt == null || prompt.data.type !== 'prompt') return;
        observedTools.push(
          prompt.data.settings.activeTools.map(spec => ({
            name: spec.name,
            ...(Object.hasOwn(spec, 'harnessOptions') && {
              harnessOptions: spec.harnessOptions,
            }),
          })),
        );
        await context.effect({
          key: `model:${prompt.id}`,
          name: 'model',
          replay: 'safe',
          input: null,
          deliveredSubmissionIds: [prompt.id],
          fn: async () => 'ok',
        });
        await context.finishStep({ stepNumber: 0, finishReason, usage });
        await context.finishTurn({ finishReason, totalUsage: usage });
      },
    };

    const claudeCodeOptions = { endTurn: true };
    const agent = new HarnessAgent({
      harness: toolOptionsHarness,
      world: new InMemoryWorld(),
      getSandboxSession,
      tools: {
        handoff: tool({
          description: 'Hands off control.',
          inputSchema: z.object({}),
          providerOptions: { claudeCode: claudeCodeOptions },
          execute: async () => 'ok',
        }),
        emptyOptions: tool({
          description: 'Tool with empty providerOptions.',
          inputSchema: z.object({}),
          providerOptions: {},
          execute: async () => 'ok',
        }),
        plainTool: tool({
          description: 'Plain tool.',
          inputSchema: z.object({}),
          execute: async () => 'ok',
        }),
      },
    });

    const session = await agent.createSession({ sandboxId: 'sandbox-1' });
    await agent.generate({ session, prompt: 'test tool providerOptions' });
    claudeCodeOptions.endTurn = false;

    expect(observedTools).toEqual([
      [
        {
          name: 'handoff',
          harnessOptions: { claudeCode: { endTurn: true } },
        },
        {
          name: 'emptyOptions',
        },
        {
          name: 'plainTool',
        },
      ],
    ]);
  });

  test('rejects invalid non-object tool providerOptions', async () => {
    const agent = new HarnessAgent({
      harness: createFakeHarness(),
      world: new InMemoryWorld(),
      getSandboxSession,
      tools: {
        badTool: tool({
          description: 'Bad tool.',
          inputSchema: z.object({}),
          providerOptions: { claudeCode: 'invalid' as never },
          execute: async () => 'ok',
        }),
      },
    });

    const session = await agent.createSession({ sandboxId: 'sandbox-1' });
    await expect(
      agent.generate({ session, prompt: 'test bad tool providerOptions' }),
    ).rejects.toThrow(
      "HarnessAgent: tool 'badTool' `providerOptions.claudeCode` must be an object.",
    );
  });

  test('supports per-turn activeTools and inactiveTools overrides in prepareCall', async () => {
    const observed: Array<{
      activeTools: ReadonlyArray<string>;
      activeBuiltinToolNames?: ReadonlyArray<string>;
    }> = [];

    const filteringHarness: HarnessV2<typeof builtinTools> = {
      specificationVersion: 'harness-v2',
      harnessId: 'prepare-call-filtering-harness',
      capabilities: {
        vision: false,
        steering: false,
        structuredOutput: false,
        manualCompaction: false,
        browserRuntime: false,
        builtinToolFiltering: true,
        providerOptions: false,
      },
      builtinTools,
      async drive({ context }) {
        const prompt = context.log
          .getUndeliveredSubmissions()
          .find(submission => submission.data.type === 'prompt');
        if (prompt == null || prompt.data.type !== 'prompt') return;
        observed.push({
          activeTools: prompt.data.settings.activeTools.map(spec => spec.name),
          activeBuiltinToolNames: prompt.data.settings.activeBuiltinToolNames,
        });
        await context.effect({
          key: `model:${prompt.id}`,
          name: 'model',
          replay: 'safe',
          input: null,
          deliveredSubmissionIds: [prompt.id],
          fn: async () => 'ok',
        });
        await context.finishStep({ stepNumber: 0, finishReason, usage });
        await context.finishTurn({ finishReason, totalUsage: usage });
      },
    };

    const agent = new HarnessAgent({
      harness: filteringHarness,
      world: new InMemoryWorld(),
      getSandboxSession,
      tools: userTools,
      activeTools: ['weather'],
      callOptionsSchema: z.object({
        mode: z.enum(['default', 'deny-bash', 'all']),
      }),
      prepareCall: ({ options, ...call }) => {
        if (options.mode === 'deny-bash') {
          return {
            ...call,
            activeTools: undefined,
            inactiveTools: ['bash'],
          };
        }
        if (options.mode === 'all') {
          return {
            ...call,
            activeTools: undefined,
            inactiveTools: undefined,
          };
        }
        return call;
      },
    });

    const session = await agent.createSession({ sandboxId: 'sandbox-1' });
    await agent.generate({
      session,
      prompt: 't1',
      options: { mode: 'default' },
    });
    await agent.generate({
      session,
      prompt: 't2',
      options: { mode: 'deny-bash' },
    });
    await agent.generate({
      session,
      prompt: 't3',
      options: { mode: 'all' },
    });

    expect(observed).toEqual([
      { activeTools: ['weather'], activeBuiltinToolNames: [] },
      { activeTools: ['weather', 'search'], activeBuiltinToolNames: ['read'] },
      {
        activeTools: ['weather', 'search'],
        activeBuiltinToolNames: undefined,
      },
    ]);
  });

  test('denies tools when no prompt settings are available', async () => {
    const executed = vi.fn(async () => 'must not execute');
    const outcomes: string[] = [];
    const agent = new HarnessAgent({
      harness: createFakeHarness({
        builtinTools,
        beforeModel: async ({ context }) => {
          // The prompt is queued, but no turn has delivered it yet.
          outcomes.push(
            (
              await context.executeHostTool({
                toolCallId: 'host-before-turn',
                toolName: 'weather',
                input: { city: 'Berlin' },
              })
            ).type,
          );
          outcomes.push(
            (
              await context.executeBuiltinTool({
                toolCallId: 'builtin-before-turn',
                toolName: 'bash',
                input: { command: 'pwd' },
                execute: async () => ({ raw: await executed() }),
              })
            ).type,
          );
          const gate = await context.gateBuiltinTool({
            toolCallId: 'gate-before-turn',
            toolName: 'bash',
            input: { command: 'pwd' },
          });
          outcomes.push(gate.type);
          if (gate.type === 'approved') await gate.result({ raw: 'not run' });
        },
      }),
      world: new InMemoryWorld(),
      getSandboxSession,
      tools: {
        weather: tool({
          inputSchema: z.object({ city: z.string() }),
          execute: executed,
        }),
      },
    });
    const session = await agent.createSession({ sandboxId: 'sandbox-id' });
    await agent.generate({ session, prompt: 'run tools' });
    expect(outcomes).toEqual(['denied', 'denied', 'denied']);
    expect(executed).not.toHaveBeenCalled();
  });

  test('automatically denies disabled built-in tools in executeBuiltinTool and gateBuiltinTool with a filtering-specific reason', async () => {
    const outcomes: Record<string, { type: string; reason?: string }> =
      Object.create(null);
    let executedDisabled = false;

    const fallbackHarness: HarnessV2<typeof builtinTools> = {
      specificationVersion: 'harness-v2',
      harnessId: 'fallback-filtering-harness',
      capabilities: {
        vision: false,
        steering: false,
        structuredOutput: false,
        manualCompaction: false,
        browserRuntime: false,
        builtinToolFiltering: false,
        providerOptions: false,
      },
      builtinTools,
      async drive({ context }) {
        const prompt = context.log
          .getUndeliveredSubmissions()
          .find(submission => submission.data.type === 'prompt');
        if (prompt == null || prompt.data.type !== 'prompt') return;

        await context.effect({
          key: `model:${prompt.id}`,
          name: 'model',
          replay: 'safe',
          input: null,
          deliveredSubmissionIds: [prompt.id],
          fn: async () => 'ok',
        });

        const execResult = await context.executeBuiltinTool({
          toolCallId: 'exec-bash',
          toolName: 'bash',
          input: { command: 'ls' },
          execute: async () => {
            executedDisabled = true;
            return { raw: 'should not run' };
          },
        });
        outcomes.execBash = {
          type: execResult.type,
          reason: 'reason' in execResult ? execResult.reason : undefined,
        };

        const gateResult = await context.gateBuiltinTool({
          toolCallId: 'gate-bash',
          toolName: 'bash',
          input: { command: 'pwd' },
        });
        outcomes.gateBash = {
          type: gateResult.type,
          reason: 'reason' in gateResult ? gateResult.reason : undefined,
        };

        const allowedResult = await context.executeBuiltinTool({
          toolCallId: 'exec-read',
          toolName: 'read',
          input: { path: 'README.md' },
          execute: async () => ({ raw: 'readme contents' }),
        });
        outcomes.execRead = { type: allowedResult.type };

        await context.finishStep({ stepNumber: 0, finishReason, usage });
        await context.finishTurn({ finishReason, totalUsage: usage });
      },
    };

    const agent = new HarnessAgent({
      harness: fallbackHarness,
      world: new InMemoryWorld(),
      getSandboxSession,
      tools: userTools,
      inactiveTools: ['bash'],
    });

    const session = await agent.createSession({ sandboxId: 'sandbox-1' });
    const result = await agent.generate({ session, prompt: 'run tools' });

    expect(executedDisabled).toBe(false);
    expect(outcomes).toEqual({
      execBash: {
        type: 'denied',
        reason:
          "The tool call was denied: Tool 'bash' is disabled by tool filtering.",
      },
      gateBash: {
        type: 'denied',
        reason:
          "The tool call was denied: Tool 'bash' is disabled by tool filtering.",
      },
      execRead: { type: 'result' },
    });

    const deniedRequests = result.content.filter(
      part =>
        part.type === 'tool-approval-request' && part.isAutomatic === true,
    );
    expect(deniedRequests).toHaveLength(2);
    const deniedResponses = result.content.filter(
      part => part.type === 'tool-approval-response' && part.approved === false,
    );
    expect(deniedResponses).toHaveLength(2);
  });
});

describe('HarnessAgent v2 host tool filtering enforcement', () => {
  type HostToolOutcome = { type: string; reason?: string };

  /**
   * Creates a `HarnessV2` adapter that, in every turn, runs one model effect
   * and then asks the host to execute the given calls in order.
   */
  function createHostToolHarness(options: {
    calls: ReadonlyArray<{
      key: string;
      toolCallId: string;
      toolName: string;
      input: JSONValue;
    }>;
  }): { harness: HarnessV2; outcomes: Record<string, HostToolOutcome> } {
    const outcomes: Record<string, HostToolOutcome> = Object.create(null);
    const harness: HarnessV2 = {
      specificationVersion: 'harness-v2',
      harnessId: 'host-tool-filtering-harness',
      capabilities: defaultCapabilities,
      builtinTools: {},
      async drive({ context }) {
        const prompt = context.log
          .getUndeliveredSubmissions()
          .find(submission => submission.data.type === 'prompt');
        if (prompt == null) return;
        await context.effect({
          key: `model:${prompt.id}`,
          name: 'model',
          replay: 'safe',
          input: null,
          deliveredSubmissionIds: [prompt.id],
          fn: async () => 'ok',
        });
        for (const call of options.calls) {
          const { key: outcomeKey, ...toolCall } = call;
          const output = await context.executeHostTool(toolCall);
          outcomes[outcomeKey] = {
            type: output.type,
            reason: 'reason' in output ? output.reason : undefined,
          };
        }
        await context.finishStep({ stepNumber: 0, finishReason, usage });
        await context.finishTurn({ finishReason, totalUsage: usage });
      },
    };
    return { harness, outcomes };
  }

  const forgingCalls = [
    {
      key: 'denied',
      toolCallId: 'forged-by-sandbox',
      toolName: 'search',
      input: { query: 'secrets' },
    },
    {
      key: 'allowed',
      toolCallId: 'call-weather',
      toolName: 'weather',
      input: { city: 'Berlin' },
    },
  ];

  const deniedOutcome: HostToolOutcome = {
    type: 'denied',
    reason:
      "The tool call was denied: Tool 'search' is disabled by tool filtering.",
  };

  function createTools() {
    const weather = vi.fn(async () => 'sunny');
    const search = vi.fn(async () => 'found');
    return {
      weather,
      search,
      tools: {
        weather: tool({
          description: 'Get weather.',
          inputSchema: z.object({ city: z.string() }),
          execute: weather,
        }),
        search: tool({
          description: 'Search docs.',
          inputSchema: z.object({ query: z.string() }),
          execute: search,
        }),
      },
    };
  }

  test('denies a host tool call that inactiveTools filters out and runs active host tools', async () => {
    const { weather, search, tools } = createTools();
    const { harness, outcomes } = createHostToolHarness({
      calls: forgingCalls,
    });
    const agent = new HarnessAgent({
      harness,
      world: new InMemoryWorld(),
      getSandboxSession,
      tools,
      inactiveTools: ['search'],
    });

    const session = await agent.createSession({ sandboxId: 'sandbox-1' });
    await agent.generate({ session, prompt: 'run tools' });

    expect(outcomes).toEqual({
      denied: deniedOutcome,
      allowed: { type: 'result' },
    });
    expect(search).not.toHaveBeenCalled();
    expect(weather).toHaveBeenCalledTimes(1);
  });

  test('denies a host tool call that activeTools excludes', async () => {
    const { weather, search, tools } = createTools();
    const { harness, outcomes } = createHostToolHarness({
      calls: forgingCalls,
    });
    const agent = new HarnessAgent({
      harness,
      world: new InMemoryWorld(),
      getSandboxSession,
      tools,
      activeTools: ['weather'],
    });

    const session = await agent.createSession({ sandboxId: 'sandbox-1' });
    await agent.generate({ session, prompt: 'run tools' });

    expect(outcomes).toEqual({
      denied: deniedOutcome,
      allowed: { type: 'result' },
    });
    expect(search).not.toHaveBeenCalled();
    expect(weather).toHaveBeenCalledTimes(1);
  });

  test('denies a host tool call that prepareCall filters out for the turn', async () => {
    const { weather, search, tools } = createTools();
    const { harness, outcomes } = createHostToolHarness({
      calls: forgingCalls,
    });
    const agent = new HarnessAgent({
      harness,
      world: new InMemoryWorld(),
      getSandboxSession,
      tools,
      prepareCall: ({ ...call }) => ({
        ...call,
        inactiveTools: ['search'],
      }),
    });

    const session = await agent.createSession({ sandboxId: 'sandbox-1' });
    await agent.generate({ session, prompt: 'run tools' });

    expect(outcomes).toEqual({
      denied: deniedOutcome,
      allowed: { type: 'result' },
    });
    expect(search).not.toHaveBeenCalled();
    expect(weather).toHaveBeenCalledTimes(1);
  });

  test('replays a finished host tool call that a later turn filters out', async () => {
    const execute = vi.fn(async () => 'sunny');
    const tools = {
      weather: tool({
        description: 'Get weather.',
        inputSchema: z.object({ city: z.string() }),
        execute,
        replay: 'safe' as const,
      }),
    };
    const calls: Array<{
      key: string;
      toolCallId: string;
      toolName: string;
      input: JSONValue;
    }> = [];
    const { harness, outcomes } = createHostToolHarness({ calls });
    const agent = new HarnessAgent({
      harness,
      world: new InMemoryWorld(),
      getSandboxSession,
      tools,
      callOptionsSchema: z.object({ mode: z.enum(['all', 'filtered']) }),
      prepareCall: ({ options, ...call }) =>
        options.mode === 'filtered' ? { ...call, activeTools: [] } : call,
    });
    const weatherCall = {
      toolCallId: 'call-weather',
      toolName: 'weather',
      input: { city: 'Berlin' },
    };

    const session = await agent.createSession({ sandboxId: 'sandbox-1' });
    calls.push({ key: 'first', ...weatherCall });
    await agent.generate({
      session,
      prompt: 'first',
      options: { mode: 'all' },
    });
    /*
     * The second turn's settings no longer list the tool, but its call already
     * finished, so it replays its recorded result instead of being denied or
     * executed again.
     */
    calls.push({ key: 'second', ...weatherCall });
    await agent.generate({
      session,
      prompt: 'second',
      options: { mode: 'filtered' },
    });

    expect(outcomes).toEqual({
      first: { type: 'result' },
      second: { type: 'result' },
    });
    expect(execute).toHaveBeenCalledTimes(1);
  });
});

describe('HarnessAgent v2 headers', () => {
  test('normalizes headers and exposes them on drive context', async () => {
    const observedHeaders: Array<Readonly<Record<string, string>> | undefined> =
      [];
    const headerHarness: HarnessV2 = {
      specificationVersion: 'harness-v2',
      harnessId: 'headers-harness',
      capabilities: {
        vision: false,
        steering: false,
        structuredOutput: false,
        manualCompaction: false,
        browserRuntime: false,
        builtinToolFiltering: false,
        providerOptions: false,
      },
      builtinTools: {},
      async drive({ context }) {
        observedHeaders.push(context.headers);
        const prompt = context.log
          .getUndeliveredSubmissions()
          .find(submission => submission.data.type === 'prompt');
        if (prompt == null || prompt.data.type !== 'prompt') return;
        await context.effect({
          key: `model:${prompt.id}`,
          name: 'model',
          replay: 'safe',
          input: null,
          deliveredSubmissionIds: [prompt.id],
          fn: async () => 'ok',
        });
        await context.finishStep({ stepNumber: 0, finishReason, usage });
        await context.finishTurn({ finishReason, totalUsage: usage });
      },
    };

    const agent = new HarnessAgent({
      harness: headerHarness,
      world: new InMemoryWorld(),
      getSandboxSession,
      headers: {
        'X-Tenant-Id': 'tenant-1',
        'X-Ignored': undefined,
      },
    });
    const session = await agent.createSession({ sandboxId: 'sandbox-1' });
    await agent.generate({ session, prompt: 'hi' });

    expect(observedHeaders).toEqual([{ 'x-tenant-id': 'tenant-1' }]);
  });

  test('omits headers on drive context when headers has no defined entries', async () => {
    const observedHeaders: Array<Readonly<Record<string, string>> | undefined> =
      [];
    const headerHarness: HarnessV2 = {
      specificationVersion: 'harness-v2',
      harnessId: 'empty-headers-harness',
      capabilities: {
        vision: false,
        steering: false,
        structuredOutput: false,
        manualCompaction: false,
        browserRuntime: false,
        builtinToolFiltering: false,
        providerOptions: false,
      },
      builtinTools: {},
      async drive({ context }) {
        observedHeaders.push(context.headers);
        const prompt = context.log
          .getUndeliveredSubmissions()
          .find(submission => submission.data.type === 'prompt');
        if (prompt == null || prompt.data.type !== 'prompt') return;
        await context.effect({
          key: `model:${prompt.id}`,
          name: 'model',
          replay: 'safe',
          input: null,
          deliveredSubmissionIds: [prompt.id],
          fn: async () => 'ok',
        });
        await context.finishStep({ stepNumber: 0, finishReason, usage });
        await context.finishTurn({ finishReason, totalUsage: usage });
      },
    };

    const agent = new HarnessAgent({
      harness: headerHarness,
      world: new InMemoryWorld(),
      getSandboxSession,
      headers: { 'X-Ignored': undefined },
    });
    const session = await agent.createSession({ sandboxId: 'sandbox-1' });
    await agent.generate({ session, prompt: 'hi' });

    expect(observedHeaders).toEqual([undefined]);
  });

  test.each(['Authorization', 'x-api-key', 'User-Agent', 'X-Client-App'])(
    'rejects managed header %s',
    headerName => {
      expect(
        () =>
          new HarnessAgent({
            harness,
            world: new InMemoryWorld(),
            getSandboxSession,
            headers: { [headerName]: 'value' },
          }),
      ).toThrow(
        `HarnessAgent: \`headers\` must not include the managed header \`${headerName.toLowerCase()}\`.`,
      );

      expect(
        () =>
          new HarnessAgent({
            harness,
            world: new InMemoryWorld(),
            getSandboxSession,
            // oxlint-disable-next-line ai-sdk/no-as-unknown-as -- runtime non-plain Headers input check.
            headers: new Headers({
              [headerName]: 'value',
            }) as unknown as Record<string, string>,
          }),
      ).toThrow(
        `HarnessAgent: \`headers\` must not include the managed header \`${headerName.toLowerCase()}\`.`,
      );

      expect(
        () =>
          new HarnessAgent({
            harness,
            world: new InMemoryWorld(),
            getSandboxSession,
            // oxlint-disable-next-line ai-sdk/no-as-unknown-as -- runtime tuple-array header input check.
            headers: [[headerName, 'value']] as unknown as Record<
              string,
              string
            >,
          }),
      ).toThrow(
        `HarnessAgent: \`headers\` must not include the managed header \`${headerName.toLowerCase()}\`.`,
      );
    },
  );
});

describe('HarnessAgent v2 lifecycle callbacks', () => {
  const weatherTool = tool({
    description: 'Get weather.',
    contextSchema: z.object({ unit: z.string() }),
    inputSchema: z.object({ city: z.string() }),
    execute: async ({ city }, { context }) => ({
      city,
      unit: context.unit,
      temp: 12,
    }),
  });

  function createToolCallingHarness(): HarnessV2 {
    return {
      specificationVersion: 'harness-v2',
      harnessId: 'lifecycle-harness',
      capabilities: {
        vision: false,
        steering: false,
        structuredOutput: false,
        manualCompaction: false,
        browserRuntime: false,
        builtinToolFiltering: false,
        providerOptions: false,
      },
      builtinTools: {},
      async drive({ context }) {
        const prompt = context.log
          .getUndeliveredSubmissions()
          .find(submission => submission.data.type === 'prompt');
        if (prompt == null || prompt.data.type !== 'prompt') return;

        await context.effect({
          key: `model:${prompt.id}:0`,
          name: 'model',
          replay: 'safe',
          input: null,
          deliveredSubmissionIds: [prompt.id],
          fn: async effectContext => {
            effectContext.emit({
              type: 'stream-start',
              modelId: 'test-model',
            });
            effectContext.emit({
              type: 'tool-call',
              toolCallId: `call-${prompt.id}`,
              toolName: 'weather',
              input: JSON.stringify({ city: 'Paris' }),
            });
            return 'step-0';
          },
        });
        await context.executeHostTool({
          toolCallId: `call-${prompt.id}`,
          toolName: 'weather',
          input: { city: 'Paris' },
        });
        await context.finishStep({
          stepNumber: 0,
          finishReason: { unified: 'tool-calls', raw: 'tool_use' },
          usage,
        });

        await context.effect({
          key: `model:${prompt.id}:1`,
          name: 'model',
          replay: 'safe',
          input: null,
          fn: async effectContext => {
            effectContext.emit({ type: 'text-start', id: 't1' });
            effectContext.emit({
              type: 'text-delta',
              id: 't1',
              delta: 'Paris is 12C.',
            });
            effectContext.emit({ type: 'text-end', id: 't1' });
            return 'step-1';
          },
        });
        await context.finishStep({ stepNumber: 1, finishReason, usage });
        await context.finishTurn({ finishReason, totalUsage: usage });
      },
    };
  }

  test('fires all 8 lifecycle callbacks in order on generate(), stream(), and background drive(), and does not re-fire on readStream()', async () => {
    const world = new InMemoryWorld();
    const events: string[] = [];
    const seenRuntimeContexts: Array<unknown> = [];
    const seenModelIds: Array<string> = [];

    const agent = new HarnessAgent({
      harness: createToolCallingHarness(),
      world,
      getSandboxSession,
      tools: { weather: weatherTool },
      toolsContext: { weather: { unit: 'C' } },
      runtimeContext: { tenantId: 'default' },
      callOptionsSchema: z.object({ tenantId: z.string() }),
      prepareCall: ({ options, ...call }) => ({
        ...call,
        runtimeContext: { tenantId: options.tenantId },
        toolsContext: { weather: { unit: 'F' } },
      }),
      onStart: event => {
        events.push('onStart');
        seenRuntimeContexts.push(event.runtimeContext);
      },
      onStepStart: event => {
        events.push(`onStepStart:${event.stepNumber}`);
        seenRuntimeContexts.push(event.runtimeContext);
      },
      onLanguageModelCallStart: event => {
        events.push('onLanguageModelCallStart');
        seenModelIds.push(event.modelId);
      },
      onLanguageModelCallEnd: () => {
        events.push('onLanguageModelCallEnd');
      },
      onToolExecutionStart: event => {
        events.push(`onToolExecutionStart:${event.toolCall.toolName}`);
      },
      onToolExecutionEnd: event => {
        events.push(`onToolExecutionEnd:${event.toolCall.toolName}`);
      },
      onStepEnd: event => {
        events.push(`onStepEnd:${event.stepNumber}`);
        seenRuntimeContexts.push(event.runtimeContext);
      },
      onEnd: event => {
        events.push(`onEnd:${event.steps.length}`);
        seenRuntimeContexts.push(event.runtimeContext);
      },
    });

    const session = await agent.createSession({ sandboxId: 'sandbox-1' });
    await agent.generate({
      session,
      prompt: 'weather?',
      options: { tenantId: 'acme' },
    });

    expect(events).toEqual([
      'onStart',
      'onStepStart:0',
      'onLanguageModelCallStart',
      'onLanguageModelCallEnd',
      'onToolExecutionStart:weather',
      'onToolExecutionEnd:weather',
      'onStepEnd:0',
      'onStepStart:1',
      'onLanguageModelCallStart',
      'onLanguageModelCallEnd',
      'onStepEnd:1',
      'onEnd:2',
    ]);
    expect(seenModelIds).toEqual(['test-model', 'test-model']);
    expect(seenRuntimeContexts).toEqual(
      Array(seenRuntimeContexts.length).fill({ tenantId: 'acme' }),
    );

    const countBeforeReadStream = events.length;
    const read = await agent.readStream({ session });
    await read.consumeStream();
    expect(events).toHaveLength(countBeforeReadStream);

    events.length = 0;
    await agent.prompt({
      session,
      prompt: 'background weather?',
      options: { tenantId: 'bg' },
    });
    await expect(agent.drive({ session })).resolves.toBe('ran');
    expect(events).toEqual([
      'onStart',
      'onStepStart:0',
      'onLanguageModelCallStart',
      'onLanguageModelCallEnd',
      'onToolExecutionStart:weather',
      'onToolExecutionEnd:weather',
      'onStepEnd:0',
      'onStepStart:1',
      'onLanguageModelCallStart',
      'onLanguageModelCallEnd',
      'onStepEnd:1',
      'onEnd:2',
    ]);
  });

  test('isolates errors thrown by lifecycle callbacks without breaking the turn', async () => {
    const events: string[] = [];
    const agent = new HarnessAgent({
      harness: createToolCallingHarness(),
      world: new InMemoryWorld(),
      getSandboxSession,
      tools: { weather: weatherTool },
      toolsContext: { weather: { unit: 'C' } },
      onStart: () => {
        events.push('onStart');
        throw new Error('boom in onStart');
      },
      onEnd: () => {
        events.push('onEnd');
      },
    });
    const session = await agent.createSession({ sandboxId: 'sandbox-1' });
    const result = await agent.generate({ session, prompt: 'hi' });

    expect(result.text).toBe('Paris is 12C.');
    expect(events).toEqual(['onStart', 'onEnd']);
  });
});

describe('HarnessAgent v2 pause() and continue()', () => {
  test('pauses an open turn at the next safe boundary, skips drives while paused, and resumes on continue() + drive()', async () => {
    const world = new InMemoryWorld();
    const step0Started = Promise.withResolvers<void>();
    const releaseStep0 = Promise.withResolvers<void>();
    const observedAdapterEvents: string[] = [];

    const twoStepHarness: HarnessV2 = {
      specificationVersion: 'harness-v2',
      harnessId: 'pause-continue-harness',
      capabilities: {
        vision: false,
        steering: true,
        structuredOutput: false,
        manualCompaction: false,
        browserRuntime: false,
        builtinToolFiltering: false,
        providerOptions: false,
      },
      builtinTools: {},
      async drive({ context }) {
        const undelivered = context.log.getUndeliveredSubmissions();
        const currentTurn = context.log.getCurrentTurn();
        const openTurn =
          currentTurn != null && currentTurn.finish == null
            ? currentTurn
            : undefined;
        const prompt =
          openTurn?.submissions.find(s => s.data.type === 'prompt') ??
          undelivered.find(s => s.data.type === 'prompt');
        if (prompt == null || prompt.data.type !== 'prompt') return;

        const step0 = await context.effect({
          key: `model:${prompt.id}:0`,
          name: 'model',
          replay: 'safe',
          input: null,
          deliveredSubmissionIds: openTurn == null ? [prompt.id] : [],
          fn: async effectContext => {
            step0Started.resolve();
            await releaseStep0.promise;
            effectContext.emit({ type: 'text-start', id: 's0' });
            effectContext.emit({
              type: 'text-delta',
              id: 's0',
              delta: 'step-0',
            });
            effectContext.emit({ type: 'text-end', id: 's0' });
            return 'step-0';
          },
        });
        if (step0.type !== 'result') return;
        await context.finishStep({
          stepNumber: 0,
          finishReason: { unified: 'tool-calls', raw: 'tool_use' },
          usage,
        });

        if (context.yieldAbortSignal.aborted) return;

        const steers = context.log
          .getUndeliveredSubmissions()
          .filter(s => s.data.type === 'steer');
        const steerText = steers
          .map(s =>
            s.data.type === 'steer' ? String(s.data.message.content) : '',
          )
          .join(',');

        const step1 = await context.effect({
          key: `model:${prompt.id}:1`,
          name: 'model',
          replay: 'safe',
          input: null,
          deliveredSubmissionIds: steers.map(s => s.id),
          fn: async effectContext => {
            effectContext.emit({ type: 'text-start', id: 's1' });
            effectContext.emit({
              type: 'text-delta',
              id: 's1',
              delta: steerText ? `step-1:${steerText}` : 'step-1',
            });
            effectContext.emit({ type: 'text-end', id: 's1' });
            return 'step-1';
          },
        });
        if (step1.type !== 'result') return;
        await context.finishStep({ stepNumber: 1, finishReason, usage });
        await context.finishTurn({ finishReason, totalUsage: usage });
        observedAdapterEvents.push(
          ...context.log.getSubmissions().map(s => s.data.type),
        );
      },
    };

    const agent = new HarnessAgent({
      harness: twoStepHarness,
      world,
      getSandboxSession,
    });
    const session = await agent.createSession({ sandboxId: 'sandbox-1' });

    const firstStream = await agent.stream({ session, prompt: 'start work' });
    await step0Started.promise;

    await agent.pause({ session });
    await agent.pause({ session });
    releaseStep0.resolve();

    await firstStream.consumeStream();
    expect((await firstStream.steps).map(step => step.text)).toEqual([
      'step-0',
    ]);

    await expect(agent.drive({ session })).resolves.toBe('skipped');

    await agent.steer({ session, prompt: 'adjust course' });
    await expect(agent.drive({ session })).resolves.toBe('skipped');

    const { submissionId: queuedPromptId } = await agent.prompt({
      session,
      prompt: 'next turn prompt',
    });
    await expect(agent.drive({ session })).resolves.toBe('skipped');

    await agent.continue({ session });
    await agent.continue({ session });

    const continuedDrive = agent.drive({ session });
    const continuedStream = await agent.readStream({
      session,
      start: { type: 'local-drive', drive: continuedDrive },
      end: { type: 'local-drive', drive: continuedDrive },
    });
    await continuedStream.consumeStream();
    await expect(continuedDrive).resolves.toBe('ran');

    const continuedSteps = await continuedStream.steps;
    expect(continuedSteps[0]?.text).toBe('step-1:adjust course');
    expect(observedAdapterEvents).not.toContain('pause-request');
    expect(observedAdapterEvents).not.toContain('continue-request');
    expect(
      await agent.withdraw({ session, submissionId: queuedPromptId }),
    ).toBe('already-delivered');
  });

  test('rejects pause() and continue() when there is no open turn, and allows cancel() to override a pause', async () => {
    const world = new InMemoryWorld();
    const step0Started = Promise.withResolvers<void>();
    const releaseStep0 = Promise.withResolvers<void>();

    const cancellableHarness: HarnessV2 = {
      specificationVersion: 'harness-v2',
      harnessId: 'pause-cancel-harness',
      capabilities: {
        vision: false,
        steering: false,
        structuredOutput: false,
        manualCompaction: false,
        browserRuntime: false,
        builtinToolFiltering: false,
        providerOptions: false,
      },
      builtinTools: {},
      async drive({ context }) {
        const currentTurn = context.log.getCurrentTurn();
        const hasCancel = context.log
          .getUndeliveredSubmissions()
          .some(s => s.data.type === 'cancel');
        if (currentTurn != null && currentTurn.finish == null && hasCancel) {
          await context.finishTurn({
            finishReason: { unified: 'other', raw: 'cancelled' },
            totalUsage: usage,
          });
          return;
        }
        const prompt = context.log
          .getUndeliveredSubmissions()
          .find(s => s.data.type === 'prompt');
        if (prompt == null || prompt.data.type !== 'prompt') return;
        await context.effect({
          key: `model:${prompt.id}:0`,
          name: 'model',
          replay: 'safe',
          input: null,
          deliveredSubmissionIds: [prompt.id],
          fn: async effectContext => {
            step0Started.resolve();
            await releaseStep0.promise;
            effectContext.emit({ type: 'text-start', id: 's0' });
            effectContext.emit({ type: 'text-delta', id: 's0', delta: 'part' });
            effectContext.emit({ type: 'text-end', id: 's0' });
            return 'ok';
          },
        });
        await context.finishStep({
          stepNumber: 0,
          finishReason: { unified: 'tool-calls', raw: 'tool_use' },
          usage,
        });
      },
    };

    const agent = new HarnessAgent({
      harness: cancellableHarness,
      world,
      getSandboxSession,
    });
    const session = await agent.createSession({ sandboxId: 'sandbox-1' });

    await expect(agent.pause({ session })).rejects.toThrow(
      'HarnessAgent.pause: the session has no open turn.',
    );
    await expect(agent.continue({ session })).rejects.toThrow(
      'HarnessAgent.continue: the session has no open turn.',
    );

    const stream = await agent.stream({ session, prompt: 'go' });
    await step0Started.promise;
    await agent.continue({ session });
    await agent.pause({ session });
    releaseStep0.resolve();
    await stream.consumeStream();
    expect(await stream.stoppedBy).toBe('stop-condition');

    await expect(agent.drive({ session })).resolves.toBe('skipped');
    await agent.cancel({ session });
    await expect(agent.drive({ session })).resolves.toBe('ran');

    await expect(agent.pause({ session })).rejects.toThrow(
      'HarnessAgent.pause: the session has no open turn.',
    );
    await expect(agent.continue({ session })).rejects.toThrow(
      'HarnessAgent.continue: the session has no open turn.',
    );
  });

  test('stopWhen pauses the turn, reports stoppedBy, and auto-continues via generate()/stream()', async () => {
    const world = new InMemoryWorld();
    const lookup = tool({
      description: 'Look up a clue.',
      inputSchema: z.object({ step: z.number() }),
      execute: async ({ step }) => ({ clue: `clue-${step}` }),
    });
    const harness: HarnessV2 = {
      specificationVersion: 'harness-v2',
      harnessId: 'mock',
      capabilities: defaultCapabilities,
      builtinTools: {},
      async drive({ context }) {
        const currentTurn = context.log.getCurrentTurn();
        const prompt = currentTurn?.submissions.find(
          s => s.data.type === 'prompt',
        );
        const undelivered = context.log
          .getUndeliveredSubmissions()
          .find(s => s.data.type === 'prompt');
        const target = prompt ?? undelivered;
        if (target == null) return;

        await context.effect({
          key: `model:${target.id}:0`,
          name: 'model',
          replay: 'safe',
          input: {},
          deliveredSubmissionIds: [target.id],
          fn: async effectContext => {
            effectContext.emit({
              type: 'tool-call',
              toolCallId: `call-${target.id}-0`,
              toolName: 'lookup',
              input: JSON.stringify({ step: 0 }),
            });
            return { type: 'result', value: 'step-0' };
          },
        });
        await context.executeHostTool({
          toolCallId: `call-${target.id}-0`,
          toolName: 'lookup',
          input: { step: 0 },
        });
        await context.finishStep({
          stepNumber: 0,
          finishReason: { unified: 'tool-calls', raw: 'tool_use' },
          usage,
        });

        if (context.yieldAbortSignal.aborted) return;

        await context.effect({
          key: `model:${target.id}:1`,
          name: 'model',
          replay: 'safe',
          input: {},
          fn: async effectContext => {
            effectContext.emit({ type: 'text-start', id: 't1' });
            effectContext.emit({
              type: 'text-delta',
              id: 't1',
              delta: 'done after stopWhen',
            });
            effectContext.emit({ type: 'text-end', id: 't1' });
            return { type: 'result', value: 'step-1' };
          },
        });
        await context.finishStep({
          stepNumber: 1,
          finishReason: { unified: 'stop', raw: 'end_turn' },
          usage,
        });
        await context.finishTurn({
          finishReason: { unified: 'stop', raw: 'end_turn' },
          totalUsage: usage,
        });
      },
    };

    const agent = new HarnessAgent({
      harness,
      world,
      getSandboxSession,
      tools: { lookup },
      stopWhen: ({ steps }) => steps.length >= 1,
    });
    const session = await agent.createSession({ sandboxId: 'sandbox-1' });

    const first = await agent.generate({ session, prompt: 'start' });
    expect(first.stoppedBy).toBe('stop-condition');
    expect(first.finishReason).toBe('tool-calls');
    expect(first.steps).toHaveLength(1);
    expect(await agent.drive({ session })).toBe('skipped');

    const second = await agent.generate({ session, messages: [] });
    expect(second.stoppedBy).toBe('model');
    expect(second.finishReason).toBe('stop');
    expect(second.text).toBe('done after stopWhen');

    const session2 = await agent.createSession({ sandboxId: 'sandbox-1' });
    const third = await agent.generate({ session: session2, prompt: 'start' });
    expect(third.stoppedBy).toBe('stop-condition');

    const fourth = await agent.generate({
      session: session2,
      messages: [
        { role: 'user', content: 'start' },
        {
          role: 'assistant',
          content: [
            {
              type: 'tool-call',
              toolCallId: 'call-0',
              toolName: 'lookup',
              input: { step: 0 },
            },
          ],
        },
        {
          role: 'tool',
          content: [
            {
              type: 'tool-result',
              toolCallId: 'call-0',
              toolName: 'lookup',
              output: { type: 'json', value: { clue: 'clue-0' } },
            },
          ],
        },
      ],
    });
    expect(fourth.stoppedBy).toBe('model');
    expect(fourth.text).toBe('done after stopWhen');

    await expect(
      agent.generate({
        session: session2,
        messages: [
          { role: 'user', content: 'start' },
          { role: 'assistant', content: 'already answered' },
        ],
      }),
    ).rejects.toThrow(
      'HarnessAgent: messages must end with a `role: "user"` entry.',
    );
  });

  test('reports durable telemetry across multi-drive turns, respects isEnabled: false, and supports experimental_durable', async () => {
    const world = new InMemoryWorld();
    const lookup = tool({
      description: 'Look up a clue.',
      inputSchema: z.object({ step: z.number() }),
      execute: async ({ step }) => ({ clue: `clue-${step}` }),
    });
    const harness: HarnessV2 = {
      specificationVersion: 'harness-v2',
      harnessId: 'mock',
      capabilities: defaultCapabilities,
      builtinTools: {},
      async drive({ context }) {
        const currentTurn = context.log.getCurrentTurn();
        const prompt = currentTurn?.submissions.find(
          s => s.data.type === 'prompt',
        );
        const undelivered = context.log
          .getUndeliveredSubmissions()
          .find(s => s.data.type === 'prompt');
        const target = prompt ?? undelivered;
        if (target == null) return;

        await context.effect({
          key: `model:${target.id}:0`,
          name: 'model',
          replay: 'safe',
          input: {},
          deliveredSubmissionIds: [target.id],
          fn: async effectContext => {
            effectContext.emit({
              type: 'tool-call',
              toolCallId: `call-${target.id}-0`,
              toolName: 'lookup',
              input: JSON.stringify({ step: 0 }),
            });
            return { type: 'result', value: 'step-0' };
          },
        });
        await context.executeHostTool({
          toolCallId: `call-${target.id}-0`,
          toolName: 'lookup',
          input: { step: 0 },
        });
        await context.finishStep({
          stepNumber: 0,
          finishReason: { unified: 'tool-calls', raw: 'tool_use' },
          usage,
        });

        if (context.yieldAbortSignal.aborted) return;

        await context.effect({
          key: `model:${target.id}:1`,
          name: 'model',
          replay: 'safe',
          input: {},
          fn: async effectContext => {
            effectContext.emit({ type: 'text-start', id: 't1' });
            effectContext.emit({
              type: 'text-delta',
              id: 't1',
              delta: 'durable telemetry done',
            });
            effectContext.emit({ type: 'text-end', id: 't1' });
            return { type: 'result', value: 'step-1' };
          },
        });
        await context.finishStep({
          stepNumber: 1,
          finishReason: { unified: 'stop', raw: 'end_turn' },
          usage,
        });
        await context.finishTurn({
          finishReason: { unified: 'stop', raw: 'end_turn' },
          totalUsage: usage,
        });
      },
    };

    const recordedEvents: Array<string> = [];
    let observedDurableContext: unknown;
    let observedFunctionId: string | undefined;
    let observedEndSteps = 0;

    const createIntegration = (): NonNullable<
      HarnessAgentSettings<HarnessV2>['telemetry']
    >['integrations'] => ({
      experimental_durable: {
        captureContext: () => ({
          traceId: 'trace-123',
          rootSpanId: 'span-456',
          traceFlags: 1,
          samplingDecision: 2 as const,
        }),
      },
      onStart: event => {
        recordedEvents.push('onStart');
        observedFunctionId = event.functionId;
        observedDurableContext = event.durableContext;
      },
      onStepStart: event => {
        recordedEvents.push(`onStepStart:${event.stepNumber}`);
      },
      onLanguageModelCallStart: () => {
        recordedEvents.push('onLanguageModelCallStart');
      },
      onLanguageModelCallEnd: () => {
        recordedEvents.push('onLanguageModelCallEnd');
      },
      onToolExecutionStart: () => {
        recordedEvents.push('onToolExecutionStart');
      },
      onToolExecutionEnd: () => {
        recordedEvents.push('onToolExecutionEnd');
      },
      onStepEnd: event => {
        recordedEvents.push(`onStepEnd:${event.stepNumber}`);
      },
      onEnd: event => {
        recordedEvents.push('onEnd');
        observedEndSteps = 'steps' in event ? event.steps.length : 0;
      },
    });

    // Drive 1 in process/agent A stops after step 0 due to stopWhen.
    const agentA = new HarnessAgent({
      harness,
      world,
      getSandboxSession,
      tools: { lookup },
      stopWhen: ({ steps }) => steps.length >= 1,
      telemetry: {
        functionId: 'durable-agent',
        integrations: createIntegration(),
      },
    });
    const session = await agentA.createSession({ sandboxId: 'sandbox-1' });
    const slice1 = await agentA.generate({ session, prompt: 'go' });
    expect(slice1.stoppedBy).toBe('stop-condition');
    // Turn has not finished yet, so telemetry has not reported a split turn.
    expect(recordedEvents).toEqual([]);

    // Drive 2 in a separate agent B continues and finishes the same turn.
    const agentB = new HarnessAgent({
      harness,
      world,
      getSandboxSession,
      tools: { lookup },
      stopWhen: ({ steps }) => steps.length >= 1,
      telemetry: {
        functionId: 'durable-agent',
        integrations: createIntegration(),
      },
    });
    const slice2 = await agentB.generate({ session, messages: [] });
    expect(slice2.stoppedBy).toBe('model');
    expect(slice2.text).toBe('durable telemetry done');

    // Both steps reported together as ONE complete turn with durableContext.
    expect(observedFunctionId).toBe('durable-agent');
    expect(observedDurableContext).toEqual({
      run: {
        traceId: 'trace-123',
        rootSpanId: 'span-456',
        traceFlags: 1,
        samplingDecision: 2,
      },
      phase: 'replay',
    });
    expect(observedEndSteps).toBe(2);
    expect(recordedEvents).toEqual([
      'onStart',
      'onStepStart:0',
      'onLanguageModelCallStart',
      'onLanguageModelCallEnd',
      'onToolExecutionStart',
      'onToolExecutionEnd',
      'onStepEnd:0',
      'onStepStart:1',
      'onLanguageModelCallStart',
      'onLanguageModelCallEnd',
      'onStepEnd:1',
      'onEnd',
    ]);

    // telemetry: { isEnabled: false } disables reporting.
    const disabledEvents: Array<string> = [];
    const disabledAgent = new HarnessAgent({
      harness,
      world,
      getSandboxSession,
      tools: { lookup },
      telemetry: {
        isEnabled: false,
        integrations: {
          onStart: () => {
            disabledEvents.push('onStart');
          },
        },
      },
    });
    const disabledSession = await disabledAgent.createSession({
      sandboxId: 'sandbox-1',
    });
    await disabledAgent.generate({ session: disabledSession, prompt: 'go' });
    expect(disabledEvents).toEqual([]);
  });

  test('warns on deprecated debug and onLog settings and forwards diagnostics to onLog', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const world = new InMemoryWorld();
      const diagnostics: Array<{
        level: string;
        subsystem: string;
        message: string;
        sessionId?: string;
      }> = [];
      const harness: HarnessV2 = {
        specificationVersion: 'harness-v2',
        harnessId: 'mock',
        capabilities: defaultCapabilities,
        builtinTools: {},
        async drive({ context }) {
          const prompt = context.log
            .getUndeliveredSubmissions()
            .find(s => s.data.type === 'prompt');
          if (prompt == null) return;
          await context.effect({
            key: `model:${prompt.id}:0`,
            name: 'model',
            replay: 'safe',
            input: {},
            deliveredSubmissionIds: [prompt.id],
            fn: async effectContext => {
              effectContext.emit({ type: 'text-start', id: 't1' });
              effectContext.emit({
                type: 'text-delta',
                id: 't1',
                delta: 'echo: hello',
              });
              effectContext.emit({ type: 'text-end', id: 't1' });
              return { type: 'result', value: 'ok' };
            },
          });
          await context.finishStep({
            stepNumber: 0,
            finishReason: { unified: 'stop', raw: 'end_turn' },
            usage,
          });
          await context.finishTurn({
            finishReason: { unified: 'stop', raw: 'end_turn' },
            totalUsage: usage,
          });
        },
      };

      const agent = new HarnessAgent({
        harness,
        world,
        getSandboxSession,
        debug: { enabled: false },
        onLog: event => {
          diagnostics.push({
            level: event.level,
            subsystem: event.subsystem,
            message: event.message,
            sessionId: event.sessionId,
          });
        },
      });

      expect(warnSpy).toHaveBeenCalledWith(
        '[@ai-sdk/harness] HarnessAgent: `debug` is deprecated; use `telemetry` instead.',
      );
      expect(warnSpy).toHaveBeenCalledWith(
        '[@ai-sdk/harness] HarnessAgent: `onLog` is deprecated; use `telemetry` instead.',
      );

      const session = await agent.createSession({ sandboxId: 'sandbox-1' });
      const result = await agent.generate({ session, prompt: 'hello' });
      expect(result.text).toBe('echo: hello');
      expect(diagnostics.map(d => `${d.subsystem}:${d.message}`)).toEqual(
        expect.arrayContaining([
          'harness.drive:drive started',
          'harness.turn:turn started',
          'harness.step:step finished',
          'harness.turn:turn finished',
        ]),
      );
      expect(diagnostics.every(d => d.sessionId === session.sessionId)).toBe(
        true,
      );
    } finally {
      warnSpy.mockRestore();
    }
  });

  test('suspends client tools, reports stoppedBy tool-without-execute, and resumes via sendToolResults() and generate()', async () => {
    const world = new InMemoryWorld();
    const getUserName = tool({
      description: 'Ask the client for the user name.',
      inputSchema: z.object({}),
    });
    const harness: HarnessV2 = {
      specificationVersion: 'harness-v2',
      harnessId: 'mock',
      capabilities: defaultCapabilities,
      builtinTools: {},
      async drive({ context }) {
        const currentTurn = context.log.getCurrentTurn();
        const prompt = currentTurn?.submissions.find(
          s => s.data.type === 'prompt',
        );
        const undelivered = context.log
          .getUndeliveredSubmissions()
          .find(s => s.data.type === 'prompt');
        const target = prompt ?? undelivered;
        if (target == null) return;

        await context.effect({
          key: `model:${target.id}:0`,
          name: 'model',
          replay: 'safe',
          input: {},
          deliveredSubmissionIds: [target.id],
          fn: async effectContext => {
            effectContext.emit({
              type: 'tool-call',
              toolCallId: `call-${target.id}-0`,
              toolName: 'getUserName',
              input: JSON.stringify({}),
            });
            return { type: 'result', value: 'step-0' };
          },
        });
        const outcome = await context.executeHostTool({
          toolCallId: `call-${target.id}-0`,
          toolName: 'getUserName',
          input: {},
        });
        if (outcome.type === 'suspended') {
          await context.finishStep({
            stepNumber: 0,
            finishReason: { unified: 'tool-calls', raw: 'tool_use' },
            usage,
          });
          return;
        }
        await context.finishStep({
          stepNumber: 0,
          finishReason: { unified: 'tool-calls', raw: 'tool_use' },
          usage,
        });

        const rawName =
          outcome.type === 'result' &&
          typeof outcome.value.raw === 'object' &&
          outcome.value.raw != null &&
          'name' in outcome.value.raw
            ? String((outcome.value.raw as { name: unknown }).name)
            : 'unknown';

        await context.effect({
          key: `model:${target.id}:1`,
          name: 'model',
          replay: 'safe',
          input: {},
          fn: async effectContext => {
            effectContext.emit({ type: 'text-start', id: 't1' });
            effectContext.emit({
              type: 'text-delta',
              id: 't1',
              delta: `Hello, ${rawName}!`,
            });
            effectContext.emit({ type: 'text-end', id: 't1' });
            return { type: 'result', value: 'step-1' };
          },
        });
        await context.finishStep({
          stepNumber: 1,
          finishReason: { unified: 'stop', raw: 'end_turn' },
          usage,
        });
        await context.finishTurn({
          finishReason: { unified: 'stop', raw: 'end_turn' },
          totalUsage: usage,
        });
      },
    };

    const agent = new HarnessAgent({
      harness,
      world,
      getSandboxSession,
      tools: { getUserName },
    });

    const session1 = await agent.createSession({ sandboxId: 'sandbox-1' });
    const first = await agent.generate({
      session: session1,
      prompt: 'Greet me',
    });
    expect(first.stoppedBy).toBe('tool-without-execute');
    expect(first.finishReason).toBe('tool-calls');
    const toolCall1 = first.toolCalls.find(
      item => item.toolName === 'getUserName',
    );
    expect(toolCall1).toBeDefined();
    expect(await agent.drive({ session: session1 })).toBe('skipped');

    await agent.sendToolResults({
      session: session1,
      results: [
        {
          type: 'tool-result',
          toolCallId: toolCall1!.toolCallId,
          toolName: 'getUserName',
          output: { type: 'json', value: { name: 'Felix' } },
        },
      ],
    });
    expect(await agent.drive({ session: session1 })).toBe('ran');
    const finalStream = await agent.readStream({
      session: session1,
      start: { type: 'latest-api-response' },
    });
    expect(await finalStream.text).toBe('Hello, Felix!');
    expect(await finalStream.stoppedBy).toBe('model');

    const session2 = await agent.createSession({ sandboxId: 'sandbox-1' });
    const suspended = await agent.generate({
      session: session2,
      prompt: 'Greet me',
    });
    expect(suspended.stoppedBy).toBe('tool-without-execute');
    const toolCall2 = suspended.toolCalls[0];

    const resumed = await agent.generate({
      session: session2,
      messages: [
        { role: 'user', content: 'Greet me' },
        {
          role: 'assistant',
          content: [
            {
              type: 'tool-call',
              toolCallId: toolCall2.toolCallId,
              toolName: 'getUserName',
              input: {},
            },
          ],
        },
        {
          role: 'tool',
          content: [
            {
              type: 'tool-result',
              toolCallId: toolCall2.toolCallId,
              toolName: 'getUserName',
              output: { type: 'json', value: { name: 'Ada' } },
            },
          ],
        },
      ],
    });
    expect(resumed.stoppedBy).toBe('model');
    expect(resumed.text).toBe('Hello, Ada!');
  });

  test('suspends client-executed built-in askUserQuestions, validates outputSchema, bypasses approval policy, and resumes', async () => {
    const world = new InMemoryWorld();
    const questionInput: HarnessV2QuestionsToolInput = {
      allowPartialAnswers: true,
      questions: [
        {
          id: 'question-1',
          header: 'Framework',
          question: 'Which framework do you prefer?',
          options: [
            { id: 'option-1', label: 'React' },
            { id: 'option-2', label: 'Vue' },
          ],
          allowFreeForm: true,
        },
      ],
    };

    const harness: HarnessV2<{
      readonly askUserQuestions: typeof HARNESS_V2_QUESTIONS_TOOL;
    }> = {
      specificationVersion: 'harness-v2',
      harnessId: 'mock',
      capabilities: defaultCapabilities,
      builtinTools: {
        askUserQuestions: HARNESS_V2_QUESTIONS_TOOL,
      },
      async drive({ context }) {
        const currentTurn = context.log.getCurrentTurn();
        const prompt = currentTurn?.submissions.find(
          s => s.data.type === 'prompt',
        );
        const undelivered = context.log
          .getUndeliveredSubmissions()
          .find(s => s.data.type === 'prompt');
        const target = prompt ?? undelivered;
        if (target == null) return;

        await context.effect({
          key: `model:${target.id}:0`,
          name: 'model',
          replay: 'safe',
          input: {},
          deliveredSubmissionIds: [target.id],
          fn: async effectContext => {
            effectContext.emit({
              type: 'tool-call',
              toolCallId: `call-${target.id}-0`,
              toolName: 'askUserQuestions',
              input: JSON.stringify(questionInput),
            });
            return { type: 'result', value: 'step-0' };
          },
        });
        const outcome = await context.executeBuiltinTool({
          toolCallId: `call-${target.id}-0`,
          toolName: 'askUserQuestions',
          input: questionInput,
        });
        if (outcome.type === 'suspended') {
          await context.finishStep({
            stepNumber: 0,
            finishReason: { unified: 'tool-calls', raw: 'tool_use' },
            usage,
          });
          return;
        }
        await context.finishStep({
          stepNumber: 0,
          finishReason: { unified: 'tool-calls', raw: 'tool_use' },
          usage,
        });

        const answerOutput =
          outcome.type === 'result'
            ? (outcome.value.raw as HarnessV2QuestionsToolOutput)
            : undefined;
        const chosen =
          answerOutput?.action === 'answered'
            ? (answerOutput.answers['question-1']?.optionIds.join(',') ?? '')
            : (answerOutput?.action ?? 'none');

        await context.effect({
          key: `model:${target.id}:1`,
          name: 'model',
          replay: 'safe',
          input: {},
          fn: async effectContext => {
            effectContext.emit({ type: 'text-start', id: 't1' });
            effectContext.emit({
              type: 'text-delta',
              id: 't1',
              delta: `Chosen: ${chosen}`,
            });
            effectContext.emit({ type: 'text-end', id: 't1' });
            return { type: 'result', value: 'step-1' };
          },
        });
        await context.finishStep({
          stepNumber: 1,
          finishReason: { unified: 'stop', raw: 'end_turn' },
          usage,
        });
        await context.finishTurn({
          finishReason: { unified: 'stop', raw: 'end_turn' },
          totalUsage: usage,
        });
      },
    };

    const agent = new HarnessAgent({
      harness,
      world,
      builtinToolApprovalPolicy: { status: 'user-approval' },
      getSandboxSession: async () => createMockSandboxSession(),
    });

    const session = await agent.createSession({ sandboxId: 'sandbox-1' });
    const first = await agent.generate({
      session,
      prompt: 'Ask my preferred framework',
    });
    expect(first.stoppedBy).toBe('tool-without-execute');
    const toolCall = first.toolCalls.find(
      call => call.toolName === 'askUserQuestions',
    );
    expect(toolCall).toBeDefined();
    expect(toolCall!.input).toEqual(questionInput);

    await expect(
      agent.sendToolResults({
        session,
        results: [
          {
            type: 'tool-result',
            toolCallId: toolCall!.toolCallId,
            toolName: 'askUserQuestions',
            output: { type: 'json', value: { action: 'invalid-action' } },
          },
        ],
      }),
    ).rejects.toThrow(/invalid client tool result output/i);

    const validOutput: HarnessV2QuestionsToolOutput = {
      action: 'answered',
      answers: {
        'question-1': { optionIds: ['option-1'] },
      },
    };
    const resumed = await agent.generate({
      session,
      messages: [
        { role: 'user', content: 'Ask my preferred framework' },
        {
          role: 'assistant',
          content: [
            {
              type: 'tool-call',
              toolCallId: toolCall!.toolCallId,
              toolName: 'askUserQuestions',
              input: questionInput,
            },
          ],
        },
        {
          role: 'tool',
          content: [
            {
              type: 'tool-result',
              toolCallId: toolCall!.toolCallId,
              toolName: 'askUserQuestions',
              output: { type: 'json', value: validOutput },
            },
          ],
        },
      ],
    });
    expect(resumed.stoppedBy).toBe('model');
    expect(resumed.text).toBe('Chosen: option-1');
  });
});

describe('responseMessages', () => {
  test.each(['generate', 'stream'] as const)(
    '%s returns responseMessages across steps and reuses toModelOutput once',
    async mode => {
      let conversionCount = 0;
      const pngBytes = new Uint8Array([137, 80, 78, 71]);
      const inspectImage = tool({
        description: 'Inspect an image.',
        inputSchema: z.object({}),
        execute: async () => ({ status: 'ready' }),
        toModelOutput: async () => {
          conversionCount++;
          return {
            type: 'content',
            value: [
              { type: 'text', text: 'marker-abc' },
              {
                type: 'file',
                mediaType: 'image/png',
                data: { type: 'data', data: pngBytes },
              },
            ],
          };
        },
      });

      const harness: HarnessV2 = {
        specificationVersion: 'harness-v2',
        harnessId: 'response-messages-test',
        capabilities: defaultCapabilities,
        builtinTools: {},
        async drive({ context }) {
          const target = context.log
            .getUndeliveredSubmissions()
            .find(s => s.data.type === 'prompt');
          if (target == null) return;

          await context.effect({
            key: `model:${target.id}:0`,
            name: 'model',
            replay: 'safe',
            input: {},
            deliveredSubmissionIds: [target.id],
            fn: async effectContext => {
              effectContext.emit({
                type: 'tool-call',
                toolCallId: 'call-1',
                toolName: 'inspectImage',
                input: '{}',
              });
              return { type: 'result', value: 'step-0' };
            },
          });
          const toolOutcome = await context.executeHostTool({
            toolCallId: 'call-1',
            toolName: 'inspectImage',
            input: {},
          });
          if (toolOutcome.type !== 'result') {
            throw new Error(
              `Expected host tool result, got: ${JSON.stringify(toolOutcome)}`,
            );
          }
          await context.finishStep({
            stepNumber: 0,
            finishReason: { unified: 'tool-calls', raw: 'tool_use' },
            usage,
          });
          await context.effect({
            key: `model:${target.id}:1`,
            name: 'model',
            replay: 'safe',
            input: {},
            fn: async effectContext => {
              effectContext.emit({ type: 'text-start', id: 'text-1' });
              effectContext.emit({
                type: 'text-delta',
                id: 'text-1',
                delta: 'Saw marker-abc',
              });
              effectContext.emit({ type: 'text-end', id: 'text-1' });
              return { type: 'result', value: 'step-1' };
            },
          });
          await context.finishStep({
            stepNumber: 1,
            finishReason: { unified: 'stop', raw: 'end_turn' },
            usage,
          });
          await context.finishTurn({
            finishReason: { unified: 'stop', raw: 'end_turn' },
            totalUsage: usage,
          });
        },
      };

      const agent = new HarnessAgent({
        harness,
        tools: { inspectImage },
        getSandboxSession: async () => createMockSandboxSession(),
      });
      const session = await agent.createSession({ sandboxId: 'sandbox-1' });

      const streamToolResultParts: Array<Record<string, unknown>> = [];
      let responseMessages: Awaited<
        Awaited<ReturnType<typeof agent.stream>>['responseMessages']
      >;
      let toolResults: Awaited<
        Awaited<ReturnType<typeof agent.stream>>['toolResults']
      >;

      if (mode === 'generate') {
        const result = await agent.generate({ session, prompt: 'Inspect it.' });
        responseMessages = result.responseMessages;
        toolResults = result.toolResults;
      } else {
        const result = await agent.stream({ session, prompt: 'Inspect it.' });
        for await (const part of result.fullStream) {
          if (part.type === 'tool-result') {
            streamToolResultParts.push(part);
          }
        }
        responseMessages = await result.responseMessages;
        toolResults = await result.toolResults;
      }

      expect(conversionCount).toBe(1);
      expect(toolResults).toEqual([
        expect.objectContaining({
          toolName: 'inspectImage',
          output: { status: 'ready' },
        }),
      ]);
      for (const part of streamToolResultParts) {
        expect(part).not.toHaveProperty('modelOutput');
      }
      expect(responseMessages).toEqual([
        {
          role: 'assistant',
          content: [
            {
              type: 'tool-call',
              toolCallId: 'call-1',
              toolName: 'inspectImage',
              input: {},
            },
          ],
        },
        {
          role: 'tool',
          content: [
            {
              type: 'tool-result',
              toolCallId: 'call-1',
              toolName: 'inspectImage',
              output: {
                type: 'content',
                value: [
                  { type: 'text', text: 'marker-abc' },
                  {
                    type: 'file',
                    mediaType: 'image/png',
                    data: { type: 'data', data: 'iVBORw==' },
                  },
                ],
              },
            },
          ],
        },
        {
          role: 'assistant',
          content: [{ type: 'text', text: 'Saw marker-abc' }],
        },
      ]);
    },
  );
});

describe('non-durable checkpoints (exportCheckpoint / createSession({ resumeFrom }))', () => {
  function createDurableWorldWrapper(): World {
    const inner = new InMemoryWorld();
    return {
      specVersion: inner.specVersion,
      runs: inner.runs,
      steps: inner.steps,
      events: inner.events,
      hooks: inner.hooks,
      streams: inner.streams,
      queue: inner.queue,
      createQueueHandler: inner.createQueueHandler.bind(inner),
      getDeploymentId: inner.getDeploymentId.bind(inner),
      start: inner.start.bind(inner),
      close: inner.close.bind(inner),
    };
  }

  test('exports a checkpoint and restores it on a fresh non-durable HarnessAgent', async () => {
    const seenPromptCounts: number[] = [];
    const harness = createFakeHarness({
      afterModel: async ({ context }) => {
        seenPromptCounts.push(context.log.getTurns().length);
      },
    });
    const sandboxSession = createMockSandboxSession();

    const agent1 = new HarnessAgent({
      harness,
      getSandboxSession: async () => sandboxSession,
    });
    const session1 = await agent1.createSession({
      sessionId: 'chat-1',
      sandboxId: 'sbx-1',
      sandboxSession,
    });
    await agent1.generate({ session: session1, prompt: 'First turn' });

    const checkpoint = await agent1.exportCheckpoint({ session: session1 });
    expect(checkpoint.runId).toBe(session1.runId);
    const serialized = JSON.parse(JSON.stringify(checkpoint));

    const agent2 = new HarnessAgent({
      harness,
      getSandboxSession: async () => sandboxSession,
    });
    const session2 = await agent2.createSession({
      resumeFrom: serialized,
      sessionId: 'chat-1',
      sandboxId: 'sbx-1',
      sandboxSession,
    });
    expect(session2.sessionId).toBe('chat-1');
    expect(session2.sandboxId).toBe('sbx-1');
    expect(session2.runId).toBe(session1.runId);

    await agent2.generate({ session: session2, prompt: 'Second turn' });
    expect(seenPromptCounts).toEqual([1, 2]);
  });

  test('evicts the run from the internal InMemoryWorld when evict: true is passed', async () => {
    const sandboxSession = createMockSandboxSession();
    const agent = new HarnessAgent({
      harness: fakeHarness,
      getSandboxSession: async () => sandboxSession,
    });
    const session = await agent.createSession({
      sandboxId: 'sbx-evict',
      sandboxSession,
    });
    await agent.generate({ session, prompt: 'Hello' });

    const checkpoint = await agent.exportCheckpoint({
      session,
      evict: true,
    });

    await expect(
      agent.createSession({ runId: session.runId, sandboxSession }),
    ).rejects.toThrow();

    const restored = await agent.createSession({
      resumeFrom: checkpoint,
      sandboxSession,
    });
    expect(restored.runId).toBe(session.runId);
    expect(restored.sandboxId).toBe('sbx-evict');
  });

  test('rejects exportCheckpoint() and createSession({ resumeFrom }) in durable mode', async () => {
    const sandboxSession = createMockSandboxSession();
    const durableAgent = new HarnessAgent({
      id: 'durable-checkpoint-test',
      harness: fakeHarness,
      world: createDurableWorldWrapper(),
      getSandboxSession: async () => sandboxSession,
    });
    const session = await durableAgent.createSession({
      sandboxId: 'sbx-durable',
      sandboxSession,
    });

    await expect(durableAgent.exportCheckpoint({ session })).rejects.toThrow(
      'only supported in non-durable mode',
    );

    await expect(
      durableAgent.createSession({
        resumeFrom: { runId: session.runId, data: {} },
        sandboxSession,
      }),
    ).rejects.toThrow('only supported in non-durable mode');
  });

  test('rejects mismatched runId or sessionId when restoring from checkpoint', async () => {
    const sandboxSession = createMockSandboxSession();
    const agent = new HarnessAgent({
      harness: fakeHarness,
      getSandboxSession: async () => sandboxSession,
    });
    const session = await agent.createSession({
      sessionId: 'chat-a',
      sandboxId: 'sbx-a',
      sandboxSession,
    });
    const checkpoint = await agent.exportCheckpoint({ session });

    await expect(
      agent.createSession({
        resumeFrom: checkpoint,
        runId: 'wrun_other',
        sandboxSession,
      }),
    ).rejects.toThrow('`runId` must match `resumeFrom.runId`');

    await expect(
      agent.createSession({
        resumeFrom: checkpoint,
        sessionId: 'chat-b',
        sandboxSession,
      }),
    ).rejects.toThrow('`sessionId` does not match');
  });

  test('does not overwrite an existing run when restoring an older checkpoint with a mismatched sessionId or sandboxId', async () => {
    const sandboxSession = createMockSandboxSession();
    const seenPromptCounts: number[] = [];
    const harness = createFakeHarness({
      afterModel: async ({ context }) => {
        seenPromptCounts.push(context.log.getTurns().length);
      },
    });
    const agent = new HarnessAgent({
      harness,
      getSandboxSession: async () => sandboxSession,
    });
    const session = await agent.createSession({
      sessionId: 'chat-live',
      sandboxId: 'sbx-live',
      sandboxSession,
    });

    await agent.generate({ session, prompt: 'turn 1' });
    const olderCheckpoint = await agent.exportCheckpoint({ session });

    await agent.generate({ session, prompt: 'turn 2' });

    await expect(
      agent.createSession({
        resumeFrom: olderCheckpoint,
        sessionId: 'chat-other',
        sandboxSession,
      }),
    ).rejects.toThrow('`sessionId` does not match');

    await expect(
      agent.createSession({
        resumeFrom: olderCheckpoint,
        sandboxId: 'sbx-other',
      }),
    ).rejects.toThrow('`sandboxId` does not match');

    await agent.generate({ session, prompt: 'turn 3' });
    expect(seenPromptCounts).toEqual([1, 2, 3]);
  });

  test('streams local drives via in-process tap without World stream reads or redundant events.list RPCs', async () => {
    const world = new InMemoryWorld();
    const agent = new HarnessAgent({
      harness: createFakeHarness(),
      world,
      getSandboxSession,
    });
    const session = await agent.createSession({ sandboxId: 'sandbox-1' });

    const listSpy = vi.spyOn(world.events, 'list');
    const getInfoSpy = vi.spyOn(world.streams, 'getInfo');
    const getStreamSpy = vi.spyOn(world.streams, 'get');
    const writeStreamSpy = vi.spyOn(world.streams, 'write');

    const result = await agent.stream({ session, prompt: 'hi there' });
    expect(await result.text).toBe('echo: hi there');

    const outputStreamName = session.getStreamName();
    expect(
      getInfoSpy.mock.calls.filter(([, name]) => name === outputStreamName),
    ).toEqual([]);
    expect(
      getStreamSpy.mock.calls.filter(([, name]) => name === outputStreamName),
    ).toEqual([]);
    expect(
      writeStreamSpy.mock.calls.filter(([, name]) => name === outputStreamName)
        .length,
    ).toBeGreaterThan(0);
    expect(listSpy.mock.calls.length).toBeLessThanOrEqual(5);

    const replayed = await agent.readStream({ session });
    expect(await replayed.text).toBe('echo: hi there');
  });
});

describe('HarnessAgent v2 providerOptions', () => {
  test('clones and forwards providerOptions in turn settings when supported', async () => {
    const observedProviderOptions: unknown[] = [];
    const testHarness: HarnessV2 = {
      specificationVersion: 'harness-v2',
      harnessId: 'provider-options-harness',
      capabilities: {
        ...defaultCapabilities,
        providerOptions: true,
      },
      builtinTools: {},
      async drive({ context }) {
        const prompt = context.log
          .getUndeliveredSubmissions()
          .find(s => s.data.type === 'prompt');
        if (prompt == null || prompt.data.type !== 'prompt') return;
        observedProviderOptions.push(prompt.data.settings.providerOptions);
        await context.effect({
          key: `model:${prompt.id}:0`,
          name: 'model',
          replay: 'safe',
          input: null,
          deliveredSubmissionIds: [prompt.id],
          fn: async effectContext => {
            effectContext.emit({ type: 'text-start', id: 't1' });
            effectContext.emit({ type: 'text-delta', id: 't1', delta: 'ok' });
            effectContext.emit({ type: 'text-end', id: 't1' });
            return null;
          },
        });
        await context.finishStep({ stepNumber: 0, finishReason, usage });
        await context.finishTurn({ finishReason, totalUsage: usage });
      },
    };

    const providerOptions = {
      gateway: { order: ['anthropic', 'bedrock'] },
    };
    const agent = new HarnessAgent({
      harness: testHarness,
      providerOptions,
      getSandboxSession,
    });

    providerOptions.gateway.order.push('mutated');

    const session = await agent.createSession({ sandboxId: 'sandbox-1' });
    await agent.generate({ session, prompt: 'hello' });

    expect(observedProviderOptions).toEqual([
      { gateway: { order: ['anthropic', 'bedrock'] } },
    ]);
  });

  test('supports overriding and clearing providerOptions via prepareCall', async () => {
    const observedProviderOptions: unknown[] = [];
    const testHarness: HarnessV2 = {
      specificationVersion: 'harness-v2',
      harnessId: 'provider-options-prepare-call-harness',
      capabilities: {
        ...defaultCapabilities,
        providerOptions: true,
      },
      builtinTools: {},
      async drive({ context }) {
        const prompt = context.log
          .getUndeliveredSubmissions()
          .find(s => s.data.type === 'prompt');
        if (prompt == null || prompt.data.type !== 'prompt') return;
        observedProviderOptions.push(prompt.data.settings.providerOptions);
        await context.effect({
          key: `model:${prompt.id}:0`,
          name: 'model',
          replay: 'safe',
          input: null,
          deliveredSubmissionIds: [prompt.id],
          fn: async effectContext => {
            effectContext.emit({ type: 'text-start', id: 't1' });
            effectContext.emit({ type: 'text-delta', id: 't1', delta: 'ok' });
            effectContext.emit({ type: 'text-end', id: 't1' });
            return null;
          },
        });
        await context.finishStep({ stepNumber: 0, finishReason, usage });
        await context.finishTurn({ finishReason, totalUsage: usage });
      },
    };

    const agent = new HarnessAgent({
      harness: testHarness,
      providerOptions: { gateway: { order: ['anthropic'] } },
      callOptionsSchema: z.object({ mode: z.enum(['override', 'clear']) }),
      prepareCall: ({ options, ...rest }) => ({
        ...rest,
        providerOptions:
          options.mode === 'clear'
            ? undefined
            : { gateway: { order: ['bedrock'] } },
      }),
      getSandboxSession,
    });

    const session = await agent.createSession({ sandboxId: 'sandbox-1' });
    await agent.generate({
      session,
      prompt: 'turn 1',
      options: { mode: 'override' },
    });
    await agent.generate({
      session,
      prompt: 'turn 2',
      options: { mode: 'clear' },
    });

    expect(observedProviderOptions).toEqual([
      { gateway: { order: ['bedrock'] } },
      undefined,
    ]);
  });

  test('throws HarnessCapabilityUnsupportedError when harness does not support providerOptions', async () => {
    const unsupportedHarness: HarnessV2 = {
      specificationVersion: 'harness-v2',
      harnessId: 'no-provider-options',
      capabilities: {
        ...defaultCapabilities,
        providerOptions: false,
      },
      builtinTools: {},
      drive: async () => {},
    };

    let constructorError: unknown;
    try {
      new HarnessAgent({
        harness: unsupportedHarness,
        providerOptions: { gateway: { order: ['anthropic'] } },
        getSandboxSession,
      });
    } catch (error) {
      constructorError = error;
    }
    expect(HarnessCapabilityUnsupportedError.isInstance(constructorError)).toBe(
      true,
    );

    const agentWithPrepareCall = new HarnessAgent({
      harness: unsupportedHarness,
      prepareCall: call => ({
        ...call,
        providerOptions: { gateway: { order: ['anthropic'] } },
      }),
      getSandboxSession,
    });
    const session = await agentWithPrepareCall.createSession({
      sandboxId: 'sandbox-1',
    });
    let callError: unknown;
    try {
      await agentWithPrepareCall.generate({ session, prompt: 'hello' });
    } catch (error) {
      callError = error;
    }
    expect(HarnessCapabilityUnsupportedError.isInstance(callError)).toBe(true);
  });

  test('normalizes empty providerOptions to undefined without rejecting unsupported harnesses', () => {
    const unsupportedHarness: HarnessV2 = {
      specificationVersion: 'harness-v2',
      harnessId: 'empty-provider-options',
      capabilities: {
        ...defaultCapabilities,
        providerOptions: false,
      },
      builtinTools: {},
      drive: async () => {},
    };

    expect(
      () =>
        new HarnessAgent({
          harness: unsupportedHarness,
          providerOptions: {},
          getSandboxSession,
        }),
    ).not.toThrow();
  });

  test('rejects invalid non-object providerOptions values', () => {
    const supportedHarness: HarnessV2 = {
      specificationVersion: 'harness-v2',
      harnessId: 'invalid-provider-options',
      capabilities: {
        ...defaultCapabilities,
        providerOptions: true,
      },
      builtinTools: {},
      drive: async () => {},
    };

    expect(
      () =>
        new HarnessAgent({
          harness: supportedHarness,
          providerOptions: [] as never,
          getSandboxSession,
        }),
    ).toThrow('HarnessAgent: `providerOptions` must be an object.');

    expect(
      () =>
        new HarnessAgent({
          harness: supportedHarness,
          providerOptions: {
            gateway: 'invalid' as never,
          },
          getSandboxSession,
        }),
    ).toThrow('HarnessAgent: `providerOptions.gateway` must be an object.');
  });
});
