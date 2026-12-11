import type { Experimental_SandboxProviderV4 } from '@ai-sdk/provider';
import { expectTypeOf, test } from 'vitest';
import {
  createVercelSandbox,
  vercelSandbox,
  type VercelSandboxProvider,
} from './index';

test('vercelSandbox implements Experimental_SandboxProviderV4 and experimental_sandbox()', () => {
  expectTypeOf(vercelSandbox).toEqualTypeOf<VercelSandboxProvider>();
  expectTypeOf(vercelSandbox).toExtend<Experimental_SandboxProviderV4>();
  expectTypeOf(
    vercelSandbox.experimental_sandbox(),
  ).toEqualTypeOf<Experimental_SandboxProviderV4>();
  expectTypeOf(createVercelSandbox()).toEqualTypeOf<VercelSandboxProvider>();
});
