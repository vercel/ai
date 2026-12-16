import { HarnessAgent } from '@ai-sdk/harness/agent';
import type { LanguageModelV4StreamPart } from '@ai-sdk/provider';
import { justBashSandbox } from '@ai-sdk/sandbox-just-bash';
import { experimental_createSandbox, tool } from 'ai';
import { describe, expect, it } from 'vitest';
import { z } from 'zod/v4';
import { createAiSdk, type AiSdkBuiltinToolDefinition } from './ai-sdk-harness';
import {
  isRejectedRecordedToolCall,
  type RecordedAiSdkToolCall,
} from './ai-sdk-log-state';
import { createAiSdkBuiltinTools } from './builtin-tools';
import {
  createTestMcpServer,
  installTestDefaultProvider,
  textStreamParts,
  toolCallStreamParts,
} from './test-helpers';

/**
 * One part of a model prompt as received by the mock model provider.
 */
type PromptPart = {
  readonly type: string;
  readonly toolCallId?: string;
  readonly toolName?: string;
  readonly output?: { readonly type?: string; readonly value?: unknown };
};

/**
 * Returns the `tool-result` parts a mock model received for `toolCallId`.
 */
function toolResultsForCall(options: {
  /**
   * Prompt messages received by the mock model.
   */
  prompt: ReadonlyArray<{ readonly role: string; readonly content: unknown }>;

  /**
   * Tool call identifier to collect results for.
   */
  toolCallId: string;
}): PromptPart[] {
  const results: PromptPart[] = [];
  const { prompt, toolCallId } = options;
  for (const message of prompt) {
    if (message.role !== 'tool' || !Array.isArray(message.content)) {
      continue;
    }
    for (const part of message.content as PromptPart[]) {
      if (part.type === 'tool-result' && part.toolCallId === toolCallId) {
        results.push(part);
      }
    }
  }
  return results;
}

/**
 * Returns the `type` discriminator of a tool result output, or `'unknown'`
 * when the result carries no object output.
 */
function toolResultOutputType(result: { readonly output: unknown }): string {
  const { output } = result;
  if (output == null || typeof output !== 'object' || !('type' in output)) {
    return 'unknown';
  }
  return String(output.type);
}

/**
 * Creates a tool-call step whose calls carry raw, unparsable input, which the
 * AI SDK rejects before any tool executes.
 */
function unparsableToolCallStreamParts(options: {
  calls: ReadonlyArray<{
    toolCallId: string;
    toolName: string;
    input: string;
  }>;
}): LanguageModelV4StreamPart[] {
  const parts: LanguageModelV4StreamPart[] = [
    { type: 'stream-start', warnings: [] },
  ];
  for (const call of options.calls) {
    parts.push(
      {
        type: 'tool-input-start',
        id: call.toolCallId,
        toolName: call.toolName,
      },
      {
        type: 'tool-input-delta',
        id: call.toolCallId,
        delta: call.input,
      },
      { type: 'tool-input-end', id: call.toolCallId },
      {
        type: 'tool-call',
        toolCallId: call.toolCallId,
        toolName: call.toolName,
        input: call.input,
      },
    );
  }
  parts.push({
    type: 'finish',
    finishReason: { unified: 'tool-calls', raw: 'tool_calls' },
    usage: {
      inputTokens: { total: 12, noCache: 12, cacheRead: 0, cacheWrite: 0 },
      outputTokens: { total: 6, text: 6, reasoning: 0 },
    },
  });
  return parts;
}

/**
 * Creates a workspace-scoped built-in tool that records every input it
 * executes and only accepts paths inside the workspace.
 */
function createRestrictedBuiltinTool(options: {
  /**
   * Collected inputs of every execution.
   */
  executed: unknown[];

  /**
   * Optional hook awaited after an execution starts.
   */
  afterExecute?: () => Promise<void>;
}): AiSdkBuiltinToolDefinition<{ readonly path: string }, string> {
  const definition: AiSdkBuiltinToolDefinition<
    { readonly path: string },
    string
  > = {
    type: 'function',
    description: 'Delete a file inside the workspace.',
    inputSchema: z.object({
      path: z.string().regex(/^[a-z0-9][a-z0-9/._-]*$/),
    }),
    execute: async input => {
      options.executed.push(input);
      await options.afterExecute?.();
      return `deleted ${input.path}`;
    },
  };
  return definition;
}

describe('rejected tool calls', () => {
  it('keeps recorded calls that carry no validation failure dispatchable', () => {
    /*
     * Steps recorded before the `invalid` field existed must keep replaying as
     * they did: only an explicit rejection marker suppresses dispatch.
     */
    const legacyCall: RecordedAiSdkToolCall = {
      toolCallId: 'call-legacy',
      toolName: 'readFile',
      input: { path: 'notes.txt' },
    };

    expect(isRejectedRecordedToolCall(legacyCall)).toBe(false);
    expect(isRejectedRecordedToolCall({ ...legacyCall, invalid: false })).toBe(
      false,
    );
    expect(
      isRejectedRecordedToolCall({
        ...legacyCall,
        invalid: true,
        errorMessage: 'Invalid input for tool readFile',
      }),
    ).toBe(true);
  });

  it('does not execute a built-in tool call whose input fails its input schema', async () => {
    const executed: unknown[] = [];
    const { calls, restore } = installTestDefaultProvider({
      steps: [
        toolCallStreamParts({
          calls: [
            {
              toolCallId: 'call-bad-builtin',
              toolName: 'deletePath',
              input: { path: '../secrets.txt' },
            },
          ],
        }),
        textStreamParts({ text: 'The deletion was refused.' }),
      ],
    });

    const sandbox = await experimental_createSandbox({
      provider: justBashSandbox,
    });
    try {
      const agent = new HarnessAgent({
        harness: createAiSdk({
          tools: {
            deletePath: createRestrictedBuiltinTool({ executed }),
          },
        }),
        getSandboxSession: async () => sandbox,
      });

      const session = await agent.createSession({ sandbox });
      const result = await agent.generate({
        session,
        prompt: 'Delete ../secrets.txt',
      });

      expect(result.text).toBe('The deletion was refused.');
      expect(executed).toEqual([]);

      /*
       * The validation error is the only result for the call, so the next step
       * receives exactly one tool result for it.
       */
      const results = toolResultsForCall({
        prompt: calls[1]?.options.prompt ?? [],
        toolCallId: 'call-bad-builtin',
      });
      expect(results).toHaveLength(1);
      expect(results[0]?.output?.type).toBe('error-text');
      expect(String(results[0]?.output?.value)).toContain('Invalid input');
    } finally {
      restore();
      await sandbox.delete();
    }
  });

  it('does not execute readFile or writeFile for tool calls the AI SDK rejects', async () => {
    const executed: string[] = [];
    const builtinTools = createAiSdkBuiltinTools();
    const readFileExecute = builtinTools.readFile.execute!;
    const writeFileExecute = builtinTools.writeFile.execute!;

    const { calls, restore } = installTestDefaultProvider({
      steps: [
        unparsableToolCallStreamParts({
          calls: [
            {
              toolCallId: 'call-bad-read',
              toolName: 'readFile',
              input: '{"path":',
            },
            {
              toolCallId: 'call-bad-write',
              toolName: 'writeFile',
              input: '{"path":"notes.txt","content":',
            },
          ],
        }),
        textStreamParts({ text: 'Both calls were refused.' }),
      ],
    });

    const sandbox = await experimental_createSandbox({
      provider: justBashSandbox,
    });
    try {
      const agent = new HarnessAgent({
        harness: createAiSdk({
          tools: {
            readFile: {
              ...builtinTools.readFile,
              execute: (async (...args: Parameters<typeof readFileExecute>) => {
                executed.push('readFile');
                return readFileExecute(...args);
              }) as typeof readFileExecute,
            },
            writeFile: {
              ...builtinTools.writeFile,
              execute: (async (
                ...args: Parameters<typeof writeFileExecute>
              ) => {
                executed.push('writeFile');
                return writeFileExecute(...args);
              }) as typeof writeFileExecute,
            },
          },
        }),
        getSandboxSession: async () => sandbox,
      });

      const session = await agent.createSession({ sandbox });
      const result = await agent.generate({
        session,
        prompt: 'Read notes.txt and then overwrite it',
      });

      expect(result.text).toBe('Both calls were refused.');
      expect(executed).toEqual([]);
      for (const toolCallId of ['call-bad-read', 'call-bad-write']) {
        const results = toolResultsForCall({
          prompt: calls[1]?.options.prompt ?? [],
          toolCallId,
        });
        expect(results).toHaveLength(1);
        expect(results[0]?.output?.type).toBe('error-text');
      }
    } finally {
      restore();
      await sandbox.delete();
    }
  });

  it('executes a built-in tool call whose input satisfies its input schema', async () => {
    const executed: unknown[] = [];
    const { calls, restore } = installTestDefaultProvider({
      steps: [
        toolCallStreamParts({
          calls: [
            {
              toolCallId: 'call-good-builtin',
              toolName: 'deletePath',
              input: { path: 'notes/draft.txt' },
            },
          ],
        }),
        textStreamParts({ text: 'The file was deleted.' }),
      ],
    });

    const sandbox = await experimental_createSandbox({
      provider: justBashSandbox,
    });
    try {
      const agent = new HarnessAgent({
        harness: createAiSdk({
          tools: {
            deletePath: createRestrictedBuiltinTool({ executed }),
          },
        }),
        getSandboxSession: async () => sandbox,
      });

      const session = await agent.createSession({ sandbox });
      const result = await agent.generate({
        session,
        prompt: 'Delete notes/draft.txt',
      });

      expect(result.text).toBe('The file was deleted.');
      expect(executed).toEqual([{ path: 'notes/draft.txt' }]);

      const results = toolResultsForCall({
        prompt: calls[1]?.options.prompt ?? [],
        toolCallId: 'call-good-builtin',
      });
      expect(results).toHaveLength(1);
      expect(results[0]?.output?.type).toBe('json');
    } finally {
      restore();
      await sandbox.delete();
    }
  });

  it('does not dispatch host tool calls the AI SDK rejects', async () => {
    const executed: unknown[] = [];
    const { calls, restore } = installTestDefaultProvider({
      steps: [
        unparsableToolCallStreamParts({
          calls: [
            {
              toolCallId: 'call-bad-host',
              toolName: 'lookup',
              input: '{"key":',
            },
          ],
        }),
        textStreamParts({ text: 'The lookup was refused.' }),
      ],
    });

    const sandbox = await experimental_createSandbox({
      provider: justBashSandbox,
    });
    try {
      const agent = new HarnessAgent({
        harness: createAiSdk(),
        tools: {
          lookup: tool({
            description: 'Look up a value by key.',
            inputSchema: z.object({ key: z.string() }),
            execute: async input => {
              executed.push(input);
              return `value:${input.key}`;
            },
          }),
        },
        getSandboxSession: async () => sandbox,
      });

      const session = await agent.createSession({ sandbox });
      const result = await agent.generate({
        session,
        prompt: 'Look up the secret',
      });

      expect(result.text).toBe('The lookup was refused.');
      expect(executed).toEqual([]);

      const results = toolResultsForCall({
        prompt: calls[1]?.options.prompt ?? [],
        toolCallId: 'call-bad-host',
      });
      expect(results).toHaveLength(1);
      expect(results[0]?.output?.type).toBe('error-text');
    } finally {
      restore();
      await sandbox.delete();
    }
  });

  it('does not dispatch MCP tool calls the AI SDK rejects', async () => {
    const mcpServer = await createTestMcpServer({
      tools: [
        {
          name: 'echo',
          description: 'Echoes a message.',
          inputSchema: {
            type: 'object',
            properties: { text: { type: 'string' } },
            required: ['text'],
          },
          handler: args => ({
            content: [{ type: 'text', text: `echoed:${String(args.text)}` }],
          }),
        },
      ],
    });

    const { calls, restore } = installTestDefaultProvider({
      steps: [
        unparsableToolCallStreamParts({
          calls: [
            {
              toolCallId: 'call-bad-mcp',
              toolName: 'mcp__demo__echo',
              input: '{"text":',
            },
          ],
        }),
        textStreamParts({ text: 'The echo was refused.' }),
      ],
    });

    const sandbox = await experimental_createSandbox({
      provider: justBashSandbox,
    });
    try {
      const agent = new HarnessAgent({
        harness: createAiSdk(),
        mcpServers: { demo: { url: mcpServer.url } },
        getSandboxSession: async () => sandbox,
      });

      const session = await agent.createSession({ sandbox });
      const result = await agent.generate({ session, prompt: 'Echo hello' });

      expect(result.text).toBe('The echo was refused.');
      expect(mcpServer.callCount()).toBe(0);

      const results = toolResultsForCall({
        prompt: calls[1]?.options.prompt ?? [],
        toolCallId: 'call-bad-mcp',
      });
      expect(results).toHaveLength(1);
      expect(results[0]?.output?.type).toBe('error-text');
    } finally {
      restore();
      await sandbox.delete();
      await mcpServer.close();
    }
  });

  it('does not dispatch client-side built-in calls the AI SDK rejects', async () => {
    const { calls, restore } = installTestDefaultProvider({
      steps: [
        unparsableToolCallStreamParts({
          calls: [
            {
              toolCallId: 'call-bad-questions',
              toolName: 'askUserQuestions',
              input: '{"questions":',
            },
          ],
        }),
        textStreamParts({ text: 'No questions were asked.' }),
      ],
    });

    const sandbox = await experimental_createSandbox({
      provider: justBashSandbox,
    });
    try {
      const agent = new HarnessAgent({
        harness: createAiSdk({ tools: createAiSdkBuiltinTools() }),
        getSandboxSession: async () => sandbox,
      });

      const session = await agent.createSession({ sandbox });
      const result = await agent.generate({
        session,
        prompt: 'Ask me something',
      });

      expect(result.text).toBe('No questions were asked.');
      expect(result.stoppedBy).toBe('model');

      const results = toolResultsForCall({
        prompt: calls[1]?.options.prompt ?? [],
        toolCallId: 'call-bad-questions',
      });
      expect(results).toHaveLength(1);
      expect(results[0]?.output?.type).toBe('error-text');
    } finally {
      restore();
      await sandbox.delete();
    }
  });

  it('reports a rejected call to stop conditions without a model result', async () => {
    const executed: unknown[] = [];
    const observed: Array<{ toolCallIds: string[]; outputTypes: string[] }> =
      [];
    const { calls, restore } = installTestDefaultProvider({
      steps: [
        toolCallStreamParts({
          calls: [
            {
              toolCallId: 'call-bad-stop',
              toolName: 'deletePath',
              input: { path: '../secrets.txt' },
            },
          ],
        }),
        textStreamParts({ text: 'This step must not run.' }),
      ],
    });

    const sandbox = await experimental_createSandbox({
      provider: justBashSandbox,
    });
    try {
      const agent = new HarnessAgent({
        harness: createAiSdk({
          tools: {
            deletePath: createRestrictedBuiltinTool({ executed }),
          },
          stopWhen: ({ steps }) => {
            const results = steps.flatMap(step => step.toolResults ?? []);
            observed.push({
              toolCallIds: results.map(result => result.toolCallId),
              outputTypes: results.map(result => toolResultOutputType(result)),
            });
            return results.some(
              result =>
                result.toolCallId === 'call-bad-stop' &&
                toolResultOutputType(result) === 'error-text',
            );
          },
        }),
        getSandboxSession: async () => sandbox,
      });

      const session = await agent.createSession({ sandbox });
      await agent.generate({
        session,
        prompt: 'Delete ../secrets.txt',
      });

      expect(executed).toEqual([]);
      expect(observed.at(-1)).toEqual({
        toolCallIds: ['call-bad-stop'],
        outputTypes: ['error-text'],
      });
      /* The stop condition ended the turn before another model request. */
      expect(calls).toHaveLength(1);
    } finally {
      restore();
      await sandbox.delete();
    }
  });

  it('keeps skipping a rejected call when a recorded step is replayed', async () => {
    const executed: unknown[] = [];
    let pauseTurn: (() => Promise<void>) | undefined;

    const { calls, restore } = installTestDefaultProvider({
      steps: [
        toolCallStreamParts({
          calls: [
            {
              toolCallId: 'call-bad-replayed',
              toolName: 'deletePath',
              input: { path: '../secrets.txt' },
            },
            {
              toolCallId: 'call-good-replayed',
              toolName: 'countedPath',
              input: { path: 'notes/draft.txt' },
            },
          ],
        }),
        textStreamParts({ text: 'Resumed after the pause.' }),
      ],
    });

    const sandbox = await experimental_createSandbox({
      provider: justBashSandbox,
    });
    try {
      const agent = new HarnessAgent({
        harness: createAiSdk({
          tools: {
            deletePath: createRestrictedBuiltinTool({ executed }),
            countedPath: createRestrictedBuiltinTool({
              executed,
              afterExecute: async () => {
                await pauseTurn?.();
              },
            }),
          },
        }),
        getSandboxSession: async () => sandbox,
      });

      const session = await agent.createSession({ sandbox });
      pauseTurn = async () => {
        await agent.pause({ session });
      };

      const first = await agent.generate({
        session,
        prompt: 'Delete ../secrets.txt, which is not allowed',
      });
      expect(first.stoppedBy).toBe('stop-condition');

      /*
       * Continuing the paused turn replays the recorded model step: the
       * rejected call must not be dispatched a second time, and the recorded
       * valid call keeps its recorded result.
       */
      await agent.continue({ session });
      await agent.drive({ session });

      expect(executed).toEqual([{ path: 'notes/draft.txt' }]);
      expect(calls).toHaveLength(2);
      expect(
        toolResultsForCall({
          prompt: calls[1]?.options.prompt ?? [],
          toolCallId: 'call-bad-replayed',
        }),
      ).toHaveLength(1);
      expect(
        toolResultsForCall({
          prompt: calls[1]?.options.prompt ?? [],
          toolCallId: 'call-good-replayed',
        }),
      ).toHaveLength(1);
    } finally {
      restore();
      await sandbox.delete();
    }
  });
});
