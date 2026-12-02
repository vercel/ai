import type { HarnessV2BuiltinTool } from '@ai-sdk/harness';
import { HarnessAgent } from '@ai-sdk/harness/agent';
import { describe, expectTypeOf, it } from 'vitest';
import { aiSdk, createAiSdk } from './ai-sdk-harness';
import type {
  LoadSkillToolInput,
  LoadSkillToolOutput,
} from './ai-sdk-load-skill-tool';
import {
  createAiSdkBuiltinTools,
  type BashToolInput,
  type BashToolOutput,
  type ReadFileToolInput,
  type ReadFileToolOutput,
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
});
