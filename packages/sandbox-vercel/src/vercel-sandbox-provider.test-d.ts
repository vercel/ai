import type { Experimental_SandboxProviderV4 } from '@ai-sdk/provider';
import { expectTypeOf, test } from 'vitest';
import {
  createVercelSandbox,
  vercelSandbox,
  type VercelSandboxProvider,
  type VercelSandboxProviderOptions,
} from './index';

test('vercelSandbox implements Experimental_SandboxProviderV4 and experimental_sandbox()', () => {
  expectTypeOf(vercelSandbox).toEqualTypeOf<VercelSandboxProvider>();
  expectTypeOf(vercelSandbox).toExtend<Experimental_SandboxProviderV4>();
  expectTypeOf(
    vercelSandbox.experimental_sandbox(),
  ).toEqualTypeOf<Experimental_SandboxProviderV4>();
  expectTypeOf(createVercelSandbox()).toEqualTypeOf<VercelSandboxProvider>();
});

test('VercelSandboxProviderOptions does not accept credential fields', () => {
  const valid: VercelSandboxProviderOptions = {
    name: 'my-sandbox',
    runtime: 'node24',
    region: 'iad1',
    resources: { vcpus: 4 },
  };
  expectTypeOf(valid).toEqualTypeOf<VercelSandboxProviderOptions>();

  const disallowed: VercelSandboxProviderOptions = {
    // @ts-expect-error credentials belong on createVercelSandbox(settings)
    token: 'tok',
  };
  const disallowedTeam: VercelSandboxProviderOptions = {
    // @ts-expect-error credentials belong on createVercelSandbox(settings)
    teamId: 'team',
  };
  const disallowedProject: VercelSandboxProviderOptions = {
    // @ts-expect-error credentials belong on createVercelSandbox(settings)
    projectId: 'proj',
  };
  void disallowed;
  void disallowedTeam;
  void disallowedProject;
});
