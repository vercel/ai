import type {
  Experimental_SandboxProviderV4 as SandboxProviderV4,
  ProviderV4,
} from '@ai-sdk/provider';
import type { Experimental_Sandbox as Sandbox } from '@ai-sdk/provider-utils';
import { expectTypeOf, test } from 'vitest';
import {
  experimental_createSandbox,
  type experimental_getSandbox,
  type experimental_lazySandbox,
  type experimental_listSandboxes,
} from './index';

test('eager sandbox functions narrow id to string, while lazySandbox leaves id string | undefined', () => {
  expectTypeOf<
    Awaited<ReturnType<typeof experimental_createSandbox>>['id']
  >().toEqualTypeOf<string>();
  expectTypeOf<
    Awaited<ReturnType<typeof experimental_getSandbox>>['id']
  >().toEqualTypeOf<string>();
  expectTypeOf<
    Awaited<ReturnType<typeof experimental_listSandboxes>>[number]['id']
  >().toEqualTypeOf<string>();
  expectTypeOf<
    ReturnType<typeof experimental_lazySandbox>
  >().toEqualTypeOf<Sandbox>();
  expectTypeOf<
    ReturnType<typeof experimental_lazySandbox>['id']
  >().toEqualTypeOf<string | undefined>();
});

test('createSandbox accepts ProviderV4 or SandboxProviderV4 and rejects both template and snapshotId', () => {
  const provider = {} as ProviderV4;
  const sandboxProvider = {} as SandboxProviderV4;

  void experimental_createSandbox({ provider });
  void experimental_createSandbox({ provider: sandboxProvider });
  void experimental_createSandbox({
    provider: sandboxProvider,
    snapshotId: 'snap-1',
  });
  void experimental_createSandbox({
    provider: sandboxProvider,
    template: { identity: 'tpl', prepare: async () => {} },
  });

  // @ts-expect-error template and snapshotId are mutually exclusive
  void experimental_createSandbox({
    provider: sandboxProvider,
    template: { identity: 'tpl', prepare: async () => {} },
    snapshotId: 'snap-1',
  });
});
