import { HarnessAgent } from '@ai-sdk/harness/agent';
import { createJustBashNetworkSandboxSession } from '@ai-sdk/sandbox-just-bash';
import {
  Output,
  createGateway,
  isStepCount,
  tool,
  type ToolApprovalRequestOutput,
  type ToolSet,
} from 'ai';
import { describe, expect, it } from 'vitest';
import { z } from 'zod/v4';
import { createAiSdk } from './ai-sdk-harness';
import {
  createAiSdkBuiltinTools,
  createAiSdkToolSearchTool,
} from './builtin-tools';
import {
  createTestMcpServer,
  installTestDefaultProvider,
  textStreamParts,
  toolCallStreamParts,
} from './test-helpers';

describe('AiSdkDrive integration', () => {
  it('uses session authentication even when a global provider is installed', async () => {
    const { restore } = installTestDefaultProvider({
      steps: [textStreamParts({ text: 'Done.' })],
    });
    const sandboxSession = await createJustBashNetworkSandboxSession();
    try {
      const agent = new HarnessAgent({
        harness: createAiSdk(),
        auth: async () => ({
          env: {
            AI_GATEWAY_API_KEY: 'session-key',
            AI_GATEWAY_BASE_URL: 'https://session.example',
          },
        }),
        getSandboxSession: async () => sandboxSession,
      });
      const session = await agent.createSession({ sandboxSession });
      await agent.generate({ session, prompt: 'Hello' });

      expect(createGateway).toHaveBeenCalledWith(
        expect.objectContaining({
          apiKey: 'session-key',
          baseURL: 'https://session.example/v4/ai',
        }),
      );
    } finally {
      restore();
      await sandboxSession.destroy();
    }
  });

  it('reconstructs full history across turns and enforces openai.store = false', async () => {
    const { calls, restore } = installTestDefaultProvider({
      steps: [
        textStreamParts({ text: 'First reply.' }),
        textStreamParts({ text: 'Second reply.' }),
      ],
    });

    const sandboxSession = await createJustBashNetworkSandboxSession();
    try {
      const agent = new HarnessAgent({
        harness: createAiSdk({
          defaultModel: 'openai/gpt-5',
          instructions: 'Base harness instructions.',
          providerOptions: {
            openai: { store: true, reasoningEffort: 'low' },
          },
        }),
        instructions: 'Agent-level instructions.',
        getSandboxSession: async () => sandboxSession,
      });

      const session = await agent.createSession({ sandboxSession });
      const first = await agent.generate({ session, prompt: 'Turn 1' });
      expect(first.text).toBe('First reply.');

      const second = await agent.generate({ session, prompt: 'Turn 2' });
      expect(second.text).toBe('Second reply.');

      expect(calls).toHaveLength(2);
      expect(calls[0]?.options.providerOptions?.openai).toEqual({
        store: false,
        reasoningEffort: 'low',
      });

      const systemMessage = calls[0]?.options.prompt.find(
        msg => msg.role === 'system',
      );
      expect(systemMessage?.content).toContain('Base harness instructions.');
      expect(systemMessage?.content).toContain('Agent-level instructions.');

      const secondUserMessages = calls[1]?.options.prompt.filter(
        msg => msg.role === 'user',
      );
      expect(secondUserMessages).toHaveLength(2);
    } finally {
      restore();
      await sandboxSession.destroy();
    }
  });

  it('hydrates skills, injects Codex-format instructions between base and agent instructions, and executes loadSkill', async () => {
    const { calls, restore } = installTestDefaultProvider({
      steps: [
        toolCallStreamParts({
          calls: [
            {
              toolCallId: 'call-skill-1',
              toolName: 'loadSkill',
              input: { name: 'stock-price-lookup' },
            },
          ],
        }),
        toolCallStreamParts({
          calls: [
            {
              toolCallId: 'call-read-1',
              toolName: 'readFile',
              input: { path: 'notes.txt' },
            },
          ],
        }),
        textStreamParts({ text: 'AAPL is 345.67 USD.' }),
      ],
    });

    const sandboxSession = await createJustBashNetworkSandboxSession();
    try {
      await sandboxSession.writeTextFile({
        path: 'notes.txt',
        content: 'hello from sandbox\n',
      });

      const agent = new HarnessAgent({
        harness: createAiSdk({
          instructions: 'BASE_INSTRUCTIONS',
          tools: createAiSdkBuiltinTools(),
        }),
        instructions: 'AGENT_INSTRUCTIONS',
        skills: [
          {
            name: 'stock-price-lookup',
            description: 'Look up stock prices.',
            content: '# Stock Price Lookup\nRead prices/AAPL.txt.',
            files: [{ path: 'prices/AAPL.txt', content: 'AAPL: 345.67 USD\n' }],
          },
        ],
        getSandboxSession: async () => sandboxSession,
      });

      const session = await agent.createSession({ sandboxSession });
      const result = await agent.generate({
        session,
        prompt: 'What is AAPL stock price?',
      });

      expect(result.text).toBe('AAPL is 345.67 USD.');

      const systemText = String(
        calls[0]?.options.prompt.find(msg => msg.role === 'system')?.content ??
          '',
      );
      const baseIdx = systemText.indexOf('BASE_INSTRUCTIONS');
      const skillsIdx = systemText.indexOf('<skills_instructions>');
      const agentIdx = systemText.indexOf('AGENT_INSTRUCTIONS');
      expect(baseIdx).toBeGreaterThanOrEqual(0);
      expect(skillsIdx).toBeGreaterThan(baseIdx);
      expect(agentIdx).toBeGreaterThan(skillsIdx);
      expect(systemText).toContain('stock-price-lookup: Look up stock prices.');
      expect(systemText).toContain('SKILL.md');

      const toolMessage = calls[1]?.options.prompt.find(
        msg => msg.role === 'tool',
      );
      expect(JSON.stringify(toolMessage)).toContain('<skill>');
      expect(JSON.stringify(toolMessage)).toContain('Read prices/AAPL.txt.');
    } finally {
      restore();
      await sandboxSession.destroy();
    }
  });

  it('supports vision prompts with image parts', async () => {
    const { calls, restore } = installTestDefaultProvider({
      steps: [textStreamParts({ text: 'I see a tiny PNG.' })],
    });

    const sandboxSession = await createJustBashNetworkSandboxSession();
    try {
      const agent = new HarnessAgent({
        harness: createAiSdk(),
        getSandboxSession: async () => sandboxSession,
      });
      const session = await agent.createSession({ sandboxSession });
      const result = await agent.generate({
        session,
        prompt: [
          {
            role: 'user',
            content: [
              { type: 'text', text: 'What is in this image?' },
              {
                type: 'image',
                image:
                  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aRX0AAAAASUVORK5CYII=',
                mediaType: 'image/png',
              },
            ],
          },
        ],
      });

      expect(result.text).toBe('I see a tiny PNG.');
      const userMessage = calls[0]?.options.prompt.find(
        msg => msg.role === 'user',
      );
      expect(Array.isArray(userMessage?.content)).toBe(true);
    } finally {
      restore();
      await sandboxSession.destroy();
    }
  });

  it('suspends for host tool approval and resumes cleanly on approval response', async () => {
    const executed: string[] = [];
    const weather = tool({
      description: 'Get weather for a city.',
      inputSchema: z.object({ city: z.string() }),
      execute: async ({ city }) => {
        executed.push(city);
        return { city, celsius: 12 };
      },
    });

    const { restore } = installTestDefaultProvider({
      steps: [
        toolCallStreamParts({
          calls: [
            {
              toolCallId: 'call-weather-1',
              toolName: 'weather',
              input: { city: 'Paris' },
            },
          ],
        }),
        textStreamParts({ text: 'Paris is 12C.' }),
      ],
    });

    const sandboxSession = await createJustBashNetworkSandboxSession();
    try {
      const agent = new HarnessAgent({
        harness: createAiSdk(),
        tools: { weather },
        toolApproval: { weather: 'user-approval' },
        getSandboxSession: async () => sandboxSession,
      });

      const session = await agent.createSession({ sandboxSession });
      const first = await agent.stream({
        session,
        prompt: 'Weather in Paris?',
      });

      let approval: ToolApprovalRequestOutput<ToolSet> | undefined;
      for await (const part of first.fullStream) {
        if (part.type === 'tool-approval-request') {
          approval = part;
        }
      }

      expect(approval?.toolCall.toolName).toBe('weather');
      expect(executed).toEqual([]);

      const second = await agent.stream({
        session,
        messages: [
          {
            role: 'tool',
            content: [
              {
                type: 'tool-approval-response',
                approvalId: approval!.approvalId,
                approved: true,
              },
            ],
          },
        ],
      });

      expect(await second.text).toBe('Paris is 12C.');
      expect(executed).toEqual(['Paris']);
    } finally {
      restore();
      await sandboxSession.destroy();
    }
  });

  it('discovers and executes MCP tools via @ai-sdk/mcp', async () => {
    const mcpServer = await createTestMcpServer({
      instructions: 'Always use echo for greetings.',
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
        toolCallStreamParts({
          calls: [
            {
              toolCallId: 'call-mcp-1',
              toolName: 'mcp__demo__echo',
              input: { text: 'hello' },
            },
          ],
        }),
        textStreamParts({ text: 'Done echoing.' }),
      ],
    });

    const sandboxSession = await createJustBashNetworkSandboxSession();
    try {
      const agent = new HarnessAgent({
        harness: createAiSdk(),
        mcpServers: { demo: { url: mcpServer.url } },
        getSandboxSession: async () => sandboxSession,
      });

      const session = await agent.createSession({ sandboxSession });
      const result = await agent.generate({
        session,
        prompt: 'Echo hello',
      });

      expect(result.text).toBe('Done echoing.');
      expect(mcpServer.callCount()).toBe(1);
      const systemText = String(
        calls[0]?.options.prompt.find(msg => msg.role === 'system')?.content ??
          '',
      );
      expect(systemText).toContain('Always use echo for greetings.');
    } finally {
      restore();
      await sandboxSession.destroy();
      await mcpServer.close();
    }
  });

  it('delivers steering messages between steps during a running turn', async () => {
    let steerSent = false;
    let triggerSteer: (() => Promise<void>) | undefined;

    const slowTool = tool({
      description: 'Slow tool.',
      inputSchema: z.object({ value: z.string() }),
      execute: async ({ value }) => {
        if (!steerSent && triggerSteer != null) {
          steerSent = true;
          await triggerSteer();
        }
        return { echoed: value };
      },
    });

    const { calls, restore } = installTestDefaultProvider({
      steps: [
        toolCallStreamParts({
          calls: [
            {
              toolCallId: 'call-slow-1',
              toolName: 'slowTool',
              input: { value: 'step1' },
            },
          ],
        }),
        textStreamParts({ text: 'Steered response.' }),
      ],
    });

    const sandboxSession = await createJustBashNetworkSandboxSession();
    try {
      const agent = new HarnessAgent({
        harness: createAiSdk(),
        tools: { slowTool },
        getSandboxSession: async () => sandboxSession,
      });
      const session = await agent.createSession({ sandboxSession });
      triggerSteer = async () => {
        await agent.steer({
          session,
          prompt: 'Actually focus on concise output.',
        });
      };

      const result = await agent.generate({
        session,
        prompt: 'Run slowTool first.',
      });

      expect(result.text).toBe('Steered response.');
      expect(calls).toHaveLength(2);
      const secondCallUsers = calls[1]?.options.prompt.filter(
        msg => msg.role === 'user',
      );
      expect(JSON.stringify(secondCallUsers)).toContain(
        'Actually focus on concise output.',
      );
    } finally {
      restore();
      await sandboxSession.destroy();
    }
  });

  it('passes experimental_sandbox when resolving dynamic built-in tool descriptions', async () => {
    const { calls, restore } = installTestDefaultProvider({
      steps: [textStreamParts({ text: 'Ready.' })],
    });

    const sandboxSession = await createJustBashNetworkSandboxSession();
    try {
      const agent = new HarnessAgent({
        harness: createAiSdk({
          tools: createAiSdkBuiltinTools(),
        }),
        getSandboxSession: async () => sandboxSession,
      });

      const session = await agent.createSession({ sandboxSession });
      const result = await agent.generate({
        session,
        prompt: 'Hi',
      });

      expect(result.text).toBe('Ready.');
      const bashToolDef = calls[0]?.options.tools?.find(
        entry => entry.name === 'bash',
      );
      expect(bashToolDef?.type).toBe('function');
      if (bashToolDef?.type === 'function') {
        expect(bashToolDef.description).toContain(sandboxSession.description);
      }
    } finally {
      restore();
      await sandboxSession.destroy();
    }
  });

  it('loads workDir instructions and skills only when allowed by trustPolicy', async () => {
    const { calls, restore } = installTestDefaultProvider({
      steps: [
        textStreamParts({ text: 'Untrusted reply.' }),
        toolCallStreamParts({
          calls: [
            {
              toolCallId: 'call-workdir-skill-1',
              toolName: 'loadSkill',
              input: { name: 'repo-helper' },
            },
          ],
        }),
        textStreamParts({ text: 'Trusted reply.' }),
      ],
    });

    const sandboxSession = await createJustBashNetworkSandboxSession();
    try {
      await sandboxSession.writeTextFile({
        path: 'AGENTS.md',
        content: 'PROJECT_RULE_MARKER: always cite file paths.\n',
      });
      await sandboxSession.writeTextFile({
        path: '.agents/skills/repo-helper/SKILL.md',
        content:
          '---\nname: repo-helper\ndescription: Helps with repository tasks.\n---\n# Repo Helper\nUse this workflow.\n',
      });

      const untrustedAgent = new HarnessAgent({
        harness: createAiSdk(),
        sandboxConfig: {
          workDir: '.',
        },
        getSandboxSession: async () => sandboxSession,
      });
      const untrustedSession = await untrustedAgent.createSession({
        sandboxSession,
      });
      await untrustedAgent.generate({
        session: untrustedSession,
        prompt: 'Hello untrusted',
      });

      const untrustedSystem = String(
        calls[0]?.options.prompt.find(msg => msg.role === 'system')?.content ??
          '',
      );
      expect(untrustedSystem).not.toContain('PROJECT_RULE_MARKER');
      expect(untrustedSystem).not.toContain('repo-helper');

      const trustedAgent = new HarnessAgent({
        harness: createAiSdk(),
        sandboxConfig: {
          workDir: '.',
          trustPolicy: {
            workDirAgentInstructions: true,
            workDirAgentSkills: true,
          },
        },
        getSandboxSession: async () => sandboxSession,
      });
      const trustedSession = await trustedAgent.createSession({
        sandboxSession,
      });
      const trustedResult = await trustedAgent.generate({
        session: trustedSession,
        prompt: 'Hello trusted',
      });

      expect(trustedResult.text).toBe('Trusted reply.');
      const trustedSystem = String(
        calls[1]?.options.prompt.find(msg => msg.role === 'system')?.content ??
          '',
      );
      expect(trustedSystem).toContain('<project-rules from="AGENTS.md">');
      expect(trustedSystem).toContain(
        'PROJECT_RULE_MARKER: always cite file paths.',
      );
      expect(trustedSystem).toContain(
        '- repo-helper: Helps with repository tasks.',
      );
      expect(trustedSystem).toContain('.agents/skills/repo-helper/SKILL.md');

      const toolMessage = calls[2]?.options.prompt.find(
        msg => msg.role === 'tool',
      );
      expect(JSON.stringify(toolMessage)).toContain('Use this workflow.');
    } finally {
      restore();
      await sandboxSession.destroy();
    }
  });

  it('continues past 20 tool-calling steps without stopping prematurely', async () => {
    const stepCount = 22;
    const steps = Array.from({ length: stepCount }, (_, index) =>
      toolCallStreamParts({
        calls: [
          {
            toolCallId: `call-step-${index}`,
            toolName: 'ping',
            input: { step: index },
          },
        ],
      }),
    );
    steps.push(textStreamParts({ text: 'Completed all 22 steps.' }));

    const ping = tool({
      description: 'Ping tool.',
      inputSchema: z.object({ step: z.number() }),
      execute: async ({ step }) => ({ pong: step }),
    });

    const { calls, restore } = installTestDefaultProvider({ steps });
    const sandboxSession = await createJustBashNetworkSandboxSession();
    try {
      const agent = new HarnessAgent({
        harness: createAiSdk(),
        tools: { ping },
        getSandboxSession: async () => sandboxSession,
      });
      const session = await agent.createSession({ sandboxSession });
      const result = await agent.generate({
        session,
        prompt: 'Run 22 pings.',
      });

      expect(result.text).toBe('Completed all 22 steps.');
      expect(calls).toHaveLength(stepCount + 1);
    } finally {
      restore();
      await sandboxSession.destroy();
    }
  });

  it('honors a custom stopWhen condition and keeps the next turn valid', async () => {
    const ping = tool({
      description: 'Ping tool.',
      inputSchema: z.object({ step: z.number() }),
      execute: async ({ step }) => ({ pong: step }),
    });

    const { calls, restore } = installTestDefaultProvider({
      steps: [
        toolCallStreamParts({
          calls: [
            { toolCallId: 'call-sw-1', toolName: 'ping', input: { step: 1 } },
          ],
        }),
        toolCallStreamParts({
          calls: [
            { toolCallId: 'call-sw-2', toolName: 'ping', input: { step: 2 } },
          ],
        }),
        textStreamParts({ text: 'Continued on follow-up turn.' }),
      ],
    });

    const sandboxSession = await createJustBashNetworkSandboxSession();
    try {
      const agent = new HarnessAgent({
        harness: createAiSdk({
          stopWhen: isStepCount(2),
        }),
        tools: { ping },
        getSandboxSession: async () => sandboxSession,
      });
      const session = await agent.createSession({ sandboxSession });
      await agent.generate({
        session,
        prompt: 'Keep pinging.',
      });
      expect(calls).toHaveLength(2);

      const followUp = await agent.generate({
        session,
        prompt: 'Continue.',
      });
      expect(followUp.text).toBe('Continued on follow-up turn.');
      expect(calls).toHaveLength(3);
    } finally {
      restore();
      await sandboxSession.destroy();
    }
  });

  it('closes dangling tool calls after mid-step cancellation so the next turn succeeds', async () => {
    let cancelTurn: (() => Promise<void>) | undefined;
    const slowTool = tool({
      description: 'Cancellable tool.',
      inputSchema: z.object({ id: z.string() }),
      execute: async () => {
        if (cancelTurn != null) {
          const fn = cancelTurn;
          cancelTurn = undefined;
          await fn();
        }
        return { ok: true };
      },
    });

    const { calls, restore } = installTestDefaultProvider({
      steps: [
        toolCallStreamParts({
          calls: [
            {
              toolCallId: 'call-cancel-1',
              toolName: 'slowTool',
              input: { id: 'a' },
            },
          ],
        }),
        textStreamParts({ text: 'Recovered on next turn.' }),
      ],
    });

    const sandboxSession = await createJustBashNetworkSandboxSession();
    try {
      const agent = new HarnessAgent({
        harness: createAiSdk(),
        tools: { slowTool },
        getSandboxSession: async () => sandboxSession,
      });
      const session = await agent.createSession({ sandboxSession });
      cancelTurn = async () => {
        await agent.cancel({ session });
      };

      const cancelled = await agent.generate({
        session,
        prompt: 'Start slow work.',
      });
      expect(cancelled.finishReason).toBe('other');

      const followUp = await agent.generate({
        session,
        prompt: 'Why did you stop?',
      });
      expect(followUp.text).toBe('Recovered on next turn.');
      expect(calls).toHaveLength(2);
      const secondTurnToolMessage = calls[1]?.options.prompt.find(
        msg => msg.role === 'tool',
      );
      expect(JSON.stringify(secondTurnToolMessage)).toContain('call-cancel-1');
    } finally {
      restore();
      await sandboxSession.destroy();
    }
  });

  it('forwards responseFormat to the language model and parses structured output', async () => {
    const { calls, restore } = installTestDefaultProvider({
      steps: [textStreamParts({ text: '{"name":"Lasagna","servings":6}' })],
    });

    const sandboxSession = await createJustBashNetworkSandboxSession();
    try {
      const agent = new HarnessAgent({
        harness: createAiSdk(),
        output: Output.object({
          name: 'recipe',
          description: 'A recipe object',
          schema: z.object({
            name: z.string(),
            servings: z.number(),
          }),
        }),
        getSandboxSession: async () => sandboxSession,
      });
      const session = await agent.createSession({ sandboxSession });
      const result = await agent.generate({
        session,
        prompt: 'Give me a lasagna recipe.',
      });

      expect(result.output).toEqual({ name: 'Lasagna', servings: 6 });
      expect(calls).toHaveLength(1);
      expect(calls[0]?.options.responseFormat).toMatchObject({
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
    } finally {
      restore();
      await sandboxSession.destroy();
    }
  });

  describe('auto-compaction', () => {
    it('does not auto-compact when compaction is omitted even on high usage', async () => {
      const { calls, restore } = installTestDefaultProvider({
        steps: [
          textStreamParts({
            text: 'First reply.',
            inputTokens: 500_000,
            outputTokens: 500,
          }),
          textStreamParts({ text: 'Second reply.' }),
        ],
      });

      const sandboxSession = await createJustBashNetworkSandboxSession();
      try {
        const agent = new HarnessAgent({
          harness: createAiSdk(),
          getSandboxSession: async () => sandboxSession,
        });

        const session = await agent.createSession({ sandboxSession });
        await agent.generate({ session, prompt: 'Turn 1' });
        const second = await agent.generate({ session, prompt: 'Turn 2' });

        expect(second.text).toBe('Second reply.');
        expect(calls).toHaveLength(2);
      } finally {
        restore();
        await sandboxSession.destroy();
      }
    });

    it('auto-compacts pre-turn when usage exceeds threshold, emits compaction part, and preserves history on subsequent turns', async () => {
      const { calls, restore } = installTestDefaultProvider({
        steps: [
          textStreamParts({
            text: 'Turn 1 reply.',
            inputTokens: 900,
            outputTokens: 100,
          }),
          textStreamParts({
            text: '## Goal\nSummarized turn 1.',
            inputTokens: 200,
            outputTokens: 50,
          }),
          textStreamParts({
            text: 'Turn 2 reply after compaction.',
            inputTokens: 120,
            outputTokens: 30,
          }),
          textStreamParts({
            text: 'Turn 3 reply using compacted baseline.',
            inputTokens: 160,
            outputTokens: 25,
          }),
        ],
      });

      const sandboxSession = await createJustBashNetworkSandboxSession();
      try {
        const agent = new HarnessAgent({
          harness: createAiSdk({
            defaultModel: 'openai/gpt-5',
            compaction: {
              maxContextTokens: 1_000,
              reserveTokens: 200,
              keepRecentTokens: 0,
              model: 'anthropic/claude-haiku-4.5',
              instructions: 'Keep file paths.',
            },
          }),
          getSandboxSession: async () => sandboxSession,
        });

        const session = await agent.createSession({ sandboxSession });
        const first = await agent.generate({ session, prompt: 'Turn 1' });
        expect(first.text).toBe('Turn 1 reply.');

        const secondStream = await agent.stream({ session, prompt: 'Turn 2' });
        const streamParts: unknown[] = [];
        for await (const part of secondStream.fullStream) {
          streamParts.push(part);
        }
        expect(await secondStream.text).toBe('Turn 2 reply after compaction.');

        const compactionToolResult = streamParts.find(
          part =>
            typeof part === 'object' &&
            part != null &&
            (part as { type?: string }).type === 'tool-result' &&
            (part as { toolName?: string }).toolName === 'compaction',
        ) as
          | {
              output?: {
                summary?: string;
                tokensBefore?: number;
                tokensAfter?: number;
              };
            }
          | undefined;
        expect(compactionToolResult?.output).toMatchObject({
          summary: '## Goal\nSummarized turn 1.',
        });
        expect(compactionToolResult?.output?.tokensBefore).toBeGreaterThan(800);

        const third = await agent.generate({ session, prompt: 'Turn 3' });
        expect(third.text).toBe('Turn 3 reply using compacted baseline.');

        // Call 0: Turn 1 model, Call 1: compaction model, Call 2: Turn 2 model, Call 3: Turn 3 model
        expect(calls).toHaveLength(4);
        expect(calls[1]?.modelId).toBe('anthropic/claude-haiku-4.5');
        const compactionPromptText = JSON.stringify(calls[1]?.options.prompt);
        expect(compactionPromptText).toContain('Turn 1');
        expect(compactionPromptText).toContain('Keep file paths.');

        // Turn 2 model receives the summary + Turn 2 prompt (not raw Turn 1)
        const turn2PromptText = JSON.stringify(calls[2]?.options.prompt);
        expect(turn2PromptText).toContain('Summarized turn 1.');
        expect(turn2PromptText).toContain('Turn 2');
        expect(turn2PromptText).not.toContain('Turn 1 reply.');

        // Turn 3 model reconstructs from compacted baseline without re-compacting
        const turn3PromptText = JSON.stringify(calls[3]?.options.prompt);
        expect(turn3PromptText).toContain('Summarized turn 1.');
        expect(turn3PromptText).toContain('Turn 2 reply after compaction.');
        expect(turn3PromptText).toContain('Turn 3');
        expect(turn3PromptText).not.toContain('Turn 1 reply.');
      } finally {
        restore();
        await sandboxSession.destroy();
      }
    });

    it('auto-compacts mid-turn across tool calls while preserving the active tool-call/tool-result pair', async () => {
      const { calls, restore } = installTestDefaultProvider({
        steps: [
          textStreamParts({
            text: `Earlier turn answer. ${'detail '.repeat(120)}`,
            inputTokens: 100,
            outputTokens: 20,
          }),
          toolCallStreamParts({
            calls: [
              {
                toolCallId: 'call-mid-1',
                toolName: 'lookup',
                input: { key: 'info' },
              },
            ],
            inputTokens: 900,
            outputTokens: 50,
          }),
          textStreamParts({
            text: '## Goal\nEarlier turn summarized.',
            inputTokens: 150,
            outputTokens: 40,
          }),
          textStreamParts({
            text: 'Final answer after mid-turn compaction.',
            inputTokens: 180,
            outputTokens: 20,
          }),
        ],
      });

      const sandboxSession = await createJustBashNetworkSandboxSession();
      try {
        const agent = new HarnessAgent({
          harness: createAiSdk({
            compaction: {
              maxContextTokens: 1_000,
              reserveTokens: 200,
              keepRecentTokens: 120,
            },
          }),
          tools: {
            lookup: tool({
              description: 'Look up a value by key.',
              inputSchema: z.object({ key: z.string() }),
              execute: async ({ key }) => `payload:${key}`,
            }),
          },
          getSandboxSession: async () => sandboxSession,
        });

        const session = await agent.createSession({ sandboxSession });
        await agent.generate({
          session,
          prompt: `Earlier turn prompt ${'context '.repeat(120)}`,
        });
        const second = await agent.generate({
          session,
          prompt: 'Look up info now',
        });

        expect(second.text).toBe('Final answer after mid-turn compaction.');
        expect(calls).toHaveLength(4);

        // Call 3 (model step after mid-turn compaction) must contain both the summary and the intact tool-call/tool-result pair
        const finalPrompt = calls[3]?.options.prompt ?? [];
        const finalPromptJson = JSON.stringify(finalPrompt);
        expect(finalPromptJson).toContain('Earlier turn summarized.');
        expect(finalPromptJson).toContain('call-mid-1');
        expect(finalPromptJson).toContain('payload:info');
        expect(finalPromptJson).not.toContain('Earlier turn answer.');
        expect(finalPrompt.some(m => m.role === 'tool')).toBe(true);
      } finally {
        restore();
        await sandboxSession.destroy();
      }
    });

    it('passes previous-summary on iterative compactions', async () => {
      const { calls, restore } = installTestDefaultProvider({
        steps: [
          textStreamParts({
            text: 'Reply 1',
            inputTokens: 900,
            outputTokens: 50,
          }),
          textStreamParts({
            text: 'Summary v1',
            inputTokens: 100,
            outputTokens: 20,
          }),
          textStreamParts({
            text: 'Reply 2',
            inputTokens: 900,
            outputTokens: 50,
          }),
          textStreamParts({
            text: 'Summary v2',
            inputTokens: 100,
            outputTokens: 20,
          }),
          textStreamParts({
            text: 'Reply 3',
            inputTokens: 100,
            outputTokens: 20,
          }),
        ],
      });

      const sandboxSession = await createJustBashNetworkSandboxSession();
      try {
        const agent = new HarnessAgent({
          harness: createAiSdk({
            compaction: {
              maxContextTokens: 1_000,
              reserveTokens: 200,
              keepRecentTokens: 0,
            },
          }),
          getSandboxSession: async () => sandboxSession,
        });

        const session = await agent.createSession({ sandboxSession });
        await agent.generate({ session, prompt: 'Turn 1' });
        await agent.generate({ session, prompt: 'Turn 2' });
        const third = await agent.generate({ session, prompt: 'Turn 3' });

        expect(third.text).toBe('Reply 3');
        expect(calls).toHaveLength(5);

        const secondCompactionPrompt = JSON.stringify(calls[3]?.options.prompt);
        expect(secondCompactionPrompt).toContain('<previous-summary>');
        expect(secondCompactionPrompt).toContain('Summary v1');

        const turn3Prompt = JSON.stringify(calls[4]?.options.prompt);
        expect(turn3Prompt).toContain('Summary v2');
        expect(turn3Prompt).not.toContain('Summary v1');
      } finally {
        restore();
        await sandboxSession.destroy();
      }
    });

    it('fails the turn when compaction summarization fails without proceeding uncompacted', async () => {
      const failingCompactionStep = [
        { type: 'stream-start' as const, warnings: [] },
        {
          type: 'error' as const,
          error: new Error('Compaction upstream failed'),
        },
      ];
      const { calls, restore } = installTestDefaultProvider({
        steps: [
          textStreamParts({
            text: 'Turn 1 reply.',
            inputTokens: 900,
            outputTokens: 100,
          }),
          failingCompactionStep,
          failingCompactionStep,
          failingCompactionStep,
        ],
      });

      const sandboxSession = await createJustBashNetworkSandboxSession();
      try {
        const agent = new HarnessAgent({
          harness: createAiSdk({
            maxRetries: 0,
            compaction: {
              maxContextTokens: 1_000,
              reserveTokens: 200,
              keepRecentTokens: 0,
            },
          }),
          getSandboxSession: async () => sandboxSession,
        });

        const session = await agent.createSession({ sandboxSession });
        await agent.generate({ session, prompt: 'Turn 1' });

        await expect(
          agent.generate({ session, prompt: 'Turn 2' }),
        ).rejects.toThrow(/Compaction upstream failed/);

        // Call 0: Turn 1 model, Calls 1-3: compaction retries (no uncompacted Turn 2 model call)
        expect(calls).toHaveLength(4);
        for (const call of calls.slice(1)) {
          expect(JSON.stringify(call.options.prompt)).toContain(
            '<conversation>',
          );
        }
      } finally {
        restore();
        await sandboxSession.destroy();
      }
    });
  });

  it('suspends and resumes built-in askUserQuestions from createAiSdkBuiltinTools()', async () => {
    const questionInput = {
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

    const { calls, restore } = installTestDefaultProvider({
      steps: [
        toolCallStreamParts({
          calls: [
            {
              toolCallId: 'ask-1',
              toolName: 'askUserQuestions',
              input: questionInput,
            },
          ],
        }),
        textStreamParts({ text: 'You chose React!' }),
      ],
    });

    const sandboxSession = await createJustBashNetworkSandboxSession();
    try {
      const agent = new HarnessAgent({
        harness: createAiSdk({
          tools: createAiSdkBuiltinTools(),
        }),
        getSandboxSession: async () => sandboxSession,
      });

      const session = await agent.createSession({ sandboxSession });
      const first = await agent.generate({
        session,
        prompt: 'Ask which framework I prefer.',
      });

      expect(first.stoppedBy).toBe('tool-without-execute');
      const toolCall = first.toolCalls.find(
        call => call.toolName === 'askUserQuestions',
      );
      expect(toolCall).toBeDefined();
      expect(toolCall?.input).toEqual(questionInput);

      const answerOutput = {
        action: 'answered' as const,
        answers: {
          'question-1': { optionIds: ['option-1'] },
        },
      };

      const resumed = await agent.generate({
        session,
        messages: [
          { role: 'user', content: 'Ask which framework I prefer.' },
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
                output: { type: 'json', value: answerOutput },
              },
            ],
          },
        ],
      });

      expect(resumed.stoppedBy).toBe('model');
      expect(resumed.text).toBe('You chose React!');
      expect(calls).toHaveLength(2);
    } finally {
      restore();
      await sandboxSession.destroy();
    }
  });

  describe('deferred tools and toolSearch', () => {
    function getStepToolNames(
      call: { options: { tools?: Array<{ name: string }> } } | undefined,
    ): string[] {
      return (call?.options.tools ?? []).map(item => item.name);
    }

    it('ignores deferLoading on host and MCP tools when no toolSearch built-in tool is configured', async () => {
      const mcpServer = await createTestMcpServer({
        tools: [
          {
            name: 'echo',
            description: 'Echo text.',
            inputSchema: {
              type: 'object',
              properties: { text: { type: 'string' } },
              required: ['text'],
            },
            handler: args => ({
              content: [{ type: 'text', text: String(args.text) }],
            }),
          },
        ],
      });
      const { calls, restore } = installTestDefaultProvider({
        steps: [textStreamParts({ text: 'Ready.' })],
      });
      const sandboxSession = await createJustBashNetworkSandboxSession();
      try {
        const agent = new HarnessAgent({
          harness: createAiSdk({ tools: createAiSdkBuiltinTools() }),
          tools: {
            deferredHost: tool({
              description: 'Deferred host tool.',
              inputSchema: z.object({}),
              deferLoading: true,
              execute: async () => 'ok',
            }),
          },
          mcpServers: {
            demo: { url: mcpServer.url, deferLoading: true },
          },
          getSandboxSession: async () => sandboxSession,
        });
        const session = await agent.createSession({ sandboxSession });
        const result = await agent.generate({ session, prompt: 'Hello' });

        expect(result.text).toBe('Ready.');
        const stepTools = getStepToolNames(calls[0]);
        expect(stepTools).toContain('deferredHost');
        expect(stepTools).toContain('mcp__demo__echo');
        expect(stepTools).not.toContain('toolSearch');
      } finally {
        restore();
        await mcpServer.close();
        await sandboxSession.destroy();
      }
    });

    it('omits toolSearch when configured but no host or MCP tools have deferLoading', async () => {
      const { calls, restore } = installTestDefaultProvider({
        steps: [textStreamParts({ text: 'Ready.' })],
      });
      const sandboxSession = await createJustBashNetworkSandboxSession();
      try {
        const agent = new HarnessAgent({
          harness: createAiSdk({
            tools: createAiSdkBuiltinTools({ toolSearch: true }),
          }),
          tools: {
            eagerHost: tool({
              description: 'Always loaded.',
              inputSchema: z.object({}),
              execute: async () => 'ok',
            }),
          },
          getSandboxSession: async () => sandboxSession,
        });
        const session = await agent.createSession({ sandboxSession });
        const result = await agent.generate({ session, prompt: 'Hello' });

        expect(result.text).toBe('Ready.');
        const stepTools = getStepToolNames(calls[0]);
        expect(stepTools).toContain('eagerHost');
        expect(stepTools).not.toContain('toolSearch');
      } finally {
        restore();
        await sandboxSession.destroy();
      }
    });

    it('defers host tools with deferLoading: true until discovered via toolSearch', async () => {
      const { calls, restore } = installTestDefaultProvider({
        steps: [
          toolCallStreamParts({
            calls: [
              {
                toolCallId: 'search-1',
                toolName: 'toolSearch',
                input: { query: 'weather' },
              },
            ],
          }),
          toolCallStreamParts({
            calls: [
              {
                toolCallId: 'weather-1',
                toolName: 'weatherLookup',
                input: { city: 'Oslo' },
              },
            ],
          }),
          textStreamParts({ text: 'Oslo is 22C.' }),
        ],
      });
      const sandboxSession = await createJustBashNetworkSandboxSession();
      try {
        const agent = new HarnessAgent({
          harness: createAiSdk({
            tools: {
              ...createAiSdkBuiltinTools(),
              toolSearch: createAiSdkToolSearchTool(),
            },
          }),
          tools: {
            weatherLookup: tool({
              description: 'Look up weather forecast for a city.',
              inputSchema: z.object({ city: z.string() }),
              deferLoading: true,
              execute: async ({ city }) => ({ city, tempC: 22 }),
            }),
          },
          getSandboxSession: async () => sandboxSession,
        });
        const session = await agent.createSession({ sandboxSession });
        const result = await agent.generate({
          session,
          prompt: 'Weather in Oslo?',
        });

        expect(result.text).toBe('Oslo is 22C.');
        expect(calls).toHaveLength(3);
        expect(getStepToolNames(calls[0])).toContain('toolSearch');
        expect(getStepToolNames(calls[0])).not.toContain('weatherLookup');
        expect(getStepToolNames(calls[1])).toContain('weatherLookup');
        expect(result.steps[0]?.toolCalls[0]).toMatchObject({
          toolName: 'toolSearch',
          providerExecuted: true,
        });
      } finally {
        restore();
        await sandboxSession.destroy();
      }
    });

    it('defers MCP server tools with deferLoading: true and restores discovered tools across checkpoint resume', async () => {
      const mcpServer = await createTestMcpServer({
        tools: [
          {
            name: 'echo',
            description: 'Echo the provided text back.',
            inputSchema: {
              type: 'object',
              properties: { text: { type: 'string' } },
              required: ['text'],
            },
            handler: args => ({
              content: [{ type: 'text', text: `echo:${String(args.text)}` }],
            }),
          },
        ],
      });
      const { calls, restore } = installTestDefaultProvider({
        steps: [
          toolCallStreamParts({
            calls: [
              {
                toolCallId: 'search-1',
                toolName: 'toolSearch',
                input: { query: 'echo' },
              },
            ],
          }),
          toolCallStreamParts({
            calls: [
              {
                toolCallId: 'mcp-1',
                toolName: 'mcp__demo__echo',
                input: { text: 'one' },
              },
            ],
          }),
          textStreamParts({ text: 'First: echo:one' }),
          toolCallStreamParts({
            calls: [
              {
                toolCallId: 'mcp-2',
                toolName: 'mcp__demo__echo',
                input: { text: 'two' },
              },
            ],
          }),
          textStreamParts({ text: 'Second: echo:two' }),
        ],
      });
      const sandboxSession = await createJustBashNetworkSandboxSession();
      try {
        const agent1 = new HarnessAgent({
          harness: createAiSdk({
            tools: createAiSdkBuiltinTools({ toolSearch: true }),
          }),
          mcpServers: {
            demo: { url: mcpServer.url, deferLoading: true },
          },
          getSandboxSession: async () => sandboxSession,
        });
        const session1 = await agent1.createSession({ sandboxSession });
        const turn1 = await agent1.generate({
          session: session1,
          prompt: 'Find and call echo with one.',
        });

        expect(turn1.text).toBe('First: echo:one');
        expect(getStepToolNames(calls[0])).toContain('toolSearch');
        expect(getStepToolNames(calls[0])).not.toContain('mcp__demo__echo');
        expect(getStepToolNames(calls[1])).toContain('mcp__demo__echo');

        const checkpoint = await agent1.exportCheckpoint({ session: session1 });
        const agent2 = new HarnessAgent({
          harness: createAiSdk({
            tools: createAiSdkBuiltinTools({ toolSearch: true }),
          }),
          mcpServers: {
            demo: { url: mcpServer.url, deferLoading: true },
          },
          getSandboxSession: async () => sandboxSession,
        });
        const session2 = await agent2.createSession({
          resumeFrom: checkpoint,
          sandboxSession,
        });
        const turn2 = await agent2.generate({
          session: session2,
          prompt: 'Call echo with two without searching.',
        });

        expect(turn2.text).toBe('Second: echo:two');
        expect(getStepToolNames(calls[3])).toContain('mcp__demo__echo');
      } finally {
        restore();
        await mcpServer.close();
        await sandboxSession.destroy();
      }
    });
  });

  it('starts the turn before sandbox setup finishes so steering is accepted during slow onSession', async () => {
    const { restore } = installTestDefaultProvider({
      steps: [textStreamParts({ text: 'Done.' })],
    });
    const sandboxSession = await createJustBashNetworkSandboxSession({
      sandboxId: 'sandbox-slow-on-session',
    });
    const onSessionStarted = Promise.withResolvers<void>();
    const releaseOnSession = Promise.withResolvers<void>();

    try {
      const agent = new HarnessAgent({
        harness: createAiSdk(),
        sandboxConfig: {
          workDir: '.',
          onSession: async () => {
            onSessionStarted.resolve();
            await releaseOnSession.promise;
          },
          trustPolicy: {
            workDirAgentInstructions: true,
          },
        },
        getSandboxSession: async () => sandboxSession,
      });

      const session = await agent.createSession({ sandboxSession });
      const stream = await agent.stream({ session, prompt: 'Hello' });
      await onSessionStarted.promise;

      await expect(
        agent.steer({ session, prompt: 'Actually stop.' }),
      ).resolves.toMatchObject({ submissionId: expect.any(String) });

      releaseOnSession.resolve();
      expect(await stream.text).toBe('Done.');
    } finally {
      restore();
      await sandboxSession.destroy();
    }
  });

  it('merges HarnessAgent providerOptions per namespace while enforcing openai.store = false', async () => {
    const { calls, restore } = installTestDefaultProvider({
      steps: [textStreamParts({ text: 'Routed.' })],
    });

    const sandboxSession = await createJustBashNetworkSandboxSession();
    try {
      const agent = new HarnessAgent({
        harness: createAiSdk({
          defaultModel: 'openai/gpt-5',
          providerOptions: {
            gateway: { only: ['anthropic', 'bedrock'] },
            openai: { reasoningEffort: 'low' },
          },
        }),
        providerOptions: {
          gateway: { order: ['anthropic', 'bedrock'] },
          openai: { store: true, user: 'u-123' },
        },
        getSandboxSession: async () => sandboxSession,
      });

      const session = await agent.createSession({ sandboxSession });
      const result = await agent.generate({ session, prompt: 'Hello' });
      expect(result.text).toBe('Routed.');

      expect(calls).toHaveLength(1);
      expect(calls[0]?.options.providerOptions).toMatchObject({
        gateway: {
          only: ['anthropic', 'bedrock'],
          order: ['anthropic', 'bedrock'],
        },
        openai: {
          reasoningEffort: 'low',
          user: 'u-123',
          store: false,
        },
      });
    } finally {
      restore();
      await sandboxSession.destroy();
    }
  });
});
