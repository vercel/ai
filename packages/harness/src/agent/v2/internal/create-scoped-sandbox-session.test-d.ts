import type { Experimental_SandboxSession as SandboxSession } from '@ai-sdk/provider-utils';
import { expectTypeOf, test } from 'vitest';
import type { HarnessV2NetworkSandboxSession } from '../../../v2/harness-v2-network-sandbox-session';
import { createScopedSandboxSession } from './create-scoped-sandbox-session';

test('returns SandboxSession when given a plain SandboxSession', () => {
  const session = {} as SandboxSession;
  const scoped = createScopedSandboxSession({ session, workDir: '/workspace' });
  expectTypeOf(scoped).toEqualTypeOf<SandboxSession>();
});

test('strips extra non-network members from a plain SandboxSession subtype', () => {
  const session = {} as SandboxSession & {
    stop: () => Promise<void>;
    destroy: () => Promise<void>;
  };
  const scoped = createScopedSandboxSession({ session, workDir: '/workspace' });
  expectTypeOf(scoped).toEqualTypeOf<SandboxSession>();
});

test('returns HarnessV2NetworkSandboxSession when given a HarnessV2NetworkSandboxSession', () => {
  const session = {} as HarnessV2NetworkSandboxSession;
  const scoped = createScopedSandboxSession({ session, workDir: '/workspace' });
  expectTypeOf(scoped).toEqualTypeOf<HarnessV2NetworkSandboxSession>();
});

test('returns HarnessV2NetworkSandboxSession when given a HarnessV2NetworkSandboxSession subtype', () => {
  const session = {} as HarnessV2NetworkSandboxSession & {
    customExtra: () => void;
  };
  const scoped = createScopedSandboxSession({ session, workDir: '/workspace' });
  expectTypeOf(scoped).toEqualTypeOf<HarnessV2NetworkSandboxSession>();
});

test('preserves the union when given SandboxSession | HarnessV2NetworkSandboxSession', () => {
  const session = {} as SandboxSession | HarnessV2NetworkSandboxSession;
  const scoped = createScopedSandboxSession({ session, workDir: '/workspace' });
  expectTypeOf(scoped).toEqualTypeOf<
    SandboxSession | HarnessV2NetworkSandboxSession
  >();
});
