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
  type BaseCreateSandboxParams,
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
 */
export type VercelSandboxProviderOptions = Prettify<
  DistributiveOmit<
    VercelSandboxCreateParams,
    'env' | 'ports' | 'networkPolicy' | 'signal'
  > & {
    /**
     * Explicit sandbox name. If omitted, Vercel generates a random name.
     */
    name?: string;

    /**
     * Explicit template name used when caching template snapshots.
     */
    templateName?: string;

    /**
     * When `true` during `delete`, also delete orphan snapshots.
     */
    deleteOrphanSnapshots?: boolean;
  }
>;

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

  const getLookupParams = (callOptions?: VercelSandboxProviderOptions) =>
    getSandboxLookupParams({
      ...settings,
      ...callOptions,
    });

  const getCachedOrFetchSandbox = async ({
    id,
    abortSignal,
    callOptions,
    forceRefresh = false,
  }: {
    id: string;
    abortSignal?: AbortSignal;
    callOptions?: VercelSandboxProviderOptions;
    forceRefresh?: boolean;
  }): Promise<Sandbox> => {
    if (!forceRefresh) {
      const cached = sandboxCache.get(id);
      if (cached != null) {
        return cached;
      }
    }

    const lookupParams = getLookupParams(callOptions);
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
    }
    return manager;
  };

  const withRunningSessionRetry = async <T>({
    id,
    abortSignal,
    callOptions,
    operation,
  }: {
    id: string;
    abortSignal?: AbortSignal;
    callOptions?: VercelSandboxProviderOptions;
    operation: (sandbox: Sandbox) => Promise<T>;
  }): Promise<T> => {
    const lookupParams = getLookupParams(callOptions);
    let sandbox = await getCachedOrFetchSandbox({
      id,
      abortSignal,
      callOptions,
    });

    const runOnce = (target: Sandbox) =>
      withVercelSandboxAuthenticationError({
        settings: lookupParams,
        sandboxId: id,
        operation: () => operation(target),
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

      // Re-fetch once in case another process resumed the sandbox with a new session.
      const refreshed = await getCachedOrFetchSandbox({
        id,
        abortSignal,
        callOptions,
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
        ...settings,
        ...perCallCreateOptions,
        ...(options.env != null ? { env: { ...options.env } } : {}),
        ...(options.ports != null ? { ports: [...options.ports] } : {}),
        ...(options.timeout != null ? { timeout: options.timeout } : {}),
        ...(options.networkPolicy != null
          ? {
              networkPolicy: toVercelCreateNetworkPolicy(options.networkPolicy),
            }
          : {}),
        ...(options.abortSignal ? { signal: options.abortSignal } : {}),
      } as BaseCreateSandboxParams);

      const lookupParams = getLookupParams(callOptions);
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
      const callOptions = getVercelProviderOptions(options.providerOptions);
      const sandbox = await getCachedOrFetchSandbox({
        id: options.id,
        abortSignal: options.abortSignal,
        callOptions,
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
      const callOptions = getVercelProviderOptions(options.providerOptions);
      const lookupParams = getLookupParams(callOptions);
      const sandbox = await getCachedOrFetchSandbox({
        id: options.id,
        abortSignal: options.abortSignal,
        callOptions,
      });

      await withVercelSandboxAuthenticationError({
        settings: lookupParams,
        sandboxId: options.id,
        operation: () =>
          sandbox.stop(
            options.abortSignal ? { signal: options.abortSignal } : undefined,
          ),
      });
    },

    async doResume(options: SandboxV4ResumeOptions): Promise<void> {
      options.abortSignal?.throwIfAborted();
      const callOptions = getVercelProviderOptions(options.providerOptions);
      const lookupParams = getLookupParams(callOptions);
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
    },

    async doDelete(options: SandboxV4DeleteOptions): Promise<void> {
      options.abortSignal?.throwIfAborted();
      const callOptions = getVercelProviderOptions(options.providerOptions);
      const lookupParams = getLookupParams(callOptions);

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
      const callOptions = getVercelProviderOptions(options.providerOptions);
      const lookupParams = getLookupParams(callOptions);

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
        ...settings,
        ...perCallCreateOptions,
        ...(options.abortSignal ? { signal: options.abortSignal } : {}),
      } as BaseCreateSandboxParams);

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

      const lookupParams = getLookupParams(callOptions);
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
      const callOptions = getVercelProviderOptions(options.providerOptions);

      return await withRunningSessionRetry({
        id: options.id,
        abortSignal: options.abortSignal,
        callOptions,
        operation: async sandbox => {
          const cwd =
            options.workingDirectory !== undefined
              ? resolveWorkingDirectory(sandbox, options.workingDirectory)
              : undefined;
          const finished = await sandbox.runCommand({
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
      const callOptions = getVercelProviderOptions(options.providerOptions);

      return await withRunningSessionRetry({
        id: options.id,
        abortSignal: options.abortSignal,
        callOptions,
        operation: async sandbox => {
          const cwd =
            options.workingDirectory !== undefined
              ? resolveWorkingDirectory(sandbox, options.workingDirectory)
              : undefined;
          const live = await sandbox.runCommand({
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
      const callOptions = getVercelProviderOptions(options.providerOptions);

      return await withRunningSessionRetry({
        id: options.id,
        abortSignal: options.abortSignal,
        callOptions,
        operation: async sandbox => {
          return await Promise.all(
            options.paths.map(async path => {
              options.abortSignal?.throwIfAborted();
              try {
                const buffer = await sandbox.readFileToBuffer(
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
      const callOptions = getVercelProviderOptions(options.providerOptions);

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
        callOptions,
        operation: async sandbox => {
          const parentDirs = [
            ...new Set(
              materialized
                .map(file => posix.dirname(file.path))
                .filter(parent => parent && parent !== '.' && parent !== '/'),
            ),
          ];
          if (parentDirs.length > 0) {
            await sandbox.runCommand({
              cmd: 'mkdir',
              args: ['-p', '--', ...parentDirs],
              ...(options.abortSignal !== undefined
                ? { signal: options.abortSignal }
                : {}),
            });
          }
          await sandbox.writeFiles(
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
      const callOptions = getVercelProviderOptions(options.providerOptions);
      let sandbox = await getCachedOrFetchSandbox({
        id: options.id,
        abortSignal: options.abortSignal,
        callOptions,
      });

      let exposedPorts = sandbox.routes.map(route => route.port);
      if (!exposedPorts.includes(options.port)) {
        sandbox = await getCachedOrFetchSandbox({
          id: options.id,
          abortSignal: options.abortSignal,
          callOptions,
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
      const callOptions = getVercelProviderOptions(options.providerOptions);
      const sandbox = await getCachedOrFetchSandbox({
        id: options.id,
        abortSignal: options.abortSignal,
        callOptions,
      });
      const manager = getPolicyManager(options.id, sandbox);
      await manager.setNetworkPolicy(options.policy);
    },

    async doAddRequestTransformations(
      options: SandboxV4DoAddRequestTransformationsOptions,
    ): Promise<void> {
      options.abortSignal?.throwIfAborted();
      const callOptions = getVercelProviderOptions(options.providerOptions);
      const sandbox = await getCachedOrFetchSandbox({
        id: options.id,
        abortSignal: options.abortSignal,
        callOptions,
      });
      const manager = getPolicyManager(options.id, sandbox);
      await manager.addRequestTransformations(options.transformations);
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

function getVercelProviderOptions(
  providerOptions: Record<string, unknown> | undefined,
): VercelSandboxProviderOptions | undefined {
  const value = providerOptions?.vercel;
  if (value != null && typeof value === 'object') {
    return value as VercelSandboxProviderOptions;
  }
  return undefined;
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

  const stdout = new ReadableStream<Uint8Array>({
    start(controller) {
      controllers.stdout = controller;
    },
  });

  const stderr = new ReadableStream<Uint8Array>({
    start(controller) {
      controllers.stderr = controller;
    },
  });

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
        const target =
          message.stream === 'stdout' ? controllers.stdout : controllers.stderr;
        target?.enqueue(encoder.encode(message.data));
      }
      controllers.stdout?.close();
      controllers.stderr?.close();
    } catch {
      try {
        controllers.stdout?.close();
      } catch {}
      try {
        controllers.stderr?.close();
      } catch {}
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
