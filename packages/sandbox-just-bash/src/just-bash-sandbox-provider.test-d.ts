import type { Experimental_SandboxProviderV4 } from '@ai-sdk/provider';
import { expectTypeOf, test } from 'vitest';
import {
  createJustBashSandbox,
  justBashSandbox,
  type JustBashSandboxProvider,
} from './index';

test('justBashSandbox implements Experimental_SandboxProviderV4 and experimental_sandbox()', () => {
  expectTypeOf(justBashSandbox).toEqualTypeOf<JustBashSandboxProvider>();
  expectTypeOf(justBashSandbox).toExtend<Experimental_SandboxProviderV4>();
  expectTypeOf(
    justBashSandbox.experimental_sandbox(),
  ).toEqualTypeOf<Experimental_SandboxProviderV4>();
  expectTypeOf(
    createJustBashSandbox(),
  ).toEqualTypeOf<JustBashSandboxProvider>();
});
