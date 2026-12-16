import { expectTypeOf, test } from 'vitest';
import type {
  Experimental_Sandbox,
  Experimental_SandboxAddRequestTransformationsOptions,
  Experimental_SandboxCallOptions,
  Experimental_SandboxGetPortEndpointOptions,
  Experimental_SandboxNetworkPolicy,
  Experimental_SandboxPortEndpoint,
  Experimental_SandboxProcess,
  Experimental_SandboxReadBinaryFileOptions,
  Experimental_SandboxReadFileEntry,
  Experimental_SandboxReadFileOptions,
  Experimental_SandboxReadFilesOptions,
  Experimental_SandboxReadTextFileOptions,
  Experimental_SandboxRequestTransformation,
  Experimental_SandboxRunOptions,
  Experimental_SandboxRunResult,
  Experimental_SandboxSetNetworkPolicyOptions,
  Experimental_SandboxSpawnOptions,
  Experimental_SandboxSpawnOptionsWithoutStdin,
  Experimental_SandboxSpawnOptionsWithStdin,
  Experimental_SandboxStatus,
  Experimental_SandboxTemplate,
  Experimental_SandboxWorkspace,
  Experimental_SandboxWriteFile,
  Experimental_SandboxWriteFilesOptions,
  Experimental_WritableSandboxProcess,
} from '../index';
import type { ProviderOptions } from './provider-options';
import type {
  Sandbox,
  SandboxAddRequestTransformationsOptions,
  SandboxCallOptions,
  SandboxGetPortEndpointOptions,
  SandboxNetworkPolicy,
  SandboxPortEndpoint,
  SandboxProcess,
  SandboxReadBinaryFileOptions,
  SandboxReadFileEntry,
  SandboxReadFileOptions,
  SandboxReadFilesOptions,
  SandboxReadTextFileOptions,
  SandboxRequestTransformation,
  SandboxRunOptions,
  SandboxRunResult,
  SandboxSetNetworkPolicyOptions,
  SandboxSpawnOptions,
  SandboxSpawnOptionsWithoutStdin,
  SandboxSpawnOptionsWithStdin,
  SandboxStatus,
  SandboxTemplate,
  SandboxWorkspace,
  SandboxWriteFile,
  SandboxWriteFilesOptions,
  WritableSandboxProcess,
} from './sandbox';

test('sandbox types are exported experimentally', () => {
  expectTypeOf<Experimental_Sandbox>().toEqualTypeOf<Sandbox>();
  expectTypeOf<Experimental_SandboxWorkspace>().toEqualTypeOf<SandboxWorkspace>();
  expectTypeOf<Experimental_SandboxStatus>().toEqualTypeOf<SandboxStatus>();
  expectTypeOf<Experimental_SandboxCallOptions>().toEqualTypeOf<SandboxCallOptions>();
  expectTypeOf<Experimental_SandboxNetworkPolicy>().toEqualTypeOf<SandboxNetworkPolicy>();
  expectTypeOf<Experimental_SandboxRequestTransformation>().toEqualTypeOf<SandboxRequestTransformation>();
  expectTypeOf<Experimental_SandboxPortEndpoint>().toEqualTypeOf<SandboxPortEndpoint>();
  expectTypeOf<Experimental_SandboxProcess>().toEqualTypeOf<SandboxProcess>();
  expectTypeOf<Experimental_WritableSandboxProcess>().toEqualTypeOf<WritableSandboxProcess>();
  expectTypeOf<Experimental_SandboxSpawnOptions>().toEqualTypeOf<SandboxSpawnOptions>();
  expectTypeOf<Experimental_SandboxSpawnOptionsWithStdin>().toEqualTypeOf<SandboxSpawnOptionsWithStdin>();
  expectTypeOf<Experimental_SandboxSpawnOptionsWithoutStdin>().toEqualTypeOf<SandboxSpawnOptionsWithoutStdin>();
  expectTypeOf<Experimental_SandboxRunOptions>().toEqualTypeOf<SandboxRunOptions>();
  expectTypeOf<Experimental_SandboxRunResult>().toEqualTypeOf<SandboxRunResult>();
  expectTypeOf<Experimental_SandboxReadFilesOptions>().toEqualTypeOf<SandboxReadFilesOptions>();
  expectTypeOf<Experimental_SandboxReadFileEntry>().toEqualTypeOf<SandboxReadFileEntry>();
  expectTypeOf<Experimental_SandboxReadFileOptions>().toEqualTypeOf<SandboxReadFileOptions>();
  expectTypeOf<Experimental_SandboxReadBinaryFileOptions>().toEqualTypeOf<SandboxReadBinaryFileOptions>();
  expectTypeOf<Experimental_SandboxReadTextFileOptions>().toEqualTypeOf<SandboxReadTextFileOptions>();
  expectTypeOf<Experimental_SandboxWriteFile>().toEqualTypeOf<SandboxWriteFile>();
  expectTypeOf<Experimental_SandboxWriteFilesOptions>().toEqualTypeOf<SandboxWriteFilesOptions>();
  expectTypeOf<Experimental_SandboxGetPortEndpointOptions>().toEqualTypeOf<SandboxGetPortEndpointOptions>();
  expectTypeOf<Experimental_SandboxSetNetworkPolicyOptions>().toEqualTypeOf<SandboxSetNetworkPolicyOptions>();
  expectTypeOf<Experimental_SandboxAddRequestTransformationsOptions>().toEqualTypeOf<SandboxAddRequestTransformationsOptions>();
  expectTypeOf<Experimental_SandboxTemplate>().toEqualTypeOf<SandboxTemplate>();
});

test('Sandbox exposes id, workspace, lifecycle, and configuration methods', () => {
  expectTypeOf<Sandbox['id']>().toEqualTypeOf<string | undefined>();
  expectTypeOf<Sandbox['workspace']>().toEqualTypeOf<SandboxWorkspace>();
  expectTypeOf<
    Awaited<ReturnType<Sandbox['getStatus']>>
  >().toEqualTypeOf<SandboxStatus>();
  expectTypeOf<Awaited<ReturnType<Sandbox['stop']>>>().toEqualTypeOf<void>();
  expectTypeOf<Awaited<ReturnType<Sandbox['resume']>>>().toEqualTypeOf<void>();
  expectTypeOf<Awaited<ReturnType<Sandbox['delete']>>>().toEqualTypeOf<void>();
  expectTypeOf<
    Parameters<Sandbox['getPortEndpoint']>[0]
  >().toEqualTypeOf<SandboxGetPortEndpointOptions>();
  expectTypeOf<
    Parameters<Sandbox['setNetworkPolicy']>[0]
  >().toEqualTypeOf<SandboxSetNetworkPolicyOptions>();
  expectTypeOf<
    Parameters<Sandbox['addRequestTransformations']>[0]
  >().toEqualTypeOf<SandboxAddRequestTransformationsOptions>();
});

test('SandboxWorkspace methods use their named options types', () => {
  expectTypeOf<
    Parameters<SandboxWorkspace['run']>[0]
  >().toEqualTypeOf<SandboxRunOptions>();
  expectTypeOf<
    Awaited<ReturnType<SandboxWorkspace['run']>>
  >().toEqualTypeOf<SandboxRunResult>();
  expectTypeOf<
    Parameters<SandboxWorkspace['readFiles']>[0]
  >().toEqualTypeOf<SandboxReadFilesOptions>();
  expectTypeOf<
    Parameters<SandboxWorkspace['readFile']>[0]
  >().toEqualTypeOf<SandboxReadFileOptions>();
  expectTypeOf<
    Parameters<SandboxWorkspace['readBinaryFile']>[0]
  >().toEqualTypeOf<SandboxReadBinaryFileOptions>();
  expectTypeOf<
    Parameters<SandboxWorkspace['readTextFile']>[0]
  >().toEqualTypeOf<SandboxReadTextFileOptions>();
  expectTypeOf<
    Parameters<SandboxWorkspace['writeFiles']>[0]
  >().toEqualTypeOf<SandboxWriteFilesOptions>();
});

test('run options omit stdin and support providerOptions and abortSignal', () => {
  expectTypeOf<SandboxRunOptions>().toEqualTypeOf<{
    readonly command: string;
    readonly workingDirectory?: string;
    readonly env?: Readonly<Record<string, string>>;
    readonly abortSignal?: AbortSignal;
    readonly providerOptions?: ProviderOptions;
  }>();
  expectTypeOf<SandboxRunOptions>().not.toHaveProperty('stdin');
});

test('readTextFile supports optional encoding, startLine, and endLine', () => {
  expectTypeOf<SandboxReadTextFileOptions>().toEqualTypeOf<
    SandboxReadFileOptions & {
      readonly encoding?: string;
      readonly startLine?: number;
      readonly endLine?: number;
    }
  >();
});

test('spawn option types expose pipe/ignore stdin variants', () => {
  expectTypeOf<{
    command: string;
  }>().toExtend<SandboxSpawnOptionsWithoutStdin>();
  expectTypeOf<{
    command: string;
    stdin: 'ignore';
  }>().toExtend<SandboxSpawnOptionsWithoutStdin>();
  expectTypeOf<{
    command: string;
    stdin: 'pipe';
  }>().not.toExtend<SandboxSpawnOptionsWithoutStdin>();
  expectTypeOf<{
    command: string;
    stdin: 'pipe';
  }>().toExtend<SandboxSpawnOptionsWithStdin>();
  expectTypeOf<{
    command: string;
  }>().not.toExtend<SandboxSpawnOptionsWithStdin>();
});

test('SandboxProcess exposes exited promise and streams', () => {
  expectTypeOf<SandboxProcess['stdin']>().toEqualTypeOf<
    WritableStream<Uint8Array> | undefined
  >();
  expectTypeOf<WritableSandboxProcess['stdin']>().toEqualTypeOf<
    WritableStream<Uint8Array>
  >();
  expectTypeOf<SandboxProcess['stdout']>().toEqualTypeOf<
    ReadableStream<Uint8Array>
  >();
  expectTypeOf<SandboxProcess['stderr']>().toEqualTypeOf<
    ReadableStream<Uint8Array>
  >();
  expectTypeOf<SandboxProcess['exited']>().toEqualTypeOf<
    Promise<{ exitCode: number }>
  >();
  expectTypeOf<
    Awaited<ReturnType<SandboxProcess['kill']>>
  >().toEqualTypeOf<void>();
});
