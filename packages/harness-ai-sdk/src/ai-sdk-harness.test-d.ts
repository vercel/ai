import type { HarnessV2BuiltinTool } from '@ai-sdk/harness';
import { HarnessAgent } from '@ai-sdk/harness/agent';
import { Output, tool, ToolLoopAgent } from 'ai';
import { describe, expectTypeOf, it } from 'vitest';
import { z } from 'zod/v4';
import { aiSdk, createAiSdk } from './ai-sdk-harness';
import type {
  LoadSkillToolInput,
  LoadSkillToolOutput,
} from './ai-sdk-load-skill-tool';
import {
  createAiSdkBuiltinTools,
  createAiSdkToolSearchTool,
  type BashToolInput,
  type BashToolOutput,
  type ReadFileToolInput,
  type ReadFileToolOutput,
  type ToolSearchToolInput,
  type ToolSearchToolOutput,
  type WriteFileToolInput,
  type WriteFileToolOutput,
} from './builtin-tools';

describe('createAiSdk type inference', () => {
  it('types loadSkill on default aiSdk harness', () => {
    expectTypeOf(aiSdk.builtinTools.loadSkill).toMatchTypeOf<
      HarnessV2BuiltinTool<LoadSkillToolInput, LoadSkillToolOutput>
    >();
  });

  it('infers custom built-in tools from createAiSdkBuiltinTools()', () => {
    const harness = createAiSdk({
      tools: createAiSdkBuiltinTools(),
    });

    expectTypeOf(harness.builtinTools.bash).toMatchTypeOf<
      HarnessV2BuiltinTool<BashToolInput, BashToolOutput>
    >();
    expectTypeOf(harness.builtinTools.readFile).toMatchTypeOf<
      HarnessV2BuiltinTool<ReadFileToolInput, ReadFileToolOutput>
    >();
    expectTypeOf(harness.builtinTools.writeFile).toMatchTypeOf<
      HarnessV2BuiltinTool<WriteFileToolInput, WriteFileToolOutput>
    >();
    expectTypeOf(harness.builtinTools.loadSkill).toMatchTypeOf<
      HarnessV2BuiltinTool<LoadSkillToolInput, LoadSkillToolOutput>
    >();

    const agent = new HarnessAgent({
      harness,
      getSandboxSession: async () => {
        throw new Error('unused');
      },
    });

    expectTypeOf(agent.tools).toHaveProperty('bash');
    expectTypeOf(agent.tools).toHaveProperty('readFile');
    expectTypeOf(agent.tools).toHaveProperty('writeFile');
    expectTypeOf(agent.tools).toHaveProperty('loadSkill');
  });

  it('infers optional toolSearch from createAiSdkBuiltinTools({ toolSearch: true }) and createAiSdkToolSearchTool()', () => {
    const withFlag = createAiSdk({
      tools: createAiSdkBuiltinTools({ toolSearch: true }),
    });
    expectTypeOf(withFlag.builtinTools.toolSearch).toMatchTypeOf<
      HarnessV2BuiltinTool<ToolSearchToolInput, ToolSearchToolOutput>
    >();

    const standalone = createAiSdk({
      tools: {
        searchTools: createAiSdkToolSearchTool({ maxResults: 3 }),
      },
    });
    expectTypeOf(standalone.builtinTools.searchTools).toMatchTypeOf<
      HarnessV2BuiltinTool<ToolSearchToolInput, ToolSearchToolOutput>
    >();
  });

  it('infers loadSkill when created from a ToolLoopAgent without tools', () => {
    const sourceAgent = new ToolLoopAgent({
      model: 'openai/gpt-5',
    });
    const harness = createAiSdk({ agent: sourceAgent });

    expectTypeOf(harness.builtinTools.loadSkill).toMatchTypeOf<
      HarnessV2BuiltinTool<LoadSkillToolInput, LoadSkillToolOutput>
    >();
  });

  it('infers built-in tools from a ToolLoopAgent instance', () => {
    const sourceAgent = new ToolLoopAgent({
      id: 'coder',
      model: 'openai/gpt-5',
      tools: {
        ...createAiSdkBuiltinTools(),
        greet: tool({
          inputSchema: z.object({ name: z.string() }),
          outputSchema: z.object({ message: z.string() }),
          execute: async ({ name }) => ({ message: `Hello ${name}` }),
        }),
      },
    });

    const harness = createAiSdk({
      agent: sourceAgent,
      harnessId: 'custom-coder',
      defaultModel: 'anthropic/claude-sonnet-4.6',
    });

    expectTypeOf(harness.builtinTools.bash).toMatchTypeOf<
      HarnessV2BuiltinTool<BashToolInput, BashToolOutput>
    >();
    expectTypeOf(harness.builtinTools.greet).toMatchTypeOf<
      HarnessV2BuiltinTool<{ name: string }, { message: string }>
    >();
    expectTypeOf(harness.builtinTools.loadSkill).toMatchTypeOf<
      HarnessV2BuiltinTool<LoadSkillToolInput, LoadSkillToolOutput>
    >();

    const durableAgent = new HarnessAgent({
      harness,
      getSandboxSession: async () => {
        throw new Error('unused');
      },
    });

    expectTypeOf(durableAgent.tools).toHaveProperty('bash');
    expectTypeOf(durableAgent.tools).toHaveProperty('greet');
    expectTypeOf(durableAgent.tools).toHaveProperty('loadSkill');
  });

  it('rejects mixing agent with settings options and rejects incompatible ToolLoopAgent generics', () => {
    const sourceAgent = new ToolLoopAgent({
      model: 'openai/gpt-5',
    });

    createAiSdk({
      agent: sourceAgent,
      // @ts-expect-error - cannot mix agent with settings options
      instructions: 'not allowed',
    });

    const agentWithCallOptions = new ToolLoopAgent({
      model: 'openai/gpt-5',
      callOptionsSchema: z.object({ userId: z.string() }),
    });
    createAiSdk({
      // @ts-expect-error - ToolLoopAgent with callOptionsSchema is not supported
      agent: agentWithCallOptions,
    });

    const agentWithOutput = new ToolLoopAgent({
      model: 'openai/gpt-5',
      output: Output.object({ schema: z.object({ answer: z.string() }) }),
    });
    createAiSdk({
      // @ts-expect-error - ToolLoopAgent with structured output is not supported
      agent: agentWithOutput,
    });
  });
});
