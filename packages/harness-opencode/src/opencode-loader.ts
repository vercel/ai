import * as nodeModule from 'node:module';
import type { OpenCode } from '@opencode/client';
import type { Bus } from '@opencode/core/bus';
import type { ConfigPluginSource } from '@opencode/core/config/plugin/source';
import type { Database } from '@opencode/core/database/database';
import type { Environment } from '@opencode/core/environment/index';
import type { EnvironmentUnavailable } from '@opencode/core/environment/unavailable';
import type { FileSystem as CoreFileSystem } from '@opencode/core/filesystem';
import type { FileSystemSearch } from '@opencode/core/filesystem/search';
import type { InstructionDiscovery } from '@opencode/core/instruction-discovery';
import type { InstructionBuiltIns } from '@opencode/core/instructions/builtins';
import type { SdkPlugins } from '@opencode/core/plugin/sdk';
import type { ProjectTable } from '@opencode/core/project/sql';
import type { Pty } from '@opencode/core/pty';
import type { Ripgrep } from '@opencode/core/ripgrep';
import type { RipgrepBinary } from '@opencode/core/ripgrep/binary';
import type { InstructionBlobTable } from '@opencode/core/session/sql';
import type { ShellSelect } from '@opencode/core/shell/select';
import type { Skill } from '@opencode/core/skill';
import type { Snapshot } from '@opencode/core/snapshot';
import type { ToolOutput } from '@opencode/core/tool-output';
import type { Vcs } from '@opencode/core/vcs';
import type { Tool } from '@opencode/schema/tool';
import type { createEmbeddedRoutes } from '@opencode/server/routes';
import type { CrossSpawnSpawner } from '@opencode/util/cross-spawn-spawner';
import type { LayerNodePlatform } from '@opencode/util/effect/app-node-platform';
import type { Global } from '@opencode/util/global';
import type {
  Context,
  Effect,
  FileSystem as PlatformFileSystem,
  Layer,
  Logger,
  ManagedRuntime,
  PlatformError,
  References,
  Sink,
  Stream,
} from 'effect';
import type { HttpEffect, HttpRouter, HttpServer } from 'effect/http';
import type * as ChildProcessSpawner from 'effect/process/ChildProcessSpawner';

let compatRegistered = false;

const FLOCK_COMPAT_LOADER_SOURCE = `
export async function load(url, context, nextLoad) {
  const result = await nextLoad(url, context);
  if (url.endsWith('/@opencode/util/dist/flock.js') && result.source) {
    const source = typeof result.source === 'string'
      ? result.source
      : Buffer.from(result.source).toString('utf8');
    const patched = source.replace(
      /await using _ = await acquire\\(key, input\\);\\s*([\\s\\S]*?)return await fn\\(\\);/,
      'const _ = await acquire(key, input); try { $1return await fn(); } finally { await _[Symbol.asyncDispose](); }',
    );
    return { ...result, source: patched };
  }
  return result;
}
`;

/**
 * Registers an async `node:module` load hook on Node.js < 24 to desugar the
 * untranspiled `await using` statement in `@opencode/util/dist/flock.js`.
 *
 * `@opencode/util` (since 2.0.0) ships raw `await using` in `dist/flock.js`,
 * which is transitively imported by `@opencode/util/global` when OpenCode
 * loads. Because TC39 Explicit Resource Management was enabled by default in
 * Node.js 24, importing OpenCode fails to parse on Node.js 22 without this
 * hook. The hook is a no-op on Node.js 24+ and can be removed once Node.js 22
 * support is dropped or `@opencode/util` stops emitting raw `await using`.
 */
export function registerOpenCodeNodeCompat(): void {
  if (compatRegistered) {
    return;
  }
  compatRegistered = true;

  const majorVersion = Number(process.versions.node.split('.')[0]);
  if (!Number.isFinite(majorVersion) || majorVersion >= 24) {
    return;
  }

  if (typeof nodeModule.register !== 'function') {
    return;
  }

  nodeModule.register(
    `data:text/javascript,${encodeURIComponent(FLOCK_COMPAT_LOADER_SOURCE)}`,
  );
}

/**
 * Dynamically loaded OpenCode and Effect runtime modules.
 */
export type OpenCodeModules = {
  /**
   * `@opencode/client` `OpenCode` factory.
   */
  readonly OpenCode: typeof OpenCode;

  /**
   * `@opencode/core/bus` `Bus`.
   */
  readonly Bus: typeof Bus;

  /**
   * `@opencode/core/config/plugin/source` `ConfigPluginSource`.
   */
  readonly ConfigPluginSource: typeof ConfigPluginSource;

  /**
   * `@opencode/core/database/database` `Database`.
   */
  readonly Database: typeof Database;

  /**
   * `@opencode/core/environment/index` `Environment`.
   */
  readonly Environment: typeof Environment;

  /**
   * `@opencode/core/environment/unavailable` `EnvironmentUnavailable`.
   */
  readonly EnvironmentUnavailable: typeof EnvironmentUnavailable;

  /**
   * `@opencode/core/filesystem` `FileSystem`.
   */
  readonly CoreFileSystem: typeof CoreFileSystem;

  /**
   * `@opencode/core/filesystem/search` `FileSystemSearch`.
   */
  readonly FileSystemSearch: typeof FileSystemSearch;

  /**
   * `@opencode/core/instruction-discovery` `InstructionDiscovery`.
   */
  readonly InstructionDiscovery: typeof InstructionDiscovery;

  /**
   * `@opencode/core/instructions/builtins` `InstructionBuiltIns`.
   */
  readonly InstructionBuiltIns: typeof InstructionBuiltIns;

  /**
   * `@opencode/core/plugin/sdk` `SdkPlugins`.
   */
  readonly SdkPlugins: typeof SdkPlugins;

  /**
   * `@opencode/core/project/sql` `ProjectTable`.
   */
  readonly ProjectTable: typeof ProjectTable;

  /**
   * `@opencode/core/pty` `Pty`.
   */
  readonly Pty: typeof Pty;

  /**
   * `@opencode/core/ripgrep` `Ripgrep`.
   */
  readonly Ripgrep: typeof Ripgrep;

  /**
   * `@opencode/core/ripgrep/binary` `RipgrepBinary`.
   */
  readonly RipgrepBinary: typeof RipgrepBinary;

  /**
   * `@opencode/core/session/sql` `InstructionBlobTable`.
   */
  readonly InstructionBlobTable: typeof InstructionBlobTable;

  /**
   * `@opencode/core/shell/select` `ShellSelect`.
   */
  readonly ShellSelect: typeof ShellSelect;

  /**
   * `@opencode/core/skill` `Skill`.
   */
  readonly Skill: typeof Skill;

  /**
   * `@opencode/core/snapshot` `Snapshot`.
   */
  readonly Snapshot: typeof Snapshot;

  /**
   * `@opencode/core/tool-output` `ToolOutput`.
   */
  readonly ToolOutput: typeof ToolOutput;

  /**
   * `@opencode/core/vcs` `Vcs`.
   */
  readonly Vcs: typeof Vcs;

  /**
   * `@opencode/schema/tool` `Tool`.
   */
  readonly Tool: typeof Tool;

  /**
   * `@opencode/server/routes` `createEmbeddedRoutes`.
   */
  readonly createEmbeddedRoutes: typeof createEmbeddedRoutes;

  /**
   * `@opencode/util/cross-spawn-spawner` `CrossSpawnSpawner`.
   */
  readonly CrossSpawnSpawner: typeof CrossSpawnSpawner;

  /**
   * `@opencode/util/effect/app-node-platform` `LayerNodePlatform`.
   */
  readonly LayerNodePlatform: typeof LayerNodePlatform;

  /**
   * `@opencode/util/global` `Global`.
   */
  readonly Global: typeof Global;

  /**
   * `effect` `Context`.
   */
  readonly Context: typeof Context;

  /**
   * `effect` `Effect`.
   */
  readonly Effect: typeof Effect;

  /**
   * `effect` `FileSystem`.
   */
  readonly PlatformFileSystem: typeof PlatformFileSystem;

  /**
   * `effect` `Layer`.
   */
  readonly Layer: typeof Layer;

  /**
   * `effect` `Logger`.
   */
  readonly Logger: typeof Logger;

  /**
   * `effect` `ManagedRuntime`.
   */
  readonly ManagedRuntime: typeof ManagedRuntime;

  /**
   * `effect` `PlatformError`.
   */
  readonly PlatformError: typeof PlatformError;

  /**
   * `effect` `References`.
   */
  readonly References: typeof References;

  /**
   * `effect` `Sink`.
   */
  readonly Sink: typeof Sink;

  /**
   * `effect` `Stream`.
   */
  readonly Stream: typeof Stream;

  /**
   * `effect/http` `HttpEffect`.
   */
  readonly HttpEffect: typeof HttpEffect;

  /**
   * `effect/http` `HttpRouter`.
   */
  readonly HttpRouter: typeof HttpRouter;

  /**
   * `effect/http` `HttpServer`.
   */
  readonly HttpServer: typeof HttpServer;

  /**
   * `effect/process/ChildProcessSpawner`.
   */
  readonly ChildProcessSpawner: typeof ChildProcessSpawner;
};

/**
 * Dynamically imports all OpenCode 2.x and Effect 4.x runtime modules after
 * ensuring Node 22 syntax compatibility is active.
 */
async function importOpenCodeModules(): Promise<OpenCodeModules> {
  registerOpenCodeNodeCompat();
  const [
    client,
    bus,
    configPluginSource,
    database,
    environment,
    environmentUnavailable,
    coreFileSystem,
    fileSystemSearch,
    instructionDiscovery,
    instructionBuiltIns,
    sdkPlugins,
    projectSql,
    pty,
    ripgrep,
    ripgrepBinary,
    sessionSql,
    shellSelect,
    skill,
    snapshot,
    toolOutput,
    vcs,
    toolSchema,
    serverRoutes,
    crossSpawnSpawner,
    appNodePlatform,
    globalUtil,
    effect,
    effectHttp,
    childProcessSpawner,
  ] = await Promise.all([
    import('@opencode/client'),
    import('@opencode/core/bus'),
    import('@opencode/core/config/plugin/source'),
    import('@opencode/core/database/database'),
    import('@opencode/core/environment/index'),
    import('@opencode/core/environment/unavailable'),
    import('@opencode/core/filesystem'),
    import('@opencode/core/filesystem/search'),
    import('@opencode/core/instruction-discovery'),
    import('@opencode/core/instructions/builtins'),
    import('@opencode/core/plugin/sdk'),
    import('@opencode/core/project/sql'),
    import('@opencode/core/pty'),
    import('@opencode/core/ripgrep'),
    import('@opencode/core/ripgrep/binary'),
    import('@opencode/core/session/sql'),
    import('@opencode/core/shell/select'),
    import('@opencode/core/skill'),
    import('@opencode/core/snapshot'),
    import('@opencode/core/tool-output'),
    import('@opencode/core/vcs'),
    import('@opencode/schema/tool'),
    import('@opencode/server/routes'),
    import('@opencode/util/cross-spawn-spawner'),
    import('@opencode/util/effect/app-node-platform'),
    import('@opencode/util/global'),
    import('effect'),
    import('effect/http'),
    import('effect/process/ChildProcessSpawner'),
  ]);

  return {
    OpenCode: client.OpenCode,
    Bus: bus.Bus,
    ConfigPluginSource: configPluginSource.ConfigPluginSource,
    Database: database.Database,
    Environment: environment.Environment,
    EnvironmentUnavailable: environmentUnavailable.EnvironmentUnavailable,
    CoreFileSystem: coreFileSystem.FileSystem,
    FileSystemSearch: fileSystemSearch.FileSystemSearch,
    InstructionDiscovery: instructionDiscovery.InstructionDiscovery,
    InstructionBuiltIns: instructionBuiltIns.InstructionBuiltIns,
    SdkPlugins: sdkPlugins.SdkPlugins,
    ProjectTable: projectSql.ProjectTable,
    Pty: pty.Pty,
    Ripgrep: ripgrep.Ripgrep,
    RipgrepBinary: ripgrepBinary.RipgrepBinary,
    InstructionBlobTable: sessionSql.InstructionBlobTable,
    ShellSelect: shellSelect.ShellSelect,
    Skill: skill.Skill,
    Snapshot: snapshot.Snapshot,
    ToolOutput: toolOutput.ToolOutput,
    Vcs: vcs.Vcs,
    Tool: toolSchema.Tool,
    createEmbeddedRoutes: serverRoutes.createEmbeddedRoutes,
    CrossSpawnSpawner: crossSpawnSpawner.CrossSpawnSpawner,
    LayerNodePlatform: appNodePlatform.LayerNodePlatform,
    Global: globalUtil.Global,
    Context: effect.Context,
    Effect: effect.Effect,
    PlatformFileSystem: effect.FileSystem,
    Layer: effect.Layer,
    Logger: effect.Logger,
    ManagedRuntime: effect.ManagedRuntime,
    PlatformError: effect.PlatformError,
    References: effect.References,
    Sink: effect.Sink,
    Stream: effect.Stream,
    HttpEffect: effectHttp.HttpEffect,
    HttpRouter: effectHttp.HttpRouter,
    HttpServer: effectHttp.HttpServer,
    ChildProcessSpawner: childProcessSpawner,
  };
}

let modulesPromise: Promise<OpenCodeModules> | undefined;

/**
 * Loads the OpenCode 2.x runtime modules once per process.
 */
export function loadOpenCodeModules(): Promise<OpenCodeModules> {
  modulesPromise ??= importOpenCodeModules();
  return modulesPromise;
}
