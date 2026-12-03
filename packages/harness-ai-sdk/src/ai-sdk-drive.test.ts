import { HarnessAgent } from '@ai-sdk/harness/agent';
import { createJustBashNetworkSandboxSession } from '@ai-sdk/sandbox-just-bash';
import {
  Output,
  isStepCount,
  tool,
  type ToolApprovalRequestOutput,
  type ToolSet,
} from 'ai';
import { describe, expect, it } from 'vitest';
import { z } from 'zod/v4';
import { createAiSdk } from './ai-sdk-harness';
import { createAiSdkBuiltinTools } from './builtin-tools';
import {
  createTestMcpServer,
  installTestDefaultProvider,
  textStreamParts,
  toolCallStreamParts,
} from './test-helpers';

describe('AiSdkDrive integration', () => {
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
});
