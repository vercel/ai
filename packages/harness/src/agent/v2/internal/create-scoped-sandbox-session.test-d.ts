import type {
  Experimental_Sandbox as Sandbox,
  Experimental_SandboxWorkspace as SandboxWorkspace,
} from '@ai-sdk/provider-utils';
import { expectTypeOf, test } from 'vitest';
import {
  createScopedSandboxSession,
  createScopedSandboxWorkspace,
} from './create-scoped-sandbox-session';

test('returns Sandbox when given a Sandbox', () => {
  const sandbox = {} as Sandbox;
  const scoped = createScopedSandboxSession({
    sandbox,
    workDir: '/workspace',
  });
  expectTypeOf(scoped).toEqualTypeOf<Sandbox>();
});

test('strips extra non-Sandbox members from a Sandbox subtype', () => {
  const sandbox = {} as Sandbox & {
    customExtra: () => void;
  };
  const scoped = createScopedSandboxSession({
    sandbox,
    workDir: '/workspace',
  });
  expectTypeOf(scoped).toEqualTypeOf<Sandbox>();
});

test('returns SandboxWorkspace when given a SandboxWorkspace', () => {
  const workspace = {} as SandboxWorkspace;
  const scoped = createScopedSandboxWorkspace({
    workspace,
    workDir: '/workspace',
  });
  expectTypeOf(scoped).toEqualTypeOf<SandboxWorkspace>();
});
