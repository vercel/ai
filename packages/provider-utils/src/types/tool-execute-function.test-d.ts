import { describe, expectTypeOf, it } from 'vitest';
import type { Context } from './context';
import type { ModelMessage } from './model-message';
import type { ProviderOptions } from './provider-options';
import type { SandboxWorkspace } from './sandbox';
import type {
  ToolExecuteFunction,
  ToolExecutionOptions,
} from './tool-execute-function';

describe('tool execute function types', () => {
  it('should include execution metadata and typed context', () => {
    expectTypeOf<ToolExecutionOptions<{ requestId: string }>>().toEqualTypeOf<{
      toolCallId: string;
      messages: ModelMessage[];
      abortSignal?: AbortSignal;
      context: { requestId: string };
      experimental_sandboxWorkspace?: SandboxWorkspace;
    }>();
  });

  it('should include abort signal and providerOptions in sandbox workspace run options', () => {
    expectTypeOf<Parameters<SandboxWorkspace['run']>[0]>().toEqualTypeOf<{
      readonly command: string;
      readonly workingDirectory?: string;
      readonly env?: Readonly<Record<string, string>>;
      readonly abortSignal?: AbortSignal;
      readonly providerOptions?: ProviderOptions;
    }>();
  });

  it('should type the input, output, and execution options', () => {
    expectTypeOf<
      ToolExecuteFunction<{ city: string }, { temperature: number }, Context>
    >().toEqualTypeOf<
      (
        input: { city: string },
        options: ToolExecutionOptions<Context>,
      ) =>
        | AsyncIterable<{ temperature: number }>
        | PromiseLike<{ temperature: number }>
        | { temperature: number }
    >();
  });
});
