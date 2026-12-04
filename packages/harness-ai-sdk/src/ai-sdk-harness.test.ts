import { HarnessAgent } from '@ai-sdk/harness/agent';
import { createJustBashNetworkSandboxSession } from '@ai-sdk/sandbox-just-bash';
import { jsonSchema } from '@ai-sdk/provider-utils';
import { describe, expect, it } from 'vitest';
import { aiSdk, createAiSdk, DEFAULT_AI_SDK_MODEL_ID } from './ai-sdk-harness';
import { createAiSdkBuiltinTools } from './builtin-tools';
import { installTestDefaultProvider, textStreamParts } from './test-helpers';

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
});
