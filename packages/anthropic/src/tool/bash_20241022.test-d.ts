import type {
  InferToolOutput,
  ProviderDefinedTool,
} from '@ai-sdk/provider-utils';
import { describe, expectTypeOf, it } from 'vitest';
import { bash_20241022 } from './bash_20241022';

type BashInput = {
  command: string;
  restart?: boolean;
};

type BashDefaultOutput = {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
};

describe('bash_20241022 tool type', () => {
  it('uses the sandbox command result output by default', () => {
    const bashTool = bash_20241022();

    expectTypeOf(bashTool).toExtend<
      ProviderDefinedTool<BashInput, BashDefaultOutput, {}>
    >();
    expectTypeOf<
      InferToolOutput<typeof bashTool>
    >().toEqualTypeOf<BashDefaultOutput>();
  });

  it('allows disabling the default execute function', () => {
    const bashTool = bash_20241022({
      execute: null,
    });

    expectTypeOf(bashTool).toExtend<
      ProviderDefinedTool<BashInput, never, {}>
    >();
    expectTypeOf(bashTool.execute).toEqualTypeOf<undefined>();
  });

  it('infers custom execute output', () => {
    const bashTool = bash_20241022({
      execute: async (
        { command, restart },
        { experimental_sandboxWorkspace: workspace },
      ) => {
        expectTypeOf(command).toEqualTypeOf<string>();
        expectTypeOf(restart).toEqualTypeOf<boolean | undefined>();
        expectTypeOf(workspace).not.toEqualTypeOf<undefined>();

        return {
          command,
          restarted: restart ?? false,
        };
      },
    });

    expectTypeOf<InferToolOutput<typeof bashTool>>().toEqualTypeOf<{
      command: string;
      restarted: boolean;
    }>();
  });
});
