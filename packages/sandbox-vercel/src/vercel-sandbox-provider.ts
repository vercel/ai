import { posix } from 'node:path';
import {
  Experimental_SandboxNotFoundError,
  Experimental_SandboxNotRunningError,
  UnsupportedFunctionalityError,
  type Experimental_SandboxProviderV4 as SandboxProviderV4,
  type Experimental_SandboxV4CreateOptions as SandboxV4CreateOptions,
  type Experimental_SandboxV4DeleteOptions as SandboxV4DeleteOptions,
  type Experimental_SandboxV4DoAddRequestTransformationsOptions as SandboxV4DoAddRequestTransformationsOptions,
  type Experimental_SandboxV4DoGetPortEndpointOptions as SandboxV4DoGetPortEndpointOptions,
  type Experimental_SandboxV4DoReadFilesOptions as SandboxV4DoReadFilesOptions,
  type Experimental_SandboxV4DoRunOptions as SandboxV4DoRunOptions,
  type Experimental_SandboxV4DoSetNetworkPolicyOptions as SandboxV4DoSetNetworkPolicyOptions,
  type Experimental_SandboxV4DoSpawnOptions as SandboxV4DoSpawnOptions,
  type Experimental_SandboxV4DoWriteFilesOptions as SandboxV4DoWriteFilesOptions,
  type Experimental_SandboxV4GetOptions as SandboxV4GetOptions,
  type Experimental_SandboxV4Info as SandboxV4Info,
  type Experimental_SandboxV4ListOptions as SandboxV4ListOptions,
  type Experimental_SandboxV4PortEndpoint as SandboxV4PortEndpoint,
  type Experimental_SandboxV4PrepareTemplateOptions as SandboxV4PrepareTemplateOptions,
  type Experimental_SandboxV4Process as SandboxV4Process,
  type Experimental_SandboxV4ReadFileEntry as SandboxV4ReadFileEntry,
  type Experimental_SandboxV4ResumeOptions as SandboxV4ResumeOptions,
  type Experimental_SandboxV4RunResult as SandboxV4RunResult,
  type Experimental_SandboxV4Status as SandboxV4Status,
  type Experimental_SandboxV4StopOptions as SandboxV4StopOptions,
} from '@ai-sdk/provider';
import { Sandbox, type Command } from '@vercel/sandbox';
import {
  createLiveSandboxFromSnapshot,
  ensureTemplateSnapshot,
  getSandboxLookupParams,
  isVercelSandboxNotFoundError,
  isVercelSandboxNotRunningError,
  VERCEL_PROVIDER_ID,
  withDefaultSandboxSettings,
  withVercelSandboxAuthenticationError,
  type DistributiveOmit,
  type Prettify,
  type VercelSandboxCreateParams,
} from './utils';
import {
  toVercelCreateNetworkPolicy,
  VercelNetworkPolicyManager,
} from './vercel-network-policy-manager';

const TEMPLATE_VERSION = 3;

/**
 * Provider-level settings for `createVercelSandbox`.
 */
export type VercelSandboxProviderSettings = Prettify<
  DistributiveOmit<
    VercelSandboxCreateParams,
    'name' | 'env' | 'ports' | 'networkPolicy' | 'signal'
  >
>;

/**
 * Per-call provider options accepted under `providerOptions.vercel`.
 *
 * Authentication credentials (`token`, `teamId`, `projectId`) are configured
 * at the provider level via `createVercelSandbox(settings)` or environment
 * variables and are not accepted per call.
 */
export type VercelSandboxProviderOptions = {
  /**
   * Explicit sandbox name. If omitted, Vercel generates a random name.
   */
  name?: string;

  /**
   * Legacy Vercel-managed runtime (e.g. `'node24'`, `'node22'`, `'python3.13'`).
   * Mutually exclusive with `image`.
   */
  runtime?: string;

  /**
   * Vercel Container Registry (VCR) image reference to start the sandbox from.
   * Mutually exclusive with `runtime`.
   */
  image?: string;

  /**
   * Compute resources to allocate to the sandbox.
   */
  resources?: {
    vcpus: number;
  };

  /**
   * Optional git or tarball source to initialize the sandbox filesystem from.
   */
  source?:
    | {
        type: 'git';
        url: string;
        depth?: number;
        revision?: string;
        username?: string;
        password?: string;
      }
    | {
        type: 'tarball';
        url: string;
      };

  /**
   * Vercel region to create the sandbox in (e.g. `'iad1'`, `'sfo1'`).
   */
  region?: string;

  /**
   * Additional regions the sandbox can fail over to.
   */
  failoverRegions?: string[];

  /**
   * Key-value tags to associate with the sandbox (maximum 5 tags).
   */
  tags?: Record<string, string>;

  /**
   * Secure Compute network ID for private network connectivity.
   */
  networkId?: string;

  /**
   * Enable or disable automatic filesystem restore between sessions.
   */
  persistent?: boolean;

  /**
   * Default snapshot expiration in milliseconds (`0` for no expiration).
   */
  snapshotExpiration?: number;

  /**
   * Retention policy controlling how many recent snapshots are kept.
   */
  keepLastSnapshots?: {
    count: number;
    expiration?: number;
    deleteEvicted?: boolean;
  };

  /**
   * Explicit template name used when caching template snapshots.
   */
  templateName?: string;

  /**
   * When `true` during `delete`, also delete orphan snapshots.
   */
  deleteOrphanSnapshots?: boolean;
};

/**
 * Vercel Sandbox provider implementing `Experimental_SandboxProviderV4`.
 */
export interface VercelSandboxProvider extends SandboxProviderV4 {
  readonly provider: 'vercel.sandbox';
  experimental_sandbox(): SandboxProviderV4;
}

/**
 * Create a Vercel Sandbox provider instance.
 */
export function createVercelSandbox(
  settings: VercelSandboxProviderSettings = {},
): VercelSandboxProvider {
  const sandboxCache = new Map<string, Sandbox>();
  const policyManagers = new Map<string, VercelNetworkPolicyManager>();
  const lookupParams = getSandboxLookupParams(settings);

  const getCachedOrFetchSandbox = async ({
    id,
    abortSignal,
    forceRefresh = false,
  }: {
    id: string;
    abortSignal?: AbortSignal;
    forceRefresh?: boolean;
  }): Promise<Sandbox> => {
    if (!forceRefresh) {
      const cached = sandboxCache.get(id);
      if (cached != null) {
        return cached;
      }
    }

    const sandbox = await withVercelSandboxAuthenticationError({
      settings: lookupParams,
      sandboxId: id,
      operation: () =>
        Sandbox.get({
          ...lookupParams,
          name: id,
          resume: false,
          ...(abortSignal ? { signal: abortSignal } : {}),
        }),
    });
    sandboxCache.set(id, sandbox);
    return sandbox;
  };

  const getPolicyManager = (id: string, sandbox: Sandbox) => {
    let manager = policyManagers.get(id);
    if (manager == null) {
      manager = new VercelNetworkPolicyManager({ sandbox });
      policyManagers.set(id, manager);
    } else {
      manager.setSandbox(sandbox);
    }
    return manager;
  };

  const withRunningSessionRetry = async <T>({
    id,
    abortSignal,
    operation,
  }: {
    id: string;
    abortSignal?: AbortSignal;
    operation: (sandbox: Sandbox) => Promise<T>;
  }): Promise<T> => {
    const wasCached = sandboxCache.has(id);
    let sandbox = await getCachedOrFetchSandbox({
      id,
      abortSignal,
    });

    const runOnce = (target: Sandbox) =>
      withVercelSandboxAuthenticationError({
        settings: lookupParams,
        sandboxId: id,
        operation: () => {
          if (mapVercelStatus(target.status) !== 'running') {
            throw new Experimental_SandboxNotRunningError({ sandboxId: id });
          }
          return operation(target);
        },
      });

    try {
      return await runOnce(sandbox);
    } catch (error) {
      if (isVercelSandboxNotFoundError(error)) {
        sandboxCache.delete(id);
        policyManagers.delete(id);
        throw new Experimental_SandboxNotFoundError({
          sandboxId: id,
          cause: error,
        });
      }

      if (!isVercelSandboxNotRunningError(error)) {
        throw error;
      }

      if (!wasCached) {
        if (Experimental_SandboxNotRunningError.isInstance(error)) {
          throw error;
        }
        throw new Experimental_SandboxNotRunningError({
          sandboxId: id,
          cause: error,
        });
      }

      // Re-fetch once in case another process resumed the sandbox with a new session.
      const refreshed = await getCachedOrFetchSandbox({
        id,
        abortSignal,
        forceRefresh: true,
      });

      if (mapVercelStatus(refreshed.status) !== 'running') {
        throw new Experimental_SandboxNotRunningError({
          sandboxId: id,
          cause: error,
        });
      }

      sandbox = refreshed;
      try {
        return await runOnce(sandbox);
      } catch (retryError) {
        if (isVercelSandboxNotRunningError(retryError)) {
          throw new Experimental_SandboxNotRunningError({
            sandboxId: id,
            cause: retryError,
          });
        }
        throw retryError;
      }
    }
  };

  const provider: VercelSandboxProvider = {
    specificationVersion: 'v4',
    provider: VERCEL_PROVIDER_ID,

    experimental_sandbox(): SandboxProviderV4 {
      return provider;
    },

    async doCreate(options: SandboxV4CreateOptions): Promise<{ id: string }> {
      options.abortSignal?.throwIfAborted();
      const callOptions = getVercelProviderOptions(options.providerOptions);
      const {
        name,
        templateName: _templateName,
        deleteOrphanSnapshots: _deleteOrphanSnapshots,
        ...perCallCreateOptions
      } = callOptions ?? {};

      const baseParams = withDefaultSandboxSettings({
        ...mergeVercelCreateSettings(settings, perCallCreateOptions),
        ...(options.env != null ? { env: { ...options.env } } : {}),
        ...(options.ports != null ? { ports: [...options.ports] } : {}),
        ...(options.timeout != null ? { timeout: options.timeout } : {}),
        ...(options.networkPolicy != null
          ? {
              networkPolicy: toVercelCreateNetworkPolicy(options.networkPolicy),
            }
          : {}),
        ...(options.abortSignal ? { signal: options.abortSignal } : {}),
      });

      const sandbox = await withVercelSandboxAuthenticationError({
        settings: lookupParams,
        operation: () =>
          options.snapshotId != null
            ? createLiveSandboxFromSnapshot({
                baseParams,
                snapshotId: options.snapshotId,
                liveName: name,
              })
            : Sandbox.create({
                ...baseParams,
                ...(name != null ? { name } : {}),
              }),
      });

      sandboxCache.set(sandbox.name, sandbox);
      return { id: sandbox.name };
    },

    async doGet(options: SandboxV4GetOptions): Promise<SandboxV4Info> {
      options.abortSignal?.throwIfAborted();
      const sandbox = await getCachedOrFetchSandbox({
        id: options.id,
        abortSignal: options.abortSignal,
        forceRefresh: true,
      });

      return {
        id: sandbox.name,
        status: mapVercelStatus(sandbox.status),
        rawStatus: sandbox.status,
      };
    },

    async doStop(options: SandboxV4StopOptions): Promise<void> {
      options.abortSignal?.throwIfAborted();
      const sandbox = await getCachedOrFetchSandbox({
        id: options.id,
        abortSignal: options.abortSignal,
      });

      await withVercelSandboxAuthenticationError({
        settings: lookupParams,
        sandboxId: options.id,
        operation: () =>
          sandbox.stop(
            options.abortSignal ? { signal: options.abortSignal } : undefined,
          ),
      });
      sandboxCache.delete(options.id);
    },

    async doResume(options: SandboxV4ResumeOptions): Promise<void> {
      options.abortSignal?.throwIfAborted();
      const sandbox = await withVercelSandboxAuthenticationError({
        settings: lookupParams,
        sandboxId: options.id,
        operation: () =>
          Sandbox.get({
            ...lookupParams,
            name: options.id,
            resume: true,
            ...(options.abortSignal ? { signal: options.abortSignal } : {}),
          }),
      });
      sandboxCache.set(options.id, sandbox);
      policyManagers.get(options.id)?.setSandbox(sandbox);
    },

    async doDelete(options: SandboxV4DeleteOptions): Promise<void> {
      options.abortSignal?.throwIfAborted();
      const callOptions = getVercelProviderOptions(options.providerOptions);

      const cached = sandboxCache.get(options.id);
      sandboxCache.delete(options.id);
      policyManagers.delete(options.id);

      let sandbox = cached;
      if (sandbox == null) {
        try {
          sandbox = await withVercelSandboxAuthenticationError({
            settings: lookupParams,
            sandboxId: options.id,
            operation: () =>
              Sandbox.get({
                ...lookupParams,
                name: options.id,
                resume: false,
                ...(options.abortSignal ? { signal: options.abortSignal } : {}),
              }),
          });
        } catch (error) {
          if (Experimental_SandboxNotFoundError.isInstance(error)) {
            return;
          }
          throw error;
        }
      }

      try {
        await withVercelSandboxAuthenticationError({
          settings: lookupParams,
          sandboxId: options.id,
          operation: () =>
            sandbox.delete({
              ...(callOptions?.deleteOrphanSnapshots != null
                ? { deleteOrphanSnapshots: callOptions.deleteOrphanSnapshots }
                : {}),
              ...(options.abortSignal ? { signal: options.abortSignal } : {}),
            }),
        });
      } catch (error) {
        if (Experimental_SandboxNotFoundError.isInstance(error)) {
          return;
        }
        throw error;
      }
    },

    async doList(options: SandboxV4ListOptions): Promise<Array<SandboxV4Info>> {
      options.abortSignal?.throwIfAborted();

      return await withVercelSandboxAuthenticationError({
        settings: lookupParams,
        operation: async () => {
          const paginator = await Sandbox.list({
            ...lookupParams,
            ...(options.abortSignal ? { signal: options.abortSignal } : {}),
          });
          const items: Array<SandboxV4Info> = [];
          for await (const sandbox of paginator) {
            items.push({
              id: sandbox.name,
              status: mapVercelStatus(sandbox.status),
              rawStatus: sandbox.status,
            });
          }
          return items;
        },
      });
    },

    async doPrepareTemplate(
      options: SandboxV4PrepareTemplateOptions,
    ): Promise<{ snapshotId: string }> {
      options.abortSignal?.throwIfAborted();
      const callOptions = getVercelProviderOptions(options.providerOptions);
      const {
        name: _name,
        templateName,
        deleteOrphanSnapshots: _deleteOrphanSnapshots,
        ...perCallCreateOptions
      } = callOptions ?? {};

      const baseParams = withDefaultSandboxSettings({
        ...mergeVercelCreateSettings(settings, perCallCreateOptions),
        ...(options.abortSignal ? { signal: options.abortSignal } : {}),
      });

      const selection =
        'source' in baseParams && baseParams.source != null
          ? baseParams.source
          : 'image' in baseParams && baseParams.image != null
            ? { image: baseParams.image }
            : { runtime: baseParams.runtime };
      const material = JSON.stringify([
        TEMPLATE_VERSION,
        options.identity,
        selection,
      ]);
      const digest = new Uint8Array(
        await crypto.subtle.digest(
          'SHA-256',
          new TextEncoder().encode(material),
        ),
      );
      const derivedTemplateName = `ai-sdk-sandbox-v${TEMPLATE_VERSION}-${Array.from(
        digest.slice(0, 12),
        byte => byte.toString(16).padStart(2, '0'),
      ).join('')}`;

      const snapshotId = await withVercelSandboxAuthenticationError({
        settings: lookupParams,
        operation: () =>
          ensureTemplateSnapshot({
            baseParams,
            templateName: templateName ?? derivedTemplateName,
            lookupParams,
            abortSignal: options.abortSignal,
            onCreate: async builderSandbox => {
              sandboxCache.set(builderSandbox.name, builderSandbox);
              try {
                await options.prepare({
                  id: builderSandbox.name,
                  abortSignal: options.abortSignal,
                });
              } finally {
                sandboxCache.delete(builderSandbox.name);
                policyManagers.delete(builderSandbox.name);
              }
            },
          }),
      });

      return { snapshotId };
    },

    async doRun(options: SandboxV4DoRunOptions): Promise<SandboxV4RunResult> {
      options.abortSignal?.throwIfAborted();

      return await withRunningSessionRetry({
        id: options.id,
        abortSignal: options.abortSignal,
        operation: async sandbox => {
          const session = sandbox.currentSession();
          const cwd =
            options.workingDirectory !== undefined
              ? resolveWorkingDirectory(sandbox, options.workingDirectory)
              : undefined;
          const finished = await session.runCommand({
            cmd: 'bash',
            args: ['-c', options.command],
            ...(cwd !== undefined ? { cwd } : {}),
            ...(options.env !== undefined ? { env: { ...options.env } } : {}),
            ...(options.abortSignal !== undefined
              ? { signal: options.abortSignal }
              : {}),
          });
          const [stdout, stderr] = await Promise.all([
            finished.stdout(),
            finished.stderr(),
          ]);
          return {
            exitCode: finished.exitCode,
            stdout,
            stderr,
          };
        },
      });
    },

    async doSpawn(options: SandboxV4DoSpawnOptions): Promise<SandboxV4Process> {
      options.abortSignal?.throwIfAborted();

      return await withRunningSessionRetry({
        id: options.id,
        abortSignal: options.abortSignal,
        operation: async sandbox => {
          const session = sandbox.currentSession();
          const cwd =
            options.workingDirectory !== undefined
              ? resolveWorkingDirectory(sandbox, options.workingDirectory)
              : undefined;
          const live = await session.runCommand({
            cmd: 'bash',
            args: ['-c', options.command],
            detached: true,
            ...(options.stdin === 'pipe' ? { stdin: true } : {}),
            ...(cwd !== undefined ? { cwd } : {}),
            ...(options.env !== undefined ? { env: { ...options.env } } : {}),
            ...(options.abortSignal !== undefined
              ? { signal: options.abortSignal }
              : {}),
          });

          const process = createSandboxProcess({
            command: live,
            abortSignal: options.abortSignal,
          });
          return options.stdin === 'pipe'
            ? {
                ...process,
                stdin: createStdinStream({
                  command: live,
                  abortSignal: options.abortSignal,
                }),
              }
            : process;
        },
      });
    },

    async doReadFiles(
      options: SandboxV4DoReadFilesOptions,
    ): Promise<Array<SandboxV4ReadFileEntry>> {
      options.abortSignal?.throwIfAborted();

      return await withRunningSessionRetry({
        id: options.id,
        abortSignal: options.abortSignal,
        operation: async sandbox => {
          const session = sandbox.currentSession();
          return await Promise.all(
            options.paths.map(async path => {
              options.abortSignal?.throwIfAborted();
              try {
                const buffer = await session.readFileToBuffer(
                  { path },
                  options.abortSignal
                    ? { signal: options.abortSignal }
                    : undefined,
                );
                if (buffer == null) {
                  return { path, content: null };
                }
                const bytes = new Uint8Array(
                  buffer.buffer,
                  buffer.byteOffset,
                  buffer.byteLength,
                );
                return { path, content: bytesToStream(bytes) };
              } catch (error) {
                if (isFileNotFoundError(error)) {
                  return { path, content: null };
                }
                throw error;
              }
            }),
          );
        },
      });
    },

    async doWriteFiles(options: SandboxV4DoWriteFilesOptions): Promise<void> {
      options.abortSignal?.throwIfAborted();

      const materialized = await Promise.all(
        options.files.map(async file => ({
          path: file.path,
          content: Buffer.from(await collectStream(file.content)),
        })),
      );
      options.abortSignal?.throwIfAborted();

      if (materialized.length === 0) {
        return;
      }

      await withRunningSessionRetry({
        id: options.id,
        abortSignal: options.abortSignal,
        operation: async sandbox => {
          const session = sandbox.currentSession();
          const parentDirs = [
            ...new Set(
              materialized
                .map(file => posix.dirname(file.path))
                .filter(parent => parent && parent !== '.' && parent !== '/'),
            ),
          ];
          if (parentDirs.length > 0) {
            await session.runCommand({
              cmd: 'mkdir',
              args: ['-p', '--', ...parentDirs],
              ...(options.abortSignal !== undefined
                ? { signal: options.abortSignal }
                : {}),
            });
          }
          await session.writeFiles(
            materialized,
            options.abortSignal ? { signal: options.abortSignal } : undefined,
          );
        },
      });
    },

    async doGetPortEndpoint(
      options: SandboxV4DoGetPortEndpointOptions,
    ): Promise<SandboxV4PortEndpoint> {
      options.abortSignal?.throwIfAborted();
      let sandbox = await getCachedOrFetchSandbox({
        id: options.id,
        abortSignal: options.abortSignal,
      });

      let exposedPorts = sandbox.routes.map(route => route.port);
      if (!exposedPorts.includes(options.port)) {
        sandbox = await getCachedOrFetchSandbox({
          id: options.id,
          abortSignal: options.abortSignal,
          forceRefresh: true,
        });
        exposedPorts = sandbox.routes.map(route => route.port);
      }

      if (!exposedPorts.includes(options.port)) {
        throw new UnsupportedFunctionalityError({
          functionality: 'sandbox port endpoints',
          message: `Port ${options.port} is not exposed on this sandbox. Exposed ports: [${exposedPorts.join(', ')}].`,
        });
      }

      return { url: sandbox.domain(options.port) };
    },

    async doSetNetworkPolicy(
      options: SandboxV4DoSetNetworkPolicyOptions,
    ): Promise<void> {
      options.abortSignal?.throwIfAborted();
      const sandbox = await getCachedOrFetchSandbox({
        id: options.id,
        abortSignal: options.abortSignal,
      });
      const manager = getPolicyManager(options.id, sandbox);
      await withVercelSandboxAuthenticationError({
        settings: lookupParams,
        sandboxId: options.id,
        operation: () =>
          manager.setNetworkPolicy(
            options.policy,
            options.abortSignal != null
              ? { abortSignal: options.abortSignal }
              : undefined,
          ),
      });
    },

    async doAddRequestTransformations(
      options: SandboxV4DoAddRequestTransformationsOptions,
    ): Promise<void> {
      options.abortSignal?.throwIfAborted();
      const sandbox = await getCachedOrFetchSandbox({
        id: options.id,
        abortSignal: options.abortSignal,
      });
      const manager = getPolicyManager(options.id, sandbox);
      await withVercelSandboxAuthenticationError({
        settings: lookupParams,
        sandboxId: options.id,
        operation: () =>
          manager.addRequestTransformations(
            options.transformations,
            options.abortSignal != null
              ? { abortSignal: options.abortSignal }
              : undefined,
          ),
      });
    },
  };

  return provider;
}

/**
 * Default Vercel Sandbox provider instance.
 */
export const vercelSandbox = createVercelSandbox();

export function mapVercelStatus(status: string): SandboxV4Status {
  switch (status) {
    case 'pending':
      return 'starting';
    case 'running':
      return 'running';
    case 'stopping':
    case 'snapshotting':
      return 'stopping';
    case 'stopped':
      return 'stopped';
    case 'failed':
    case 'aborted':
      return 'failed';
    default:
      return 'failed';
  }
}

function mergeVercelCreateSettings(
  settings: VercelSandboxProviderSettings,
  perCall: Omit<
    VercelSandboxProviderOptions,
    'name' | 'templateName' | 'deleteOrphanSnapshots'
  >,
): Record<string, unknown> {
  const merged: Record<string, unknown> = { ...settings, ...perCall };
  // `runtime` and `image` are mutually exclusive in @vercel/sandbox; let a
  // per-call choice override the opposite provider-level default cleanly.
  if (perCall.runtime !== undefined) {
    delete merged.image;
  } else if (perCall.image !== undefined) {
    delete merged.runtime;
  }
  return merged;
}

function getVercelProviderOptions(
  providerOptions: Record<string, unknown> | undefined,
): VercelSandboxProviderOptions | undefined {
  const value = providerOptions?.vercel;
  if (value == null || typeof value !== 'object') {
    return undefined;
  }

  const raw = value as Record<string, unknown>;
  const picked: VercelSandboxProviderOptions = {};

  if (typeof raw.name === 'string') {
    picked.name = raw.name;
  }
  if (typeof raw.runtime === 'string') {
    picked.runtime = raw.runtime;
  }
  if (typeof raw.image === 'string') {
    picked.image = raw.image;
  }
  if (raw.resources != null && typeof raw.resources === 'object') {
    picked.resources =
      raw.resources as VercelSandboxProviderOptions['resources'];
  }
  if (raw.source != null && typeof raw.source === 'object') {
    picked.source = raw.source as VercelSandboxProviderOptions['source'];
  }
  if (typeof raw.region === 'string') {
    picked.region = raw.region;
  }
  if (Array.isArray(raw.failoverRegions)) {
    picked.failoverRegions = raw.failoverRegions as string[];
  }
  if (raw.tags != null && typeof raw.tags === 'object') {
    picked.tags = raw.tags as Record<string, string>;
  }
  if (typeof raw.networkId === 'string') {
    picked.networkId = raw.networkId;
  }
  if (typeof raw.persistent === 'boolean') {
    picked.persistent = raw.persistent;
  }
  if (typeof raw.snapshotExpiration === 'number') {
    picked.snapshotExpiration = raw.snapshotExpiration;
  }
  if (
    raw.keepLastSnapshots != null &&
    typeof raw.keepLastSnapshots === 'object'
  ) {
    picked.keepLastSnapshots =
      raw.keepLastSnapshots as VercelSandboxProviderOptions['keepLastSnapshots'];
  }
  if (typeof raw.templateName === 'string') {
    picked.templateName = raw.templateName;
  }
  if (typeof raw.deleteOrphanSnapshots === 'boolean') {
    picked.deleteOrphanSnapshots = raw.deleteOrphanSnapshots;
  }

  return picked;
}

function resolveWorkingDirectory(
  sandbox: Sandbox,
  workingDirectory: string,
): string {
  if (posix.isAbsolute(workingDirectory)) {
    return workingDirectory;
  }
  const cwd = sandbox.currentSession().cwd;
  return cwd === '/' ? `/${workingDirectory}` : `${cwd}/${workingDirectory}`;
}

function createSandboxProcess({
  command,
  abortSignal,
}: {
  command: Command;
  abortSignal?: AbortSignal;
}): SandboxV4Process {
  const encoder = new TextEncoder();
  const controllers: {
    stdout?: ReadableStreamDefaultController<Uint8Array>;
    stderr?: ReadableStreamDefaultController<Uint8Array>;
  } = {};
  let stdoutOpen = true;
  let stderrOpen = true;

  const stdout = new ReadableStream<Uint8Array>({
    start(controller) {
      controllers.stdout = controller;
    },
    cancel() {
      stdoutOpen = false;
    },
  });

  const stderr = new ReadableStream<Uint8Array>({
    start(controller) {
      controllers.stderr = controller;
    },
    cancel() {
      stderrOpen = false;
    },
  });

  const closeStream = (stream: 'stdout' | 'stderr') => {
    if (stream === 'stdout') {
      if (!stdoutOpen) return;
      stdoutOpen = false;
      try {
        controllers.stdout?.close();
      } catch {}
    } else {
      if (!stderrOpen) return;
      stderrOpen = false;
      try {
        controllers.stderr?.close();
      } catch {}
    }
  };

  const errorStream = (stream: 'stdout' | 'stderr', error: unknown) => {
    if (stream === 'stdout') {
      if (!stdoutOpen) return;
      stdoutOpen = false;
      try {
        controllers.stdout?.error(error);
      } catch {}
    } else {
      if (!stderrOpen) return;
      stderrOpen = false;
      try {
        controllers.stderr?.error(error);
      } catch {}
    }
  };

  const removeAbortListener = () =>
    abortSignal?.removeEventListener('abort', onAbort);
  const onAbort = () => {
    removeAbortListener();
    void command.kill().catch(() => {});
  };
  if (abortSignal?.aborted) {
    onAbort();
  } else {
    abortSignal?.addEventListener('abort', onAbort, { once: true });
  }

  const drained = (async () => {
    try {
      const iterator = abortSignal
        ? command.logs({ signal: abortSignal })
        : command.logs();
      for await (const message of iterator) {
        const bytes = encoder.encode(message.data);
        if (message.stream === 'stdout') {
          if (stdoutOpen) {
            try {
              controllers.stdout?.enqueue(bytes);
            } catch {
              stdoutOpen = false;
            }
          }
        } else if (stderrOpen) {
          try {
            controllers.stderr?.enqueue(bytes);
          } catch {
            stderrOpen = false;
          }
        }
      }
      closeStream('stdout');
      closeStream('stderr');
    } catch (error) {
      if (abortSignal?.aborted) {
        closeStream('stdout');
        closeStream('stderr');
      } else {
        errorStream('stdout', error);
        errorStream('stderr', error);
      }
    }
  })();

  const exited: Promise<{ exitCode: number }> = (async () => {
    try {
      const finished = await (abortSignal
        ? command.wait({ signal: abortSignal })
        : command.wait());
      await drained;
      return { exitCode: finished.exitCode };
    } catch {
      await drained;
      return { exitCode: 130 };
    } finally {
      removeAbortListener();
    }
  })();

  return {
    stdout,
    stderr,
    exited,
    async kill(): Promise<void> {
      removeAbortListener();
      await command.kill().catch(() => {});
    },
  };
}

function createStdinStream({
  command,
  abortSignal,
}: {
  command: Command;
  abortSignal?: AbortSignal;
}): WritableStream<Uint8Array> {
  let removeAbortListener = () => {};

  return new WritableStream<Uint8Array>({
    start(controller) {
      const onAbort = () => {
        removeAbortListener();
        controller.error(abortSignal?.reason);
      };
      removeAbortListener = () =>
        abortSignal?.removeEventListener('abort', onAbort);
      if (abortSignal?.aborted) {
        onAbort();
      } else {
        abortSignal?.addEventListener('abort', onAbort, { once: true });
      }
    },
    async write(chunk) {
      try {
        await command.writeStdin(chunk, { abortSignal });
      } catch (error) {
        removeAbortListener();
        throw error;
      }
    },
    async close() {
      try {
        await command.closeStdin({ abortSignal });
      } finally {
        removeAbortListener();
      }
    },
    abort() {
      removeAbortListener();
      return command.closeStdin();
    },
  });
}

function bytesToStream(bytes: Uint8Array): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      if (bytes.byteLength > 0) {
        controller.enqueue(bytes);
      }
      controller.close();
    },
  });
}

async function collectStream(
  stream: ReadableStream<Uint8Array>,
): Promise<Uint8Array> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value && value.byteLength > 0) {
        chunks.push(value);
        total += value.byteLength;
      }
    }
  } finally {
    reader.releaseLock();
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

function isFileNotFoundError(error: unknown): boolean {
  if (error == null || typeof error !== 'object') return false;
  const code = (error as { code?: unknown }).code;
  if (code === 'ENOENT') return true;
  const message = (error as { message?: unknown }).message;
  return (
    typeof message === 'string' &&
    /no such file|not found|does not exist|ENOENT/i.test(message)
  );
}
