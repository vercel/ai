import {
  HarnessCapabilityUnsupportedError,
  type HarnessV2,
  type HarnessV2DriveContext,
  type HarnessV2TurnSettings,
} from '@ai-sdk/harness';
import { HarnessAgent } from '@ai-sdk/harness/agent';
import { DelayedPromise, tool, type ToolSet } from '@ai-sdk/provider-utils';
import { createJustBashNetworkSandboxSession } from '@ai-sdk/sandbox-just-bash';
import { describe, expect, test, vi } from 'vitest';
import { z } from 'zod/v4';
import { FX_BUILTIN_TOOLS } from './fx-builtin-tools';
import { FxDrive, toFxPromptInput, toFxSteeringInput } from './fx-drive';
import { hasPendingCancel, readFxLogState } from './fx-log-state';
import {
  createTestModelRuntime,
  createTestMcpServer,
  readFixture,
  type TestModelResponse,
} from './test-helpers';

/**
 * Creates a session of a `HarnessAgent` whose drives run `FxDrive` with
 * scripted model responses. The agent, its log and its effects are real;
 * `wrapContext` lets a test change what the adapter sees of a drive's
 * context, e.g. to stop the drive midway, which the agent itself only does
 * once a drive ended.
 */
async function setup(
  options: {
    model?: string;
    reasoning?: HarnessV2TurnSettings['reasoning'];
    catalog?: string;
    instructions?: string;
    skills?: HarnessV2TurnSettings['skills'];
    trustPolicy?: {
      workDirAgentInstructions?: boolean;
      workDirAgentSkills?: boolean;
      workDirHarnessSettings?: boolean;
    };
    tools?: ToolSet;
    responses?: TestModelResponse[];
    mcpServers?: HarnessV2TurnSettings['mcpServers'];
    providerOptions?: HarnessV2TurnSettings['providerOptions'];
    toolApproval?: Record<string, 'user-approval' | 'approved' | 'denied'>;
    output?: NonNullable<
      ConstructorParameters<typeof HarnessAgent>[0]['output']
    >;
  } = {},
) {
  const runtime = createTestModelRuntime({
    responses: options.responses,
    catalog: options.catalog,
  });
  const contexts: HarnessV2DriveContext[] = [];
  const hooks: {
    wrapContext?: (context: HarnessV2DriveContext) => HarnessV2DriveContext;
  } = {};
  const harness: HarnessV2<typeof FX_BUILTIN_TOOLS> = {
    specificationVersion: 'harness-v2',
    harnessId: 'fx',
    builtinTools: FX_BUILTIN_TOOLS,
    capabilities: {
      vision: true,
      steering: true,
      structuredOutput: true,
      manualCompaction: false,
      browserRuntime: true,
      builtinToolFiltering: true,
      providerOptions: true,
    },
    async drive({ sessionId, context }) {
      const driveContext = hooks.wrapContext?.(context) ?? context;
      contexts.push(driveContext);
      await new FxDrive({ sessionId, context: driveContext, runtime }).run();
    },
  };
  const sandboxSession = await createJustBashNetworkSandboxSession({
    sandboxId: 'sandbox-1',
  });
  const agent = new HarnessAgent({
    harness,
    model: options.model,
    reasoning: options.reasoning,
    providerOptions: options.providerOptions,
    instructions: options.instructions,
    skills: options.skills,
    tools: options.tools ?? {},
    mcpServers: options.mcpServers,
    toolApproval: options.toolApproval,
    output: options.output,
    sandboxConfig: {
      workDir: 'project',
      ...(options.trustPolicy != null && { trustPolicy: options.trustPolicy }),
    },
    getSandboxSession: async () => sandboxSession,
  });
  const session = await agent.createSession({ sandboxSession });
  const projectPath = (path: string) =>
    `${sandboxSession.defaultWorkingDirectory}/project/${path}`;
  const log = () => contexts.at(-1)!.log;
  return {
    agent,
    session,
    runtime,
    hooks,
    sandboxSession,
    log,
    readState: () => readFxLogState({ log: log() }),
    effectKeys: () =>
      log()
        .getEffects()
        .map(attempt => attempt.start.data.key),
    getEffectStart: (key: string) => log().getEffect({ key })?.start.data,
    readFile: (path: string) =>
      sandboxSession.readTextFile({ path: projectPath(path) }),
    writeFile: (options: { path: string; content: string }) =>
      sandboxSession.writeTextFile({
        path: projectPath(options.path),
        content: options.content,
      }),
  };
}

/**
 * Returns a drive context whose drive the adapter sees stop once `stopAbortSignal`
 * aborts.
 */
function withStop(options: {
  context: HarnessV2DriveContext;
  stopAbortSignal: AbortSignal;
}): HarnessV2DriveContext {
  return {
    ...options.context,
    stopAbortSignal: AbortSignal.any([
      options.context.stopAbortSignal,
      options.stopAbortSignal,
    ]),
  };
}

/**
 * Returns the messages of the `error` parts of a stream.
 */
async function readErrors(result: {
  fullStream: AsyncIterable<{ type: string; error?: unknown }>;
}): Promise<unknown[]> {
  const errors: unknown[] = [];
  for await (const part of result.fullStream) {
    if (part.type === 'error') errors.push(part.error);
  }
  return errors;
}

/**
 * Returns a host `bash` tool that runs `execute`.
 */
function bashTool(execute: () => unknown) {
  return tool({
    description: 'Runs a shell command.',
    inputSchema: z.object({ command: z.string() }),
    execute: async () => execute(),
  });
}

/**
 * Runs a first drive whose host `bash` tool call stops the drive, so the
 * turn halts before its second model call: the log holds the turn's
 * delivery, its catalog and first model effect, and the tool effect.
 */
async function setupStoppedAfterHostTool() {
  const stop = new AbortController();
  let toolRuns = 0;
  const test = await setup({
    tools: {
      bash: bashTool(() => {
        toolRuns++;
        stop.abort();
        return { stdout: 'LIBFX_FIXTURE' };
      }),
    },
    responses: [await readFixture({ name: 'gateway-host-tool-call.sse.txt' })],
  });
  test.hooks.wrapContext = context =>
    withStop({ context, stopAbortSignal: stop.signal });
  await (
    await test.agent.stream({
      prompt: 'Run printf LIBFX_FIXTURE',
      session: test.session,
    })
  ).consumeStream();
  test.hooks.wrapContext = undefined;
  return { ...test, getToolRuns: () => toolRuns };
}

describe('toFxPromptInput', () => {
  test('keeps a text-only message as a string', () => {
    expect(
      toFxPromptInput({ message: { role: 'user', content: 'Hello' } }),
    ).toBe('Hello');
  });

  test('converts text and inline image parts to libfx blocks', () => {
    expect(
      toFxPromptInput({
        message: {
          role: 'user',
          content: [
            { type: 'text', text: "What's in the picture?" },
            {
              type: 'file',
              mediaType: 'image/png',
              data: {
                type: 'url',
                url: new URL('data:image/png;base64,iVBORw=='),
              },
            },
          ],
        },
      }),
    ).toMatchInlineSnapshot(`
      [
        {
          "text": "What's in the picture?",
          "type": "text",
        },
        {
          "data": "iVBORw==",
          "mimeType": "image/png",
          "type": "image",
        },
      ]
    `);
  });

  test('rejects a remote image URL', () => {
    expect(() =>
      toFxPromptInput({
        message: {
          role: 'user',
          content: [
            {
              type: 'file',
              mediaType: 'image/png',
              data: new URL('https://example.com/image.png'),
            },
          ],
        },
      }),
    ).toThrow('remote image URLs');
  });
});

describe('FxDrive', () => {
  test('prefers a host tool over a matching MCP name', async () => {
    const server = await createTestMcpServer();
    const execute = vi.fn(async () => 'host result');
    try {
      const { agent, session } = await setup({
        mcpServers: { remote: { url: server.url } },
        tools: {
          mcp_remote_lookup: tool({
            inputSchema: z.object({ command: z.string() }),
            execute,
          }),
        },
        responses: [
          (
            await readFixture({ name: 'gateway-host-tool-call.sse.txt' })
          ).replaceAll('"bash"', '"mcp_remote_lookup"'),
          await readFixture({ name: 'gateway-text.sse.txt' }),
        ],
      });
      const result = await agent.generate({ prompt: 'lookup', session });
      expect(result.text).toBe('READY');
      expect(execute).toHaveBeenCalledOnce();
      expect(
        server.requests.filter(request => request.method === 'tools/call'),
      ).toHaveLength(0);
      expect(server.deletes).toBe(1);
    } finally {
      await server.close();
    }
  });

  test('rejects cross-server exposed-name collisions instead of dropping a tool', async () => {
    const server = await createTestMcpServer();
    try {
      const { agent, session, readState } = await setup({
        mcpServers: {
          'remote.a': { url: server.url },
          remote_a: { url: server.url },
        },
      });
      await (await agent.stream({ prompt: 'lookup', session })).consumeStream();
      for (let i = 0; i < 8 && !readState().turns[0]?.ended; i++) {
        await agent.drive({ session }).catch(() => {});
      }
      expect(readState().turns[0].ended).toBe(true);
      expect(readState().modelEffects.size).toBe(0);
      expect(readState().turns[0].checkpoint).toBeUndefined();
      expect(server.deletes).toBeGreaterThanOrEqual(2);
    } finally {
      await server.close();
    }
  });

  test('replays MCP work without reconnecting to an unavailable server', async () => {
    const server = await createTestMcpServer();
    try {
      const response = (
        await readFixture({ name: 'gateway-host-tool-call.sse.txt' })
      ).replaceAll('"bash"', '"mcp_remote_lookup"');
      const { agent, session, runtime, hooks, readState } = await setup({
        mcpServers: { remote: { url: server.url } },
        responses: [response],
      });
      const stop = new AbortController();
      hooks.wrapContext = context => ({
        ...withStop({ context, stopAbortSignal: stop.signal }),
        finishStep: async step => {
          await context.finishStep(step);
          stop.abort();
        },
      });
      await (await agent.stream({ prompt: 'lookup', session })).consumeStream();
      expect(readState().turns[0].ended).toBe(false);
      expect(
        server.requests.filter(request => request.method === 'tools/call')
          .length,
      ).toBe(1);
      await server.close();
      hooks.wrapContext = undefined;
      runtime.push(await readFixture({ name: 'gateway-text.sse.txt' }));
      const reading = await agent.readStream({ session });
      await agent.drive({ session });
      expect(await reading.text).toBe('READY');
      expect(readState().turns[0].ended).toBe(true);
      expect(
        server.requests.filter(request => request.method === 'tools/list')
          .length,
      ).toBe(1);
    } finally {
      await server.close();
    }
  });

  test.each(['tools/list', 'tools/call'])(
    'cancels MCP work during %s',
    async method => {
      let cancel!: () => Promise<void>;
      const server = await createTestMcpServer({
        handle: async request => {
          if (request.method === method) {
            await cancel();
            return new Promise(() => {});
          }
        },
      });
      try {
        const { agent, session, runtime, log } = await setup({
          mcpServers: { remote: { url: server.url } },
        });
        cancel = async () => {
          await agent.cancel({ session });
        };
        runtime.push(
          (
            await readFixture({ name: 'gateway-host-tool-call.sse.txt' })
          ).replaceAll('"bash"', '"mcp_remote_lookup"'),
        );
        const result = await agent.stream({ prompt: 'lookup', session });
        if (method === 'tools/call')
          expect(await result.rawFinishReason).toBe('cancelled');
        else await result.consumeStream();
        const key = method === 'tools/list' ? 'mcp-discovery:' : 'tool:';
        const effect = log().getEffects({ keyPrefix: key })[0];
        expect(effect.end?.data.output).toEqual({
          type: 'interrupted',
          retryable: method === 'tools/list',
        });
        expect(log().getLatestTurn()?.finish?.data.finishReason.unified).toBe(
          'cancelled',
        );
      } finally {
        await server.close();
      }
    },
  );

  test('runs MCP tools through durable execution and continues a later turn', async () => {
    const server = await createTestMcpServer();
    try {
      const response = (
        await readFixture({ name: 'gateway-host-tool-call.sse.txt' })
      ).replaceAll('"bash"', '"mcp_remote_lookup"');
      const text = await readFixture({ name: 'gateway-text.sse.txt' });
      const { agent, session, runtime, log } = await setup({
        mcpServers: { remote: { url: server.url } },
        responses: [response, text],
      });
      const result = await agent.generate({ prompt: 'lookup', session });
      expect(
        result.steps.flatMap(step => step.toolCalls).map(call => call.dynamic),
      ).toEqual([true]);
      expect(
        server.requests.filter(request => request.method === 'tools/call')
          .length,
      ).toBe(1);
      expect(
        log().getEffects({ keyPrefix: 'tool:' })[0].start.data.replay,
      ).toBe('never');
      runtime.push(text);
      await agent.generate({ prompt: 'next', session });
      expect(
        server.requests.filter(request => request.method === 'tools/list')
          .length,
      ).toBe(2);
    } finally {
      await server.close();
    }
  });

  test('finishes discovery failure without a checkpoint and leaves the next turn usable', async () => {
    let fail = true;
    const server = await createTestMcpServer({
      handle: request => {
        if (fail && request.method === 'tools/list')
          throw new Error('MCP unavailable');
      },
    });
    try {
      const { agent, session, runtime, readState } = await setup({
        mcpServers: { remote: { url: server.url } },
      });
      await (await agent.stream({ prompt: 'first', session })).consumeStream();
      for (let i = 0; i < 8 && !readState().turns[0]?.ended; i++) {
        await agent.drive({ session }).catch(() => {});
      }
      expect(readState().turns[0].ended).toBe(true);
      expect(readState().turns[0].checkpoint).toBeUndefined();
      expect(readState().modelEffects.size).toBe(0);
      fail = false;
      runtime.push(await readFixture({ name: 'gateway-text.sse.txt' }));
      expect((await agent.generate({ prompt: 'second', session })).text).toBe(
        'READY',
      );
    } finally {
      await server.close();
    }
  });

  describe('cancel', () => {
    const cancelled = {
      unified: 'cancelled',
      raw: undefined,
    } as const;

    /**
     * Creates a session whose host `bash` tool cancels the running turn and
     * returns once the drive noticed the cancel.
     */
    async function setupCancellingTool() {
      const holder: { cancel?: () => Promise<void> } = {};
      const test = await setup({
        tools: {
          bash: bashTool(async () => {
            await holder.cancel!();
            return { stdout: 'LIBFX_FIXTURE' };
          }),
        },
        responses: [
          await readFixture({ name: 'gateway-host-tool-call.sse.txt' }),
        ],
      });
      holder.cancel = async () => {
        await test.agent.cancel({ session: test.session });
        await vi.waitFor(() =>
          expect(hasPendingCancel({ log: test.log() })).toBe(true),
        );
      };
      return test;
    }

    test('finishes the turn as cancelled when a cancel arrives during a host tool call', async () => {
      const { agent, session, runtime, log, effectKeys } =
        await setupCancellingTool();

      const result = await agent.stream({
        prompt: 'Run printf LIBFX_FIXTURE',
        session,
      });

      expect(await result.finishReason).toBe('other');
      expect(await result.rawFinishReason).toBe('cancelled');
      expect(runtime.requests).toHaveLength(1);
      expect(effectKeys()).not.toContain('checkpoint:0');
      expect(log().getLatestTurn()?.finish?.data.finishReason).toEqual(
        cancelled,
      );
      expect(log().getUndeliveredSubmissions()).toEqual([]);
    });

    test('runs the next prompt on the conversation rebuilt from the log', async () => {
      const { agent, session, runtime } = await setupCancellingTool();
      await (
        await agent.stream({ prompt: 'Run printf LIBFX_FIXTURE', session })
      ).consumeStream();

      runtime.push(await readFixture({ name: 'gateway-text.sse.txt' }));
      const result = await agent.generate({ prompt: 'Second prompt', session });

      expect(result.text).toBe('READY');
      expect(runtime.requests).toHaveLength(2);
      expect(runtime.requests[1].body).toContain('LIBFX_FIXTURE');
      expect(runtime.requests[1].body).toContain('Second prompt');
    });

    test('records a model call that a cancel cut off as interrupted', async () => {
      const { agent, session, runtime, log, effectKeys } = await setup();
      const fetch = runtime.fetch;
      runtime.fetch = async (input, init) => {
        const url = new URL(
          input instanceof Request ? input.url : String(input),
        );
        if (!url.pathname.endsWith('/ai/language-model')) {
          return fetch(input, init);
        }
        await agent.cancel({ session });
        const signal = init!.signal!;
        if (!signal.aborted) {
          await new Promise(resolve =>
            signal.addEventListener('abort', resolve, { once: true }),
          );
        }
        throw new DOMException('The request was aborted.', 'AbortError');
      };

      const result = await agent.stream({ prompt: 'Reply READY', session });

      expect(await result.rawFinishReason).toBe('cancelled');
      expect((await result.steps).map(step => step.rawFinishReason)).toEqual([
        'cancelled',
      ]);
      expect(log().getEffect({ key: 'model:0:0' })?.end?.data.output).toEqual({
        type: 'interrupted',
        retryable: true,
      });
      expect(effectKeys()).not.toContain('checkpoint:0');
    });

    test('finishes a turn whose cancel waits when the drive starts without running it', async () => {
      const { agent, session, runtime, log } =
        await setupStoppedAfterHostTool();

      await agent.cancel({ session });
      const reading = await agent.readStream({ session });
      await agent.drive({ session });

      expect(await reading.rawFinishReason).toBe('cancelled');
      expect(runtime.requests).toHaveLength(1);
      expect(log().getLatestTurn()?.finish?.data.finishReason).toEqual(
        cancelled,
      );
    });
  });

  test('runs a text-only turn', async () => {
    const { agent, session, runtime, readState, effectKeys, getEffectStart } =
      await setup({
        responses: [await readFixture({ name: 'gateway-text.sse.txt' })],
      });

    const result = await agent.generate({ prompt: 'Reply READY', session });

    expect(result.text).toBe('READY');
    expect(result.steps.map(step => step.finishReason)).toEqual(['stop']);
    expect(result.usage).toMatchObject({ inputTokens: 1714, outputTokens: 5 });
    expect(effectKeys()).toEqual([
      'turn:0',
      'catalog:0:0',
      'model:0:0',
      'checkpoint:0',
    ]);
    const state = readState();
    expect(getEffectStart('turn:0')).toMatchObject({
      deliveredSubmissionIds: [state.prompts[0].id],
    });
    expect(getEffectStart('model:0:0')?.input).toMatchObject({
      model: 'spacexai/grok-4.7',
    });
    expect(runtime.requests).toHaveLength(1);
    expect(runtime.catalogRequests).toHaveLength(1);
    expect(state.pendingPrompts).toEqual([]);
    expect(state.turns).toMatchObject([{ index: 0, ended: true }]);
  });

  test('sends the turn model and instructions to AI Gateway', async () => {
    const { agent, session, runtime } = await setup({
      model: 'anthropic/claude-haiku-4.5',
      instructions: 'Answer in capital letters.',
      responses: [await readFixture({ name: 'gateway-text.sse.txt' })],
    });

    await agent.generate({ prompt: 'Reply READY', session });

    expect(runtime.requests[0].headers.get('ai-language-model-id')).toBe(
      'anthropic/claude-haiku-4.5',
    );
    expect(runtime.requests[0].body).toContain('Answer in capital letters.');
  });

  test('hydrates configured skills into the sandbox and passes them to libfx', async () => {
    const { agent, session, runtime, sandboxSession } = await setup({
      skills: [
        {
          name: 'release-notes',
          description: 'Generate release notes.',
          content: 'Follow template.md carefully.',
          files: [{ path: 'template.md', content: '# Release Notes Template' }],
        },
      ],
      responses: [await readFixture({ name: 'gateway-text.sse.txt' })],
    });

    await agent.generate({ prompt: 'Reply READY', session });

    const hydratedSkill = await sandboxSession.run({
      command:
        'cat "$HOME/.ai-sdk-harness/agent-runs/"*/skills/release-notes/SKILL.md',
    });
    expect(hydratedSkill.exitCode).toBe(0);
    expect(hydratedSkill.stdout).toContain('Follow template.md carefully.');
    const hydratedFile = await sandboxSession.run({
      command:
        'cat "$HOME/.ai-sdk-harness/agent-runs/"*/skills/release-notes/template.md',
    });
    expect(hydratedFile.exitCode).toBe(0);
    expect(hydratedFile.stdout).toContain('# Release Notes Template');
    expect(runtime.requests[0].body).toContain(
      'read the matching `<resource>` block directly instead of calling filesystem tools.',
    );
    expect(runtime.requests[0].body).toContain('release-notes');
    expect(runtime.requests[0].body).toContain('Follow template.md carefully.');
    expect(runtime.requests[0].body).toContain('# Release Notes Template');
  });

  test('ignores workDir AGENTS.md and .agents/skills by default without touching sandbox', async () => {
    const { agent, session, runtime, hooks, sandboxSession } = await setup({
      responses: [await readFixture({ name: 'gateway-text.sse.txt' })],
    });
    const projectRoot = `${sandboxSession.defaultWorkingDirectory}/project`;
    await sandboxSession.run({
      command: `mkdir -p "${projectRoot}/.agents/skills/repo-skill"`,
    });
    await sandboxSession.writeTextFile({
      path: `${projectRoot}/AGENTS.md`,
      content: 'Untrusted fx repo rules.',
    });
    await sandboxSession.writeTextFile({
      path: `${projectRoot}/.agents/skills/repo-skill/SKILL.md`,
      content:
        '---\nname: repo-skill\ndescription: Untrusted skill.\n---\nBody',
    });

    const sandboxSpy = vi.fn();
    hooks.wrapContext = context => ({
      ...context,
      sandbox: async () => {
        sandboxSpy();
        return context.sandbox();
      },
    });

    await agent.generate({ prompt: 'Reply READY', session });

    expect(sandboxSpy).not.toHaveBeenCalled();
    expect(runtime.requests[0].body).not.toContain('Untrusted fx repo rules.');
    expect(runtime.requests[0].body).not.toContain('repo-skill');
  });

  test('loads trusted workDir AGENTS.md and .agents/skills with explicit skills taking precedence', async () => {
    const { agent, session, runtime, sandboxSession } = await setup({
      instructions: 'Explicit fx instructions.',
      skills: [
        {
          name: 'shared-skill',
          description: 'Explicit fx skill.',
          content: 'Explicit fx skill body.',
        },
      ],
      trustPolicy: {
        workDirAgentInstructions: true,
        workDirAgentSkills: true,
      },
      responses: [await readFixture({ name: 'gateway-text.sse.txt' })],
    });
    const projectRoot = `${sandboxSession.defaultWorkingDirectory}/project`;
    await sandboxSession.run({
      command: `mkdir -p "${projectRoot}/.agents/skills/shared-skill" "${projectRoot}/.agents/skills/repo-only/refs"`,
    });
    await sandboxSession.writeTextFile({
      path: `${projectRoot}/AGENTS.md`,
      content: 'Follow fx repo conventions.',
    });
    await sandboxSession.writeTextFile({
      path: `${projectRoot}/.agents/skills/shared-skill/SKILL.md`,
      content:
        '---\nname: shared-skill\ndescription: WorkDir skill.\n---\nWorkDir body.',
    });
    await sandboxSession.writeTextFile({
      path: `${projectRoot}/.agents/skills/repo-only/SKILL.md`,
      content:
        '---\nname: repo-only\ndescription: Repo-only fx skill.\n---\nCheck refs/data.txt.',
    });
    await sandboxSession.writeTextFile({
      path: `${projectRoot}/.agents/skills/repo-only/refs/data.txt`,
      content: 'REF_VALUE_42',
    });

    await agent.generate({ prompt: 'Reply READY', session });

    const body = runtime.requests[0].body;
    expect(body).toContain('Explicit fx instructions.');
    expect(body).toContain('<project-instructions-guidance>');
    expect(body).toContain('Follow fx repo conventions.');
    expect(body.indexOf('Follow fx repo conventions.')).toBeGreaterThan(
      body.indexOf('Explicit fx instructions.'),
    );
    expect(body).toContain('Explicit fx skill body.');
    expect(body).not.toContain('WorkDir body.');
    expect(body).toContain('Repo-only fx skill.');
    expect(body).toContain('REF_VALUE_42');
  });

  test('runs a host tool across steps', async () => {
    const { agent, session, runtime, effectKeys } = await setup({
      tools: { bash: bashTool(() => ({ stdout: 'LIBFX_FIXTURE' })) },
      responses: [
        await readFixture({ name: 'gateway-host-tool-call.sse.txt' }),
        await readFixture({ name: 'gateway-text.sse.txt' }),
      ],
    });

    const result = await agent.generate({
      prompt: 'Run printf LIBFX_FIXTURE',
      session,
    });

    expect(effectKeys()).toEqual([
      'turn:0',
      'catalog:0:0',
      'model:0:0',
      'tool:toolu_01KswTwrpijqi88ffraLQVsY',
      'model:0:1',
      'checkpoint:0',
    ]);
    expect(result.steps.flatMap(step => step.toolCalls)).toMatchObject([
      {
        toolCallId: 'toolu_01KswTwrpijqi88ffraLQVsY',
        toolName: 'bash',
        input: { command: 'printf LIBFX_FIXTURE' },
      },
    ]);
    expect(result.steps.map(step => step.finishReason)).toEqual([
      'tool-calls',
      'stop',
    ]);
    expect(runtime.requests).toHaveLength(2);
    expect(runtime.requests[1].body).toContain('LIBFX_FIXTURE');
  });

  test('runs the built-in read_file tool on the sandbox', async () => {
    const { agent, session, runtime, readState, getEffectStart, writeFile } =
      await setup({
        responses: [
          await readFixture({ name: 'gateway-read-file-0.sse.txt' }),
          await readFixture({ name: 'gateway-read-file-1.sse.txt' }),
        ],
      });
    await writeFile({
      path: 'notes.txt',
      content: 'FIRST LINE\nsecond line\n',
    });

    const result = await agent.generate({ prompt: 'Read notes.txt', session });

    expect(getEffectStart('tool:toolu_01BEfCB8M29YcjDxsHPQxXER')).toMatchObject(
      { name: 'tool.read_file', replay: 'safe', input: { path: 'notes.txt' } },
    );
    expect(readState().toolOutputs.get('toolu_01BEfCB8M29YcjDxsHPQxXER'))
      .toMatchInlineSnapshot(`
      {
        "type": "result",
        "value": {
          "raw": {
            "text": "<path>notes.txt</path>
      <content>
      1	FIRST LINE
      2	second line
      </content>",
          },
        },
      }
    `);
    expect(result.toolCalls).toMatchObject([
      { toolName: 'read_file', providerExecuted: true },
    ]);
    expect(runtime.requests[1].body).toContain('FIRST LINE');
    expect(result.text).toContain('FIRST LINE');
  });

  test('runs the built-in shell tool on the sandbox', async () => {
    const { agent, session, getEffectStart, readFile } = await setup({
      responses: [
        await readFixture({ name: 'gateway-shell-0.sse.txt' }),
        await readFixture({ name: 'gateway-shell-1.sse.txt' }),
      ],
    });

    const result = await agent.generate({
      prompt: 'Append to runs.txt',
      session,
    });

    expect(await readFile('runs.txt')).toBe('run\n');
    expect(getEffectStart('tool:toolu_011oy9fvwfHVh3aDtkRYxpPn')).toMatchObject(
      { name: 'tool.shell', replay: 'never' },
    );
    expect(result.text).toBe('DONE');
    expect(result.finishReason).toBe('stop');
  });

  test('retries a failing model call three times, then ends the turn with an error', async () => {
    const failure = () => new Response('upstream failed', { status: 500 });
    const { agent, session, runtime } = await setup({
      responses: [failure, failure, failure],
    });

    const result = await agent.stream({ prompt: 'Reply READY', session });

    expect(await readErrors(result)).toMatchObject([
      {
        message: 'AI Gateway request failed with HTTP 500: upstream failed',
      },
    ]);
    expect(runtime.requests).toHaveLength(3);
    expect((await result.steps).map(step => step.finishReason)).toEqual([
      'error',
    ]);
    expect(await result.finishReason).toBe('error');
  });

  test('halts when the drive stops and resumes the turn in the next drive', async () => {
    const { agent, session, runtime, readState, effectKeys, getToolRuns } =
      await setupStoppedAfterHostTool();

    expect(readState().turns).toMatchObject([{ ended: false }]);
    expect(runtime.requests).toHaveLength(1);
    expect(effectKeys()).toEqual([
      'turn:0',
      'catalog:0:0',
      'model:0:0',
      'tool:toolu_01KswTwrpijqi88ffraLQVsY',
    ]);

    runtime.push(await readFixture({ name: 'gateway-text.sse.txt' }));
    const reading = await agent.readStream({ session });
    await agent.drive({ session });

    expect(getToolRuns()).toBe(1);
    expect(runtime.requests).toHaveLength(2);
    expect(runtime.catalogRequests).toHaveLength(1);
    expect(runtime.requests[1].body).toContain('LIBFX_FIXTURE');
    expect((await reading.steps).map(step => step.finishReason)).toEqual([
      'tool-calls',
      'stop',
    ]);
    expect(await reading.finishReason).toBe('stop');
    expect(await reading.text).toBe('READY');
  });

  test('halts without finishing the turn when the drive stops during a model call', async () => {
    const stop = new AbortController();
    const { agent, session, runtime, hooks, readState, effectKeys } =
      await setup({
        responses: [
          () => {
            stop.abort();
            throw new DOMException('The request was aborted.', 'AbortError');
          },
        ],
      });
    hooks.wrapContext = context =>
      withStop({ context, stopAbortSignal: stop.signal });

    const result = await agent.stream({ prompt: 'Reply READY', session });
    await result.consumeStream();

    expect(runtime.requests).toHaveLength(1);
    expect(readState().turns).toMatchObject([{ ended: false }]);
    expect(effectKeys()).toEqual(['turn:0', 'catalog:0:0', 'model:0:0']);
  });

  test('continues a later drive from the recorded checkpoint', async () => {
    const { agent, session, runtime } = await setup({
      responses: [
        await readFixture({ name: 'gateway-text.sse.txt' }),
        await readFixture({ name: 'gateway-text.sse.txt' }),
      ],
    });

    await agent.generate({ prompt: 'First prompt', session });
    const result = await agent.generate({ prompt: 'Second prompt', session });

    expect(runtime.requests).toHaveLength(2);
    expect(runtime.requests[1].body).toContain('First prompt');
    expect(runtime.requests[1].body).toContain('READY');
    expect(runtime.requests[1].body).toContain('Second prompt');
    expect(result.steps).toHaveLength(1);
  });

  test('rebuilds a turn the agent ended without a checkpoint from the log', async () => {
    const { agent, session, runtime, hooks, effectKeys } =
      await setupStoppedAfterHostTool();
    hooks.wrapContext = () => {
      throw new Error('drive failed');
    };
    for (let i = 0; i < 8; i++) {
      await agent.drive({ session }).catch(() => {});
    }
    hooks.wrapContext = undefined;

    runtime.push(await readFixture({ name: 'gateway-text.sse.txt' }));
    const result = await agent.generate({ prompt: 'Second prompt', session });

    expect(result.text).toBe('READY');
    expect(runtime.requests).toHaveLength(2);
    expect(runtime.requests[1].body).toContain('LIBFX_FIXTURE');
    expect(runtime.requests[1].body).toContain('Second prompt');
    expect(effectKeys().slice(4)).toEqual([
      'turn:1',
      'catalog:1:0',
      'model:1:0',
      'checkpoint:1',
    ]);
  });

  test('only finishes a turn whose checkpoint was recorded before the drive ended', async () => {
    const { agent, session, runtime, hooks, readState } = await setup({
      responses: [await readFixture({ name: 'gateway-text.sse.txt' })],
    });
    /*
     * The first drive ends after recording the turn's checkpoint, before
     * finishing the turn, as if its process had crashed there.
     */
    hooks.wrapContext = context => ({ ...context, finishTurn: async () => {} });
    await (
      await agent.stream({ prompt: 'Reply READY', session })
    ).consumeStream();
    hooks.wrapContext = undefined;

    expect(readState().turns).toMatchObject([
      { ended: false, checkpoint: { finishReason: { unified: 'stop' } } },
    ]);

    const reading = await agent.readStream({ session });
    await agent.drive({ session });

    expect(runtime.requests).toHaveLength(1);
    expect(await reading.text).toBe('READY');
    expect(await reading.finishReason).toBe('stop');
    expect(readState().turns).toMatchObject([{ ended: true }]);
  });

  test('fails the drive when a replayed model request differs from the recorded one', async () => {
    const { agent, session, runtime, hooks } =
      await setupStoppedAfterHostTool();
    /*
     * The second drive sees a recorded digest for the first model request
     * that differs from the request it rebuilds, as if the recorded
     * conversation had diverged.
     */
    hooks.wrapContext = context => ({
      ...context,
      log: {
        ...context.log,
        getEffects: effectsOptions =>
          context.log.getEffects(effectsOptions).map(attempt =>
            attempt.start.data.key === 'model:0:0'
              ? {
                  ...attempt,
                  start: {
                    ...attempt.start,
                    data: {
                      ...attempt.start.data,
                      input: { digest: 'tampered', model: 'spacexai/grok-4.7' },
                    },
                  },
                }
              : attempt,
          ),
      },
    });
    await expect(agent.drive({ session })).rejects.toThrow(
      'replayed with a different request',
    );
    expect(runtime.requests).toHaveLength(1);
  });

  test('rejects a host tool that collides with a built-in tool of the same name', async () => {
    await expect(
      setup({
        tools: {
          read_file: tool({
            description: 'Reads a file from the host.',
            inputSchema: z.object({ path: z.string() }),
            execute: async () => ({ text: 'FIRST LINE from the host' }),
          }),
        },
      }),
    ).rejects.toThrow(
      "HarnessAgent: tool 'read_file' has the name of a built-in tool of harness 'fx'; rename it.",
    );
  });

  test('rethrows a rejected finishStep() call', async () => {
    const { agent, session, runtime, hooks, readState } = await setup({
      tools: { bash: bashTool(() => ({ stdout: 'LIBFX_FIXTURE' })) },
      responses: [
        await readFixture({ name: 'gateway-host-tool-call.sse.txt' }),
      ],
    });
    hooks.wrapContext = context => ({
      ...context,
      finishStep: async () => {
        throw new Error('finishStep failed');
      },
    });

    await expect(
      agent.generate({ prompt: 'Run printf LIBFX_FIXTURE', session }),
    ).rejects.toThrow('finishStep failed');
    expect(runtime.requests).toHaveLength(1);
    expect(readState().turns.map(turn => turn.checkpoint)).toEqual([undefined]);
  });

  describe('tool approvals', () => {
    const parisCall = 'call-fbf0a350-5238-497e-97d2-fd4330a9d913-0';
    const tokyoCall = 'call-fbf0a350-5238-497e-97d2-fd4330a9d913-1';

    /**
     * Creates a session with the host tool `weather`, which requires a
     * user's approval, and a model that calls it twice in its first
     * response and answers with text in its second.
     */
    async function setupApprovals() {
      const weather = vi.fn(
        async ({ city }: { city: string }) => `${city}: sunny`,
      );
      const test = await setup({
        tools: {
          weather: tool({
            inputSchema: z.object({ city: z.string() }),
            execute: weather,
          }),
        },
        toolApproval: { weather: 'user-approval' },
        responses: [
          await readFixture({ name: 'gateway-reasoning-tool-calls.sse.txt' }),
          await readFixture({ name: 'gateway-text.sse.txt' }),
        ],
      });
      return { ...test, weather };
    }

    /**
     * Returns the approval IDs of a result's approval requests, by tool
     * call ID.
     */
    function getApprovalIds(
      content: ReadonlyArray<{
        type: string;
        approvalId?: string;
        toolCall?: { toolCallId: string };
      }>,
    ): Record<string, string> {
      const ids = Object.create(null) as Record<string, string>;
      for (const part of content) {
        if (
          part.type !== 'tool-approval-request' ||
          part.approvalId == null ||
          part.toolCall == null
        ) {
          continue;
        }
        ids[part.toolCall.toolCallId] = part.approvalId;
      }
      return ids;
    }

    test('requests approval for every call of a step and resumes the turn after the responses', async () => {
      const { agent, session, runtime, readState, weather } =
        await setupApprovals();

      const first = await agent.generate({ prompt: 'Weather?', session });

      expect(first.finishReason).toBe('tool-calls');
      const ids = getApprovalIds(first.content);
      expect(Object.keys(ids)).toEqual([parisCall, tokyoCall]);
      expect(runtime.requests).toHaveLength(1);
      expect(weather).not.toHaveBeenCalled();
      expect(readState().turns.at(-1)?.ended).toBe(false);

      const second = await agent.stream({
        session,
        messages: [
          {
            role: 'tool',
            content: [
              {
                type: 'tool-approval-response',
                approvalId: ids[parisCall],
                approved: true,
              },
              {
                type: 'tool-approval-response',
                approvalId: ids[tokyoCall],
                approved: false,
                reason: 'Not now',
              },
            ],
          },
        ],
      });

      expect(await second.finishReason).toBe('stop');
      expect(weather).toHaveBeenCalledTimes(1);
      expect(weather.mock.calls[0][0]).toEqual({ city: 'Paris' });
      expect(runtime.requests).toHaveLength(2);
      expect(runtime.requests[1].body).toContain('Paris: sunny');
      expect(runtime.requests[1].body).toContain(
        'The tool call was denied: Not now',
      );
      expect(readState().turns.at(-1)?.ended).toBe(true);
    });

    test('finishes a turn that waits for approval as cancelled', async () => {
      const { agent, session, runtime, log, weather } = await setupApprovals();
      await agent.generate({ prompt: 'Weather?', session });

      await agent.cancel({ session });
      await agent.drive({ session });

      expect(log().getLatestTurn()?.finish?.data.finishReason).toEqual({
        unified: 'cancelled',
        raw: undefined,
      });
      expect(runtime.requests).toHaveLength(1);
      expect(weather).not.toHaveBeenCalled();
    });
  });

  test('merges several queued prompts into a single prompt and turn', async () => {
    const firstModelStarted = new DelayedPromise<void>();
    const releaseFirstModel = new DelayedPromise<void>();
    const textFixture = await readFixture({ name: 'gateway-text.sse.txt' });
    const { agent, session, runtime, readState, log } = await setup({
      responses: [
        async () => {
          firstModelStarted.resolve();
          await releaseFirstModel.promise;
          return new Response(textFixture, {
            status: 200,
            headers: { 'content-type': 'text/event-stream' },
          });
        },
        textFixture,
      ],
    });

    const first = await agent.stream({ prompt: 'turn one', session });
    await firstModelStarted.promise;

    const second = await agent.stream({ prompt: 'queued A', session });
    const third = await agent.stream({ prompt: 'queued B', session });
    releaseFirstModel.resolve();

    expect((await first.steps).length).toBe(2);
    expect(await second.finishReason).toBe('stop');
    expect(await third.finishReason).toBe('stop');

    const state = readState();
    expect(state.prompts).toHaveLength(3);
    expect(state.pendingPrompts).toEqual([]);
    expect(state.turns).toHaveLength(2);
    expect(state.turns[1].prompts.map(prompt => prompt.id)).toEqual([
      state.prompts[1].id,
      state.prompts[2].id,
    ]);
    expect(
      log().getEffect({ key: 'turn:1' })?.start.data.deliveredSubmissionIds,
    ).toEqual([state.prompts[1].id, state.prompts[2].id]);
    expect(runtime.requests).toHaveLength(2);
    expect(runtime.requests[1].body).toContain('queued A\\n\\nqueued B');
  });

  describe('steering', () => {
    test('toFxSteeringInput converts text messages and rejects non-text, empty, or oversized content', () => {
      expect(
        toFxSteeringInput({
          messages: [
            { role: 'user', content: 'first steer' },
            { role: 'user', content: [{ type: 'text', text: 'second steer' }] },
          ],
        }),
      ).toBe('first steer\n\nsecond steer');

      expect(() =>
        toFxSteeringInput({
          messages: [
            {
              role: 'user',
              content: [
                { type: 'text', text: 'look' },
                {
                  type: 'image',
                  image: new Uint8Array([137, 80, 78, 71]),
                  mediaType: 'image/png',
                },
              ],
            },
          ],
        }),
      ).toThrow(HarnessCapabilityUnsupportedError);

      expect(() =>
        toFxSteeringInput({
          messages: [{ role: 'user', content: '' }],
        }),
      ).toThrow(HarnessCapabilityUnsupportedError);

      expect(() =>
        toFxSteeringInput({
          messages: [{ role: 'user', content: 'a'.repeat(64 * 1024 + 1) }],
        }),
      ).toThrow(HarnessCapabilityUnsupportedError);
    });

    test('injects a mid-turn steer after a tool step and records it in model:0:1 deliveredSubmissionIds', async () => {
      const toolStarted = new DelayedPromise<void>();
      const releaseTool = new DelayedPromise<void>();
      const { agent, session, runtime, log } = await setup({
        tools: {
          bash: tool({
            description: 'Runs a shell command.',
            inputSchema: z.object({ command: z.string() }),
            execute: async () => {
              toolStarted.resolve();
              await releaseTool.promise;
              return { stdout: 'LIBFX_FIXTURE' };
            },
          }),
        },
        responses: [
          await readFixture({ name: 'gateway-host-tool-call.sse.txt' }),
          await readFixture({ name: 'gateway-text.sse.txt' }),
        ],
      });

      const stream = await agent.stream({ prompt: 'run bash', session });
      await toolStarted.promise;

      const { submissionId } = await agent.steer({
        session,
        prompt: 'summarize briefly',
      });
      releaseTool.resolve();

      expect(await stream.finishReason).toBe('stop');
      expect(runtime.requests).toHaveLength(2);
      expect(runtime.requests[1].body).toContain('summarize briefly');
      expect(
        log().getEffect({ key: 'model:0:1' })?.start.data
          .deliveredSubmissionIds,
      ).toEqual([submissionId]);
    });

    test('reproduces identical model:0:1 digest on live crash/resume replay and replayTurnOffline', async () => {
      const toolStarted = new DelayedPromise<void>();
      const releaseTool = new DelayedPromise<void>();
      const stopBeforeCheckpoint = new AbortController();
      const { agent, session, runtime, hooks, log } = await setup({
        tools: {
          bash: tool({
            description: 'Runs a shell command.',
            inputSchema: z.object({ command: z.string() }),
            execute: async () => {
              toolStarted.resolve();
              await releaseTool.promise;
              return { stdout: 'LIBFX_FIXTURE' };
            },
          }),
        },
        responses: [
          await readFixture({ name: 'gateway-host-tool-call.sse.txt' }),
          await readFixture({ name: 'gateway-text.sse.txt' }),
          await readFixture({ name: 'gateway-text.sse.txt' }),
        ],
      });

      hooks.wrapContext = context => {
        const stopped = withStop({
          context,
          stopAbortSignal: stopBeforeCheckpoint.signal,
        });
        return {
          ...stopped,
          effect: async options => {
            if (options.key === 'checkpoint:0') {
              stopBeforeCheckpoint.abort();
              return { type: 'interrupted', retryable: true } as const;
            }
            return stopped.effect(options);
          },
        };
      };

      const first = await agent.stream({ prompt: 'run bash', session });
      await toolStarted.promise;

      const { submissionId } = await agent.steer({
        session,
        prompt: 'focus on exit status',
      });
      releaseTool.resolve();
      await first.consumeStream();

      expect(
        log().getEffect({ key: 'model:0:1' })?.start.data
          .deliveredSubmissionIds,
      ).toEqual([submissionId]);
      expect(log().getEffect({ key: 'checkpoint:0' })).toBeUndefined();
      expect(runtime.requests).toHaveLength(2);

      hooks.wrapContext = undefined;
      await agent.drive({ session });

      expect(log().getLatestTurn()?.finish).toBeDefined();
      expect(
        log().getEffect({ key: 'checkpoint:0' })?.end?.data.output.type,
      ).toBe('result');
      expect(runtime.requests).toHaveLength(2);

      const secondStop = new AbortController();
      const toolStartedTwo = new DelayedPromise<void>();
      const releaseToolTwo = new DelayedPromise<void>();
      const offlineCase = await setup({
        tools: {
          bash: tool({
            description: 'Runs a shell command.',
            inputSchema: z.object({ command: z.string() }),
            execute: async () => {
              toolStartedTwo.resolve();
              await releaseToolTwo.promise;
              return { stdout: 'LIBFX_FIXTURE' };
            },
          }),
        },
        responses: [
          await readFixture({ name: 'gateway-host-tool-call.sse.txt' }),
          await readFixture({ name: 'gateway-text.sse.txt' }),
          await readFixture({ name: 'gateway-text.sse.txt' }),
        ],
      });

      offlineCase.hooks.wrapContext = context => {
        const stopped = withStop({
          context,
          stopAbortSignal: secondStop.signal,
        });
        return {
          ...stopped,
          effect: async options => {
            if (options.key === 'checkpoint:0') {
              secondStop.abort();
              return { type: 'interrupted', retryable: true } as const;
            }
            return stopped.effect(options);
          },
        };
      };

      const turnZero = await offlineCase.agent.stream({
        prompt: 'run bash',
        session: offlineCase.session,
      });
      await toolStartedTwo.promise;
      await offlineCase.agent.steer({
        session: offlineCase.session,
        prompt: 'offline replay steer',
      });
      releaseToolTwo.resolve();
      await turnZero.consumeStream();

      offlineCase.hooks.wrapContext = undefined;
      await offlineCase.agent.cancel({ session: offlineCase.session });
      await offlineCase.agent.drive({ session: offlineCase.session });
      expect(
        offlineCase.log().getEffect({ key: 'checkpoint:0' }),
      ).toBeUndefined();

      const turnOne = await offlineCase.agent.stream({
        prompt: 'next turn',
        session: offlineCase.session,
      });
      expect(await turnOne.finishReason).toBe('stop');
      expect(offlineCase.runtime.requests).toHaveLength(3);
      expect(offlineCase.runtime.requests[2].body).toContain(
        'offline replay steer',
      );
    });

    test('delivers a steer submitted while awaiting host tool approval after approval resolves', async () => {
      const parisCall = 'call-fbf0a350-5238-497e-97d2-fd4330a9d913-0';
      const tokyoCall = 'call-fbf0a350-5238-497e-97d2-fd4330a9d913-1';
      const weather = vi.fn(
        async ({ city }: { city: string }) => `${city}: sunny`,
      );
      const { agent, session, runtime, log } = await setup({
        tools: {
          weather: tool({
            description: 'Returns the weather in a city.',
            inputSchema: z.object({ city: z.string() }),
            execute: weather,
          }),
        },
        toolApproval: { weather: 'user-approval' },
        responses: [
          await readFixture({ name: 'gateway-reasoning-tool-calls.sse.txt' }),
          await readFixture({ name: 'gateway-text.sse.txt' }),
        ],
      });

      const first = await agent.generate({ prompt: 'Weather?', session });
      expect(first.finishReason).toBe('tool-calls');
      const approvalIds = new Map(
        first.content
          .filter(part => part.type === 'tool-approval-request')
          .map(part => [part.toolCall.toolCallId, part.approvalId]),
      );

      const { submissionId } = await agent.steer({
        session,
        prompt: 'answer in celsius',
      });

      const second = await agent.stream({
        session,
        messages: [
          {
            role: 'tool',
            content: [
              {
                type: 'tool-approval-response',
                approvalId: approvalIds.get(parisCall)!,
                approved: true,
              },
              {
                type: 'tool-approval-response',
                approvalId: approvalIds.get(tokyoCall)!,
                approved: true,
              },
            ],
          },
        ],
      });

      expect(await second.finishReason).toBe('stop');
      expect(runtime.requests).toHaveLength(2);
      expect(runtime.requests[1].body).toContain('answer in celsius');
      expect(
        log().getEffect({ key: 'model:0:1' })?.start.data
          .deliveredSubmissionIds,
      ).toEqual([submissionId]);
    });

    test('rejects a non-text mid-turn steer with HarnessCapabilityUnsupportedError', async () => {
      const toolStarted = new DelayedPromise<void>();
      const releaseTool = new DelayedPromise<void>();
      const { agent, session } = await setup({
        tools: {
          bash: tool({
            description: 'Runs a shell command.',
            inputSchema: z.object({ command: z.string() }),
            execute: async () => {
              toolStarted.resolve();
              await releaseTool.promise;
              return { stdout: 'LIBFX_FIXTURE' };
            },
          }),
        },
        responses: [
          await readFixture({ name: 'gateway-host-tool-call.sse.txt' }),
          await readFixture({ name: 'gateway-text.sse.txt' }),
        ],
      });

      const stream = await agent.stream({ prompt: 'run bash', session });
      await toolStarted.promise;

      await agent.steer({
        session,
        prompt: [
          {
            role: 'user',
            content: [
              { type: 'text', text: 'check image' },
              {
                type: 'image',
                image: new Uint8Array([137, 80, 78, 71]),
                mediaType: 'image/png',
              },
            ],
          },
        ],
      });
      releaseTool.resolve();

      const errors = await readErrors(stream);
      expect(errors.length).toBeGreaterThanOrEqual(1);
      expect(
        errors.every(error =>
          String((error as { message?: string })?.message ?? error).includes(
            'steering messages support text content only',
          ),
        ),
      ).toBe(true);
    });

    test('starts the next turn from an undelivered steer using the previous turn settings', async () => {
      const firstModelStarted = new DelayedPromise<void>();
      const releaseFirstModel = new DelayedPromise<void>();
      const textFixture = await readFixture({ name: 'gateway-text.sse.txt' });
      const { agent, session, runtime, hooks, readState, log } = await setup({
        responses: [
          async () => {
            firstModelStarted.resolve();
            await releaseFirstModel.promise;
            return new Response(textFixture, {
              status: 200,
              headers: { 'content-type': 'text/event-stream' },
            });
          },
          textFixture,
        ],
      });
      const addModel = <
        T extends { data: { type: string; settings?: HarnessV2TurnSettings } },
      >(
        submission: T,
      ): T =>
        submission.data.type === 'prompt'
          ? {
              ...submission,
              data: {
                ...submission.data,
                settings: {
                  ...submission.data.settings!,
                  model: 'anthropic/claude-haiku-4.5',
                },
              },
            }
          : submission;
      hooks.wrapContext = context => ({
        ...context,
        log: {
          ...context.log,
          getSubmissions: () => context.log.getSubmissions().map(addModel),
          getUndeliveredSubmissions: () =>
            context.log.getUndeliveredSubmissions().map(addModel),
          getTurns: () =>
            context.log.getTurns().map(turn => ({
              ...turn,
              submissions: turn.submissions.map(addModel),
            })),
        },
      });

      const first = await agent.stream({
        prompt: 'single step turn',
        session,
      });
      await firstModelStarted.promise;

      const { submissionId } = await agent.steer({
        session,
        prompt: 'follow up as next turn',
      });
      releaseFirstModel.resolve();

      expect((await first.steps).length).toBe(2);
      const state = readState();
      expect(state.turns).toHaveLength(2);
      expect(state.turns[1].prompts).toEqual([
        expect.objectContaining({
          id: submissionId,
          settings: expect.objectContaining({
            model: 'anthropic/claude-haiku-4.5',
          }),
        }),
      ]);
      expect(
        log().getEffect({ key: 'turn:1' })?.start.data.deliveredSubmissionIds,
      ).toEqual([submissionId]);
      expect(runtime.requests).toHaveLength(2);
      expect(runtime.requests[1].body).toContain('follow up as next turn');
      expect(runtime.requests[1].headers.get('ai-language-model-id')).toBe(
        'anthropic/claude-haiku-4.5',
      );
    });
  });

  describe('structured output', () => {
    test('injects responseFormat into AI Gateway model request bodies and parses output', async () => {
      const sseBody = [
        'data: {"type":"stream-start","warnings":[]}',
        'data: {"type":"text-start","id":"text-1"}',
        'data: {"type":"text-delta","id":"text-1","delta":"{\\"name\\":\\"Lasagna\\",\\"servings\\":6}"}',
        'data: {"type":"text-end","id":"text-1"}',
        'data: {"type":"finish","finishReason":{"unified":"stop","raw":"stop"},"usage":{"inputTokens":{"total":10,"noCache":10,"cacheRead":0,"cacheWrite":0},"outputTokens":{"total":5,"text":5,"reasoning":0}}}',
        '',
      ].join('\n\n');

      const recipeSchema = {
        type: 'object' as const,
        properties: {
          name: { type: 'string' as const },
          servings: { type: 'number' as const },
        },
        required: ['name', 'servings'],
        additionalProperties: false,
      };
      const { agent, session, runtime } = await setup({
        output: {
          name: 'recipe',
          responseFormat: Promise.resolve({
            type: 'json' as const,
            name: 'recipe',
            description: 'A recipe object',
            schema: recipeSchema,
          }),
          parseCompleteOutput: async ({ text }) => JSON.parse(text),
          parsePartialOutput: async () => undefined,
          createElementStreamTransform: () => undefined,
        },
        responses: [sseBody],
      });

      const result = await agent.generate({
        prompt: 'Give me a lasagna recipe.',
        session,
      });

      expect(result.output).toEqual({ name: 'Lasagna', servings: 6 });
      expect(runtime.requests).toHaveLength(1);
      const sentBody = JSON.parse(runtime.requests[0].body);
      expect(sentBody.responseFormat).toMatchObject({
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
      });
    });
  });

  describe('mid-stream SSE error retries', () => {
    test('retries transient SSE error parts via the engine without emitting error stream parts on recovery', async () => {
      const failingSse = [
        'data: {"type":"stream-start","warnings":[]}',
        'data: {"type":"text-start","id":"text-1"}',
        'data: {"type":"text-delta","id":"text-1","delta":"partial text"}',
        'data: {"type":"error","error":"Internal error during token generation"}',
        'data: {"type":"finish","finishReason":{"unified":"error","raw":"error"},"usage":{"inputTokens":{"total":10,"noCache":10,"cacheRead":0,"cacheWrite":0},"outputTokens":{"total":2,"text":2,"reasoning":0}}}',
        '',
      ].join('\n\n');
      const recoveredSse = [
        'data: {"type":"stream-start","warnings":[]}',
        'data: {"type":"text-start","id":"text-2"}',
        'data: {"type":"text-delta","id":"text-2","delta":"Recovered answer."}',
        'data: {"type":"text-end","id":"text-2"}',
        'data: {"type":"finish","finishReason":{"unified":"stop","raw":"stop"},"usage":{"inputTokens":{"total":10,"noCache":10,"cacheRead":0,"cacheWrite":0},"outputTokens":{"total":4,"text":4,"reasoning":0}}}',
        '',
      ].join('\n\n');

      const { agent, session, runtime } = await setup({
        responses: [failingSse, recoveredSse],
      });

      const streamResult = await agent.stream({
        prompt: 'hello',
        session,
      });
      const parts: Array<{ type: string }> = [];
      for await (const part of streamResult.fullStream) {
        parts.push({ type: part.type });
      }

      expect(runtime.requests).toHaveLength(2);
      expect(parts.some(part => part.type === 'error')).toBe(false);
      expect(await streamResult.text).toBe('Recovered answer.');
    });

    test('maps reasoning through the shared helper and forwards compatibility warnings', async () => {
      const catalog = JSON.stringify({
        object: 'list',
        data: [
          {
            id: 'anthropic/claude-sonnet-4.6',
            type: 'language',
            tags: ['reasoning'],
            reasoning_options: [
              {
                type: 'effort',
                values: ['none', 'low', 'medium', 'high', 'max'],
              },
            ],
          },
        ],
      });
      const { agent, session } = await setup({
        model: 'anthropic/claude-sonnet-4.6',
        reasoning: 'xhigh',
        catalog,
        responses: [await readFixture({ name: 'gateway-text.sse.txt' })],
      });

      const result = await agent.generate({ prompt: 'hello', session });
      expect(result.warnings).toEqual([
        {
          type: 'compatibility',
          feature: 'reasoning',
          details:
            'reasoning "xhigh" is not directly supported by this harness. mapped to effort "high".',
        },
      ]);
    });
  });

  describe('providerOptions', () => {
    test('merges providerOptions into the AI Gateway /ai/language-model request body', async () => {
      const { agent, session, runtime } = await setup({
        model: 'anthropic/claude-sonnet-4.6',
        providerOptions: {
          gateway: { order: ['anthropic', 'bedrock'] },
          anthropic: { sendReasoning: false },
        },
        responses: [await readFixture({ name: 'gateway-text.sse.txt' })],
      });

      const result = await agent.generate({ prompt: 'hello', session });
      expect(result.text.length).toBeGreaterThan(0);

      const modelRequest = runtime.requests.find(r =>
        r.url.endsWith('/ai/language-model'),
      );
      expect(modelRequest).toBeDefined();
      const parsedBody = JSON.parse(modelRequest!.body) as {
        providerOptions?: Record<string, unknown>;
      };
      expect(parsedBody.providerOptions).toMatchObject({
        gateway: { order: ['anthropic', 'bedrock'] },
        anthropic: { sendReasoning: false },
      });
    });

    test('rejects providerOptions when using non-gateway subscription login', async () => {
      const sandboxSession = await createJustBashNetworkSandboxSession({
        sandboxId: 'sandbox-codex-login',
      });
      const codexRuntime = {
        provider: 'codex' as const,
        credentials: async () => ({
          accessToken: 'token',
          accountId: 'acct-1',
        }),
        fetch: async () => new Response('', { status: 200 }),
      };
      const harness: HarnessV2<typeof FX_BUILTIN_TOOLS> = {
        specificationVersion: 'harness-v2',
        harnessId: 'fx',
        builtinTools: FX_BUILTIN_TOOLS,
        capabilities: {
          vision: true,
          steering: true,
          structuredOutput: true,
          manualCompaction: false,
          browserRuntime: true,
          builtinToolFiltering: true,
          providerOptions: true,
        },
        async drive({ sessionId, context }) {
          await new FxDrive({
            sessionId,
            context,
            runtime: codexRuntime,
          }).run();
        },
      };
      const agent = new HarnessAgent({
        harness,
        providerOptions: { gateway: { order: ['anthropic'] } },
        getSandboxSession: async () => sandboxSession,
      });
      const session = await agent.createSession({ sandboxSession });

      await expect(
        agent.generate({ prompt: 'hello', session }),
      ).rejects.toThrow(
        "fx harness: `providerOptions` is only supported with AI Gateway authentication, not 'codex' login.",
      );
    });
  });
});
