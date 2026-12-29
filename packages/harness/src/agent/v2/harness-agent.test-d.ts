import { tool } from '@ai-sdk/provider-utils';
import { Output } from 'ai';
import { describe, expectTypeOf, test } from 'vitest';
import { z } from 'zod/v4';
import type { HarnessV2 } from '../../v2/harness-v2';
import type { HarnessV2BuiltinTool } from '../../v2/harness-v2-builtin-tool';
import type { HarnessSandboxTemplate } from '../create-harness-sandbox-template';
import type { HarnessAgentSandboxSessionResolver } from './harness-agent-session';
import {
  HarnessAgent,
  type HarnessAgentDriveOutcome,
  type HarnessAgentReadStreamEnd,
  type HarnessAgentReadStreamStart,
  type HarnessAgentWithdrawResult,
} from './harness-agent';

declare const harness: HarnessV2<{
  writeFile: HarnessV2BuiltinTool<{ path: string }>;
}>;
declare const getSandboxSession: HarnessAgentSandboxSessionResolver;

describe('HarnessAgent v2 tool types', () => {
  test('includes built-in and user tools', () => {
    const agent = new HarnessAgent({
      harness,
      getSandboxSession,
      tools: { weather: tool({ inputSchema: z.object({ city: z.string() }) }) },
    });

    expectTypeOf(agent.tools).toHaveProperty('writeFile');
    expectTypeOf(agent.tools).toHaveProperty('weather');
  });

  test('rejects user tools with the names of built-in tools', () => {
    new HarnessAgent({
      harness,
      getSandboxSession,
      tools: {
        // @ts-expect-error a user tool cannot have the name of a built-in tool
        writeFile: tool({ inputSchema: z.object({ path: z.string() }) }),
      },
    });
  });

  test('exposes prompt, cancel, withdraw, drive, and readStream start/end types', () => {
    const agent = new HarnessAgent({
      harness,
      getSandboxSession,
    });

    expectTypeOf(agent.prompt).returns.toEqualTypeOf<
      Promise<{ readonly submissionId: string }>
    >();
    expectTypeOf(agent.cancel).returns.toEqualTypeOf<
      Promise<{ readonly submissionId: string }>
    >();
    expectTypeOf(agent.pause).returns.toEqualTypeOf<Promise<void>>();
    expectTypeOf(agent.continue).returns.toEqualTypeOf<Promise<void>>();
    expectTypeOf(agent.withdraw).returns.toEqualTypeOf<
      Promise<HarnessAgentWithdrawResult>
    >();
    expectTypeOf(agent.drive).returns.toEqualTypeOf<
      Promise<HarnessAgentDriveOutcome>
    >();
    expectTypeOf<HarnessAgentWithdrawResult>().toEqualTypeOf<
      'withdrawn' | 'already-delivered'
    >();
    expectTypeOf<HarnessAgentDriveOutcome>().toEqualTypeOf<'ran' | 'skipped'>();
    expectTypeOf<
      Parameters<typeof agent.readStream>[0]['start']
    >().toEqualTypeOf<HarnessAgentReadStreamStart | undefined>();
    expectTypeOf<Parameters<typeof agent.readStream>[0]['end']>().toEqualTypeOf<
      HarnessAgentReadStreamEnd | undefined
    >();
  });

  test('infers structured output types on generate() and stream()', () => {
    const agent = new HarnessAgent({
      harness,
      getSandboxSession,
      output: Output.object({
        schema: z.object({ name: z.string(), servings: z.number() }),
      }),
    });

    expectTypeOf<
      Awaited<ReturnType<typeof agent.generate>>['output']
    >().toEqualTypeOf<{ name: string; servings: number }>();
    expectTypeOf<
      Awaited<ReturnType<typeof agent.stream>>['output']
    >().toEqualTypeOf<PromiseLike<{ name: string; servings: number }>>();
  });

  test('infers callOptionsSchema, prepareCall reasoning/mcpServers, and runtimeContext types', () => {
    type RuntimeContext = { tenantId: string };
    const runtimeContext: RuntimeContext = { tenantId: 'default' };
    const agent = new HarnessAgent({
      harness,
      getSandboxSession,
      runtimeContext,
      callOptionsSchema: z.object({
        tenantId: z.string(),
        reasoning: z.enum(['low', 'high']),
      }),
      prepareCall: ({
        options,
        reasoning,
        mcpServers,
        runtimeContext,
        ...rest
      }) => {
        expectTypeOf(options).toEqualTypeOf<{
          tenantId: string;
          reasoning: 'low' | 'high';
        }>();
        expectTypeOf(runtimeContext).toEqualTypeOf<
          RuntimeContext | undefined
        >();
        return {
          ...rest,
          reasoning: options.reasoning ?? reasoning,
          mcpServers,
          runtimeContext: { tenantId: options.tenantId },
        };
      },
    });

    expectTypeOf<
      Parameters<typeof agent.prompt>[0]['options']
    >().toEqualTypeOf<{ tenantId: string; reasoning: 'low' | 'high' }>();
    expectTypeOf<
      Awaited<ReturnType<typeof agent.generate>>['finalStep']['runtimeContext']
    >().toEqualTypeOf<RuntimeContext>();
  });

  test('types activeTools and inactiveTools on constructor and prepareCall', () => {
    const weather = tool({ inputSchema: z.object({ city: z.string() }) });
    new HarnessAgent({
      harness,
      getSandboxSession,
      tools: { weather },
      activeTools: ['weather', 'writeFile'],
      prepareCall: ({ activeTools, inactiveTools, ...rest }) => {
        expectTypeOf(activeTools).toEqualTypeOf<
          ReadonlyArray<'writeFile' | 'weather'> | undefined
        >();
        expectTypeOf(inactiveTools).toEqualTypeOf<
          ReadonlyArray<'writeFile' | 'weather'> | undefined
        >();
        return {
          ...rest,
          activeTools: undefined,
          inactiveTools: ['writeFile'],
        };
      },
    });
  });

  test('passes getSandboxTemplate into getSandboxSession while remaining backward compatible', () => {
    new HarnessAgent({
      harness,
      getSandboxSession: async ({
        sandboxId,
        abortSignal,
        getSandboxTemplate,
      }) => {
        expectTypeOf(sandboxId).toEqualTypeOf<string>();
        expectTypeOf(abortSignal).toEqualTypeOf<AbortSignal>();
        expectTypeOf(getSandboxTemplate).toEqualTypeOf<
          () => Promise<HarnessSandboxTemplate | undefined>
        >();
        return getSandboxSession({
          sandboxId,
          abortSignal,
          getSandboxTemplate,
        });
      },
    });

    new HarnessAgent({
      harness,
      getSandboxSession: ({ sandboxId }) =>
        getSandboxSession({
          sandboxId,
          abortSignal: new AbortController().signal,
          getSandboxTemplate: async () => undefined,
        }),
    });
  });
});
