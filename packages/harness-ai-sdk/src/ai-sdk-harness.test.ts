import { HarnessCapabilityUnsupportedError } from '@ai-sdk/harness';
import { HarnessAgent } from '@ai-sdk/harness/agent';
import { createJustBashNetworkSandboxSession } from '@ai-sdk/sandbox-just-bash';
import { jsonSchema } from '@ai-sdk/provider-utils';
import { isStepCount, tool, ToolLoopAgent } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { describe, expect, it, vi } from 'vitest';
import { aiSdk, createAiSdk, DEFAULT_AI_SDK_MODEL_ID } from './ai-sdk-harness';
import { createAiSdkBuiltinTools } from './builtin-tools';
import {
  installTestDefaultProvider,
  textStreamParts,
  toolCallStreamParts,
} from './test-helpers';

describe('createAiSdk', () => {
  it('exposes HarnessV2 metadata, capabilities, and enforced loadSkill tool', () => {
    expect(aiSdk.specificationVersion).toBe('harness-v2');
    expect(aiSdk.harnessId).toBe('ai-sdk');
    expect(aiSdk.capabilities).toEqual({
      vision: true,
      steering: true,
      structuredOutput: true,
      manualCompaction: false,
      browserRuntime: true,
      builtinToolFiltering: true,
      providerOptions: true,
    });
    expect(Object.keys(aiSdk.builtinTools)).toEqual(['loadSkill']);
    expect(aiSdk.builtinTools.loadSkill.type).toBe('harness-builtin');
    expect(aiSdk.builtinTools.loadSkill.canonicalTool).toMatchObject({
      kind: 'skill',
    });
  });

  it('includes configured built-in tools alongside loadSkill', () => {
    const harness = createAiSdk({
      harnessId: 'custom-ai-sdk',
      tools: createAiSdkBuiltinTools(),
    });

    expect(harness.harnessId).toBe('custom-ai-sdk');
    expect(Object.keys(harness.builtinTools).sort()).toEqual([
      'askUserQuestions',
      'bash',
      'loadSkill',
      'readFile',
      'writeFile',
    ]);
    expect(harness.builtinTools.bash.type).toBe('harness-builtin');
    expect(harness.builtinTools.bash.canonicalTool?.kind).toBe('shell');
    expect(harness.builtinTools.readFile.canonicalTool?.kind).toBe('readFile');
    expect(harness.builtinTools.writeFile.canonicalTool?.kind).toBe(
      'writeFile',
    );
  });

  it('throws if options.tools attempts to overwrite loadSkill', () => {
    expect(() =>
      createAiSdk({
        tools: {
          loadSkill: {
            type: 'function',
            inputSchema: jsonSchema<{ name: string }>({ type: 'object' }),
            execute: async () => 'nope',
          },
        },
      }),
    ).toThrow(/loadSkill/);
  });

  it('throws if a custom built-in tool sets needsApproval', () => {
    expect(() =>
      createAiSdk({
        tools: {
          danger: {
            type: 'function',
            inputSchema: jsonSchema<{ cmd: string }>({ type: 'object' }),
            needsApproval: true,
            execute: async () => 'nope',
          },
        },
      }),
    ).toThrow(/needsApproval/);

    expect(() =>
      createAiSdk({
        tools: {
          danger: {
            type: 'function',
            inputSchema: jsonSchema<{ cmd: string }>({ type: 'object' }),
            needsApproval: async () => true,
            execute: async () => 'nope',
          },
        },
      }),
    ).toThrow(/needsApproval/);

    expect(() =>
      createAiSdk({
        tools: {
          safe: {
            type: 'function',
            inputSchema: jsonSchema<{ cmd: string }>({ type: 'object' }),
            needsApproval: false,
            execute: async () => 'ok',
          },
        },
      }),
    ).not.toThrow();
  });

  it('uses defaultModel and lets HarnessAgent model override it', async () => {
    const { calls, restore } = installTestDefaultProvider({
      steps: [
        textStreamParts({ text: 'from default' }),
        textStreamParts({ text: 'from override' }),
      ],
    });

    const sandboxSession = await createJustBashNetworkSandboxSession();
    try {
      const defaultAgent = new HarnessAgent({
        harness: createAiSdk(),
        getSandboxSession: async () => sandboxSession,
      });
      const defaultSession = await defaultAgent.createSession({
        sandboxSession,
      });
      const first = await defaultAgent.generate({
        session: defaultSession,
        prompt: 'hello',
      });
      expect(first.text).toBe('from default');
      expect(calls[0]?.modelId).toBe(DEFAULT_AI_SDK_MODEL_ID);

      const overrideAgent = new HarnessAgent({
        harness: createAiSdk({
          defaultModel: 'openai/gpt-5',
        }),
        model: 'anthropic/claude-opus-4.5',
        getSandboxSession: async () => sandboxSession,
      });
      const overrideSession = await overrideAgent.createSession({
        sandboxSession,
      });
      const second = await overrideAgent.generate({
        session: overrideSession,
        prompt: 'hello again',
      });
      expect(second.text).toBe('from override');
      expect(calls[1]?.modelId).toBe('anthropic/claude-opus-4.5');
    } finally {
      restore();
      await sandboxSession.destroy();
    }
  });

  describe('with ToolLoopAgent instance', () => {
    it('derives harnessId from agent.id or defaults to ai-sdk, and allows explicit harnessId override', () => {
      const withoutId = createAiSdk({
        agent: new ToolLoopAgent({
          model: 'openai/gpt-5',
        }),
      });
      expect(withoutId.harnessId).toBe('ai-sdk');

      const withEmptyId = createAiSdk({
        agent: new ToolLoopAgent({
          id: '',
          model: 'openai/gpt-5',
        }),
      });
      expect(withEmptyId.harnessId).toBe('ai-sdk');

      const withId = createAiSdk({
        agent: new ToolLoopAgent({
          id: 'coder',
          model: 'openai/gpt-5',
        }),
      });
      expect(withId.harnessId).toBe('ai-sdk-coder');

      const withExplicitHarnessId = createAiSdk({
        agent: new ToolLoopAgent({
          id: 'coder',
          model: 'openai/gpt-5',
        }),
        harnessId: 'custom-harness-id',
      });
      expect(withExplicitHarnessId.harnessId).toBe('custom-harness-id');
    });

    it('resolves defaultModel from explicit option, agent string model slug, or DEFAULT_AI_SDK_MODEL_ID', async () => {
      const { calls, restore } = installTestDefaultProvider({
        steps: [
          textStreamParts({ text: 'from agent slug' }),
          textStreamParts({ text: 'from fallback for model object' }),
          textStreamParts({ text: 'from fallback for non-slug string' }),
          textStreamParts({ text: 'from explicit defaultModel' }),
          textStreamParts({ text: 'from HarnessAgent model override' }),
        ],
      });

      const sandboxSession = await createJustBashNetworkSandboxSession();
      try {
        const cases = [
          {
            harness: createAiSdk({
              agent: new ToolLoopAgent({ model: 'openai/gpt-5' }),
            }),
            expectedModelId: 'openai/gpt-5',
            expectedText: 'from agent slug',
          },
          {
            harness: createAiSdk({
              agent: new ToolLoopAgent({ model: new MockLanguageModelV4() }),
            }),
            expectedModelId: DEFAULT_AI_SDK_MODEL_ID,
            expectedText: 'from fallback for model object',
          },
          {
            harness: createAiSdk({
              agent: new ToolLoopAgent({
                model: 'custom:model',
              }),
            }),
            expectedModelId: DEFAULT_AI_SDK_MODEL_ID,
            expectedText: 'from fallback for non-slug string',
          },
          {
            harness: createAiSdk({
              agent: new ToolLoopAgent({ model: 'openai/gpt-5' }),
              defaultModel: 'anthropic/claude-opus-4.5',
            }),
            expectedModelId: 'anthropic/claude-opus-4.5',
            expectedText: 'from explicit defaultModel',
          },
          {
            harness: createAiSdk({
              agent: new ToolLoopAgent({ model: 'openai/gpt-5' }),
              defaultModel: 'anthropic/claude-opus-4.5',
            }),
            model: 'google/gemini-2.5-pro' as const,
            expectedModelId: 'google/gemini-2.5-pro',
            expectedText: 'from HarnessAgent model override',
          },
        ];

        for (let index = 0; index < cases.length; index += 1) {
          const entry = cases[index]!;
          const agent =
            entry.model !== undefined
              ? new HarnessAgent({
                  harness: entry.harness,
                  model: entry.model,
                  getSandboxSession: async () => sandboxSession,
                })
              : new HarnessAgent({
                  harness: entry.harness,
                  getSandboxSession: async () => sandboxSession,
                });
          const session = await agent.createSession({ sandboxSession });
          const result = await agent.generate({ session, prompt: 'hi' });
          expect(result.text).toBe(entry.expectedText);
          expect(calls[index]?.modelId).toBe(entry.expectedModelId);
        }
      } finally {
        restore();
        await sandboxSession.destroy();
      }
    });

    it('extracts instructions, tools, temperature, providerOptions, and stopWhen', async () => {
      const greetExecute = vi.fn(
        async ({ name }: { name: string }) => `hello ${name}`,
      );

      const sourceAgent = new ToolLoopAgent({
        id: 'greeter',
        model: 'openai/gpt-5',
        instructions: 'Always greet politely.',
        temperature: 0.2,
        providerOptions: {
          openai: { store: true, reasoningEffort: 'low' },
          anthropic: { cacheControl: { type: 'ephemeral' } },
        },
        stopWhen: isStepCount(2),
        tools: {
          greet: tool({
            description: 'Greet a person by name',
            inputSchema: jsonSchema<{ name: string }>({
              type: 'object',
              properties: { name: { type: 'string' } },
              required: ['name'],
            }),
            execute: greetExecute,
          }),
        },
      });

      const harness = createAiSdk({ agent: sourceAgent });
      expect(harness.harnessId).toBe('ai-sdk-greeter');
      expect(Object.keys(harness.builtinTools).sort()).toEqual([
        'greet',
        'loadSkill',
      ]);

      const { calls, restore } = installTestDefaultProvider({
        steps: [
          toolCallStreamParts({
            calls: [
              {
                toolCallId: 'call-1',
                toolName: 'greet',
                input: { name: 'Ada' },
              },
            ],
          }),
          textStreamParts({ text: 'Done greeting Ada.' }),
        ],
      });

      const sandboxSession = await createJustBashNetworkSandboxSession();
      try {
        const durableAgent = new HarnessAgent({
          harness,
          getSandboxSession: async () => sandboxSession,
        });
        const session = await durableAgent.createSession({ sandboxSession });
        const result = await durableAgent.generate({
          session,
          prompt: 'Greet Ada',
        });

        expect(result.text).toBe('Done greeting Ada.');
        expect(greetExecute).toHaveBeenCalledTimes(1);
        expect(calls).toHaveLength(2);
        expect(calls[0]?.modelId).toBe('openai/gpt-5');
        expect(calls[0]?.options.temperature).toBe(0.2);
        expect(calls[0]?.options.providerOptions).toMatchObject({
          openai: { store: false, reasoningEffort: 'low' },
          anthropic: { cacheControl: { type: 'ephemeral' } },
        });
        const systemMessage = calls[0]?.options.prompt.find(
          message => message.role === 'system',
        );
        expect(systemMessage?.content).toContain('Always greet politely.');
      } finally {
        restore();
        await sandboxSession.destroy();
      }
    });

    it('rejects agent tools that overwrite loadSkill or set needsApproval', () => {
      const withLoadSkill = new ToolLoopAgent({
        model: 'openai/gpt-5',
        tools: {
          loadSkill: tool({
            inputSchema: jsonSchema<{ name: string }>({ type: 'object' }),
            execute: async () => 'nope',
          }),
        },
      });
      expect(() => createAiSdk({ agent: withLoadSkill })).toThrow(/loadSkill/);

      const withNeedsApproval = new ToolLoopAgent({
        id: 'guarded',
        model: 'openai/gpt-5',
        tools: {
          danger: tool({
            inputSchema: jsonSchema<{ cmd: string }>({ type: 'object' }),
            needsApproval: true,
            execute: async () => 'nope',
          }),
        },
      });
      try {
        createAiSdk({ agent: withNeedsApproval });
        expect.unreachable('Expected createAiSdk to throw');
      } catch (error) {
        expect(error).toBeInstanceOf(HarnessCapabilityUnsupportedError);
        expect((error as HarnessCapabilityUnsupportedError).harnessId).toBe(
          'ai-sdk-guarded',
        );
      }
    });

    it('rejects unsupported ToolLoopAgent settings including toolApproval', () => {
      const unsupportedCases = [
        {
          key: 'toolApproval',
          agent: new ToolLoopAgent({
            id: 'guarded',
            model: 'openai/gpt-5',
            toolApproval: { default: 'user-approval' },
          }),
        },
        {
          key: 'experimental_toolApprovalSecret',
          agent: new ToolLoopAgent({
            id: 'guarded',
            model: 'openai/gpt-5',
            experimental_toolApprovalSecret: 'secret',
          }),
        },
        {
          key: 'output',
          agent: new ToolLoopAgent({
            id: 'guarded',
            model: 'openai/gpt-5',
            output: {} as never,
          }),
        },
        {
          key: 'callOptionsSchema',
          agent: new ToolLoopAgent({
            id: 'guarded',
            model: 'openai/gpt-5',
            callOptionsSchema: {} as never,
          }),
        },
        {
          key: 'prepareCall',
          agent: new ToolLoopAgent({
            id: 'guarded',
            model: 'openai/gpt-5',
            prepareCall: ((opts: unknown) => opts) as never,
          }),
        },
        {
          key: 'runtimeContext',
          agent: new ToolLoopAgent({
            id: 'guarded',
            model: 'openai/gpt-5',
            runtimeContext: {} as never,
          }),
        },
        {
          key: '_internal',
          agent: new ToolLoopAgent({
            id: 'guarded',
            model: 'openai/gpt-5',
            _internal: {},
          }),
        },
      ];

      for (const testCase of unsupportedCases) {
        try {
          createAiSdk({ agent: testCase.agent as never });
          expect.unreachable(
            `Expected createAiSdk to throw for ${testCase.key}`,
          );
        } catch (error) {
          expect(error).toBeInstanceOf(HarnessCapabilityUnsupportedError);
          expect((error as HarnessCapabilityUnsupportedError).harnessId).toBe(
            'ai-sdk-guarded',
          );
          expect((error as Error).message).toContain(testCase.key);
        }
      }
    });

    it('validates compaction options for both settings and agent forms', () => {
      expect(() =>
        createAiSdk({ compaction: { maxContextTokens: 0 } }),
      ).toThrow(/maxContextTokens/);
      expect(() =>
        createAiSdk({
          compaction: { maxContextTokens: 10_000, reserveTokens: -1 },
        }),
      ).toThrow(/reserveTokens/);
      expect(() =>
        createAiSdk({
          compaction: {
            maxContextTokens: 10_000,
            reserveTokens: 1_000,
            keepRecentTokens: -5,
          },
        }),
      ).toThrow(/keepRecentTokens/);
      expect(() =>
        createAiSdk({
          compaction: { maxContextTokens: 10_000, reserveTokens: 10_000 },
        }),
      ).toThrow(/greater than reserveTokens/);
      expect(() =>
        createAiSdk({
          compaction: { maxContextTokens: 10_000 },
        }),
      ).toThrow(/greater than reserveTokens/);

      const agent = new ToolLoopAgent({ model: 'openai/gpt-5' });
      expect(() =>
        createAiSdk({
          agent,
          compaction: { maxContextTokens: 5_000, reserveTokens: 5_000 },
        }),
      ).toThrow(/greater than reserveTokens/);

      expect(() =>
        createAiSdk({
          agent,
          compaction: {
            maxContextTokens: 100_000,
            reserveTokens: 16_384,
            keepRecentTokens: 20_000,
          },
        }),
      ).not.toThrow();
    });

    it('uses ToolLoopAgent reasoning as defaultReasoning and lets HarnessAgent reasoning override it', async () => {
      const sourceAgent = new ToolLoopAgent({
        model: 'openai/gpt-5',
        reasoning: 'medium',
      });
      const harness = createAiSdk({ agent: sourceAgent });
      const { calls, restore } = installTestDefaultProvider({
        steps: [
          textStreamParts({ text: 'First.' }),
          textStreamParts({ text: 'Second.' }),
        ],
      });
      const sandboxSession = await createJustBashNetworkSandboxSession();
      try {
        const defaultAgent = new HarnessAgent({
          harness,
          getSandboxSession: async () => sandboxSession,
        });
        const session1 = await defaultAgent.createSession({ sandboxSession });
        await defaultAgent.generate({ session: session1, prompt: 'hi' });

        const overrideAgent = new HarnessAgent({
          harness,
          reasoning: 'high',
          getSandboxSession: async () => sandboxSession,
        });
        const session2 = await overrideAgent.createSession({ sandboxSession });
        await overrideAgent.generate({ session: session2, prompt: 'hi' });
      } finally {
        restore();
        await sandboxSession.destroy();
      }

      expect(calls[0]?.options.reasoning).toBe('medium');
      expect(calls[1]?.options.reasoning).toBe('high');
      expect(calls[0]?.options.providerOptions?.openai).toMatchObject({
        store: false,
        reasoningSummary: 'auto',
      });
    });

    it('requests summarized thinking display for adaptive Anthropic models when reasoning is enabled', async () => {
      const harness = createAiSdk({
        defaultModel: 'anthropic/claude-sonnet-5.5',
      });
      const { calls, restore } = installTestDefaultProvider({
        steps: [textStreamParts({ text: 'Done.' })],
      });
      const sandboxSession = await createJustBashNetworkSandboxSession();
      try {
        const agent = new HarnessAgent({
          harness,
          reasoning: 'high',
          getSandboxSession: async () => sandboxSession,
        });
        const session = await agent.createSession({ sandboxSession });
        await agent.generate({ session, prompt: 'hi' });
      } finally {
        restore();
        await sandboxSession.destroy();
      }

      expect(calls[0]?.options.reasoning).toBe('high');
      expect(calls[0]?.options.providerOptions?.anthropic).toEqual({
        thinking: { type: 'adaptive', display: 'summarized' },
      });
    });
  });
});
