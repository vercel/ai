import {
  UnsupportedFunctionalityError,
  type Experimental_SandboxProviderV4 as SandboxProviderV4,
} from '@ai-sdk/provider';
import {
  extractLines,
  type Experimental_Sandbox as Sandbox,
  type Experimental_SandboxProcess as SandboxProcess,
  type Experimental_SandboxRunOptions as SandboxRunOptions,
  type Experimental_SandboxRunResult as SandboxRunResult,
  type Experimental_SandboxSpawnOptions as SandboxSpawnOptions,
  type Experimental_SandboxSpawnOptionsWithoutStdin as SandboxSpawnOptionsWithoutStdin,
  type Experimental_SandboxSpawnOptionsWithStdin as SandboxSpawnOptionsWithStdin,
  type Experimental_SandboxWorkspace as SandboxWorkspace,
  type Experimental_WritableSandboxProcess as WritableSandboxProcess,
} from '@ai-sdk/provider-utils';
import { InvalidArgumentError } from '../error/invalid-argument-error';
import type {
  CreateSandboxOptions,
  DeleteSandboxOptions,
  GetSandboxOptions,
  LazySandboxOptions,
  ListSandboxesOptions,
  ResumeSandboxOptions,
  SandboxProvider,
  StopSandboxOptions,
} from './sandbox-types';

const utf8Encoder = new TextEncoder();

/**
 * Creates a new sandbox on the given provider.
 */
export async function createSandbox(
  options: CreateSandboxOptions,
): Promise<Sandbox & { readonly id: string }> {
  validateCreateSandboxOptions(options);

  const sandboxProvider = resolveSandboxProvider(options.provider);
  const {
    env,
    networkPolicy,
    ports,
    timeout,
    template,
    snapshotId,
    providerOptions,
    abortSignal,
  } = options;

  abortSignal?.throwIfAborted();

  if (template != null) {
    if (sandboxProvider.doPrepareTemplate != null) {
      const prepared = await sandboxProvider.doPrepareTemplate({
        identity: template.identity,
        prepare: async ({ id, abortSignal: prepareAbortSignal }) => {
          await template.prepare({
            sandbox: createSandboxHandle({ provider: sandboxProvider, id }),
            abortSignal: prepareAbortSignal,
          });
        },
        providerOptions,
        abortSignal,
      });

      const { id } = await sandboxProvider.doCreate({
        env,
        networkPolicy,
        ports,
        timeout,
        snapshotId: prepared.snapshotId,
        providerOptions,
        abortSignal,
      });

      return createSandboxHandle({ provider: sandboxProvider, id });
    }

    const { id } = await sandboxProvider.doCreate({
      env,
      networkPolicy,
      ports,
      timeout,
      providerOptions,
      abortSignal,
    });
    const sandbox = createSandboxHandle({ provider: sandboxProvider, id });

    try {
      abortSignal?.throwIfAborted();
      await template.prepare({ sandbox, abortSignal });
    } catch (error) {
      await Promise.resolve(
        sandboxProvider.doDelete({ id, providerOptions }),
      ).catch(() => undefined);
      throw error;
    }

    return sandbox;
  }

  const { id } = await sandboxProvider.doCreate({
    env,
    networkPolicy,
    ports,
    timeout,
    snapshotId,
    providerOptions,
    abortSignal,
  });

  return createSandboxHandle({ provider: sandboxProvider, id });
}

/**
 * Creates a lazily-provisioned sandbox handle.
 *
 * The underlying sandbox is not created until the first workspace or
 * configuration call. Concurrent first calls share a single creation.
 * `stop()`, `resume()`, and `delete()` are no-ops if never provisioned;
 * `getStatus()` returns `'not-created'` without a network call.
 */
export function lazySandbox(options: LazySandboxOptions): Sandbox {
  validateCreateSandboxOptions(options);
  resolveSandboxProvider(options.provider);

  const { onCreate, ...createOptions } = options;

  let created: (Sandbox & { readonly id: string }) | undefined;
  let ready: (Sandbox & { readonly id: string }) | undefined;
  let provisioning: Promise<Sandbox & { readonly id: string }> | undefined;

  const ensureProvisioned = async (): Promise<
    Sandbox & { readonly id: string }
  > => {
    if (ready != null) {
      return ready;
    }

    if (provisioning != null) {
      return provisioning;
    }

    const creation = (async () => {
      const sandbox = await createSandbox(createOptions);
      created = sandbox;
      if (onCreate != null) {
        try {
          await onCreate({ sandbox });
        } catch (error) {
          await Promise.resolve(sandbox.delete()).catch(() => undefined);
          created = undefined;
          throw error;
        }
      }
      ready = sandbox;
      return sandbox;
    })();

    provisioning = creation.catch(error => {
      provisioning = undefined;
      throw error;
    });

    return provisioning;
  };

  function spawn(
    spawnOptions: SandboxSpawnOptionsWithStdin,
  ): Promise<WritableSandboxProcess>;
  function spawn(
    spawnOptions: SandboxSpawnOptionsWithoutStdin,
  ): Promise<SandboxProcess>;
  function spawn(spawnOptions: SandboxSpawnOptions): Promise<SandboxProcess>;
  async function spawn(
    spawnOptions: SandboxSpawnOptions,
  ): Promise<SandboxProcess> {
    spawnOptions.abortSignal?.throwIfAborted();
    const sandbox = await ensureProvisioned();
    return sandbox.workspace.spawn(spawnOptions);
  }

  const workspace: SandboxWorkspace = {
    spawn,
    async run(runOptions) {
      runOptions.abortSignal?.throwIfAborted();
      const sandbox = await ensureProvisioned();
      return sandbox.workspace.run(runOptions);
    },
    async readFiles(readOptions) {
      readOptions.abortSignal?.throwIfAborted();
      const sandbox = await ensureProvisioned();
      return sandbox.workspace.readFiles(readOptions);
    },
    async readFile(readOptions) {
      readOptions.abortSignal?.throwIfAborted();
      const sandbox = await ensureProvisioned();
      return sandbox.workspace.readFile(readOptions);
    },
    async readTextFile(readOptions) {
      readOptions.abortSignal?.throwIfAborted();
      const sandbox = await ensureProvisioned();
      return sandbox.workspace.readTextFile(readOptions);
    },
    async readBinaryFile(readOptions) {
      readOptions.abortSignal?.throwIfAborted();
      const sandbox = await ensureProvisioned();
      return sandbox.workspace.readBinaryFile(readOptions);
    },
    async writeFiles(writeOptions) {
      writeOptions.abortSignal?.throwIfAborted();
      const sandbox = await ensureProvisioned();
      return sandbox.workspace.writeFiles(writeOptions);
    },
  };

  return {
    get id() {
      return created?.id;
    },
    workspace,
    async getStatus(callOptions) {
      if (ready == null) {
        if (provisioning == null) {
          return 'not-created';
        }
        try {
          const sandbox = await provisioning;
          return sandbox.getStatus(callOptions);
        } catch {
          if (created != null) {
            return created.getStatus(callOptions);
          }
          return 'not-created';
        }
      }
      return ready.getStatus(callOptions);
    },
    async stop(callOptions) {
      if (ready == null) {
        if (provisioning == null) {
          return;
        }
        await provisioning.catch(() => undefined);
      }
      if (created != null) {
        await created.stop(callOptions);
      }
    },
    async resume(callOptions) {
      if (ready == null) {
        if (provisioning == null) {
          return;
        }
        await provisioning.catch(() => undefined);
      }
      if (created != null) {
        await created.resume(callOptions);
      }
    },
    async delete(callOptions) {
      if (ready == null) {
        if (provisioning == null) {
          return;
        }
        await provisioning.catch(() => undefined);
      }
      if (created != null) {
        await created.delete(callOptions);
      }
    },
    async getPortEndpoint(portOptions) {
      portOptions.abortSignal?.throwIfAborted();
      const sandbox = await ensureProvisioned();
      return sandbox.getPortEndpoint(portOptions);
    },
    async setNetworkPolicy(policyOptions) {
      policyOptions.abortSignal?.throwIfAborted();
      const sandbox = await ensureProvisioned();
      return sandbox.setNetworkPolicy(policyOptions);
    },
    async addRequestTransformations(transformOptions) {
      transformOptions.abortSignal?.throwIfAborted();
      const sandbox = await ensureProvisioned();
      return sandbox.addRequestTransformations(transformOptions);
    },
  };
}

/**
 * Looks up an existing sandbox by ID and returns a `Sandbox` handle.
 * Throws `Experimental_SandboxNotFoundError` if the sandbox does not exist.
 */
export async function getSandbox({
  provider,
  sandboxId,
  providerOptions,
  abortSignal,
}: GetSandboxOptions): Promise<Sandbox & { readonly id: string }> {
  const sandboxProvider = resolveSandboxProvider(provider);
  const info = await sandboxProvider.doGet({
    id: sandboxId,
    providerOptions,
    abortSignal,
  });

  return createSandboxHandle({ provider: sandboxProvider, id: info.id });
}

/**
 * Lists sandboxes from the provider.
 */
export async function listSandboxes({
  provider,
  providerOptions,
  abortSignal,
}: ListSandboxesOptions): Promise<Array<Sandbox & { readonly id: string }>> {
  const sandboxProvider = resolveSandboxProvider(provider);
  if (sandboxProvider.doList == null) {
    throw new UnsupportedFunctionalityError({
      functionality: 'sandbox listing',
      message: 'The provider does not support listing sandboxes.',
    });
  }

  const sandboxes = await sandboxProvider.doList({
    providerOptions,
    abortSignal,
  });

  return sandboxes.map(info =>
    createSandboxHandle({ provider: sandboxProvider, id: info.id }),
  );
}

/**
 * Stops a sandbox by ID in a single provider call.
 */
export async function stopSandbox({
  provider,
  sandboxId,
  providerOptions,
  abortSignal,
}: StopSandboxOptions): Promise<void> {
  const sandboxProvider = resolveSandboxProvider(provider);
  if (sandboxProvider.doStop == null) {
    throw new UnsupportedFunctionalityError({
      functionality: 'sandbox stop',
      message: 'The provider does not support stopping sandboxes.',
    });
  }

  await sandboxProvider.doStop({
    id: sandboxId,
    providerOptions,
    abortSignal,
  });
}

/**
 * Resumes a stopped sandbox by ID in a single provider call.
 */
export async function resumeSandbox({
  provider,
  sandboxId,
  providerOptions,
  abortSignal,
}: ResumeSandboxOptions): Promise<void> {
  const sandboxProvider = resolveSandboxProvider(provider);
  if (sandboxProvider.doResume == null) {
    throw new UnsupportedFunctionalityError({
      functionality: 'sandbox resume',
      message: 'The provider does not support resuming sandboxes.',
    });
  }

  await sandboxProvider.doResume({
    id: sandboxId,
    providerOptions,
    abortSignal,
  });
}

/**
 * Deletes a sandbox by ID in a single provider call.
 */
export async function deleteSandbox({
  provider,
  sandboxId,
  providerOptions,
  abortSignal,
}: DeleteSandboxOptions): Promise<void> {
  const sandboxProvider = resolveSandboxProvider(provider);
  await sandboxProvider.doDelete({
    id: sandboxId,
    providerOptions,
    abortSignal,
  });
}

function validateCreateSandboxOptions(options: {
  readonly template?: unknown;
  readonly snapshotId?: unknown;
}): void {
  if (options.template != null && options.snapshotId != null) {
    throw new InvalidArgumentError({
      parameter: 'template',
      value: options.template,
      message: 'Cannot specify both `template` and `snapshotId`.',
    });
  }
}

function isSandboxProviderV4(
  provider: SandboxProvider,
): provider is SandboxProviderV4 {
  const candidate = provider as Partial<SandboxProviderV4>;
  return (
    candidate.specificationVersion === 'v4' &&
    typeof candidate.provider === 'string' &&
    typeof candidate.doCreate === 'function' &&
    typeof candidate.doGet === 'function' &&
    typeof candidate.doDelete === 'function' &&
    typeof candidate.doSpawn === 'function' &&
    typeof candidate.doReadFiles === 'function' &&
    typeof candidate.doWriteFiles === 'function'
  );
}

function hasSandboxFactory(
  provider: SandboxProvider,
): provider is { experimental_sandbox(): SandboxProviderV4 } {
  return (
    typeof (provider as { experimental_sandbox?: unknown })
      .experimental_sandbox === 'function'
  );
}

function resolveSandboxProvider(provider: SandboxProvider): SandboxProviderV4 {
  if (isSandboxProviderV4(provider)) {
    return provider;
  }

  if (hasSandboxFactory(provider)) {
    return provider.experimental_sandbox();
  }

  throw new UnsupportedFunctionalityError({
    functionality: 'sandbox',
    message: 'The provider does not support sandboxes.',
  });
}

function createSandboxHandle({
  provider,
  id,
}: {
  provider: SandboxProviderV4;
  id: string;
}): Sandbox & { readonly id: string } {
  function spawn(
    options: SandboxSpawnOptionsWithStdin,
  ): Promise<WritableSandboxProcess>;
  function spawn(
    options: SandboxSpawnOptionsWithoutStdin,
  ): Promise<SandboxProcess>;
  function spawn(options: SandboxSpawnOptions): Promise<SandboxProcess>;
  async function spawn(options: SandboxSpawnOptions): Promise<SandboxProcess> {
    return await provider.doSpawn({
      command: options.command,
      ...(options.workingDirectory !== undefined
        ? { workingDirectory: options.workingDirectory }
        : {}),
      ...(options.env !== undefined ? { env: options.env } : {}),
      ...(options.stdin !== undefined ? { stdin: options.stdin } : {}),
      ...(options.abortSignal !== undefined
        ? { abortSignal: options.abortSignal }
        : {}),
      ...(options.providerOptions !== undefined
        ? { providerOptions: options.providerOptions }
        : {}),
      id,
    });
  }

  async function run(options: SandboxRunOptions): Promise<SandboxRunResult> {
    if (provider.doRun != null) {
      return await provider.doRun({
        command: options.command,
        ...(options.workingDirectory !== undefined
          ? { workingDirectory: options.workingDirectory }
          : {}),
        ...(options.env !== undefined ? { env: options.env } : {}),
        ...(options.abortSignal !== undefined
          ? { abortSignal: options.abortSignal }
          : {}),
        ...(options.providerOptions !== undefined
          ? { providerOptions: options.providerOptions }
          : {}),
        id,
      });
    }

    const proc = await provider.doSpawn({
      command: options.command,
      ...(options.workingDirectory !== undefined
        ? { workingDirectory: options.workingDirectory }
        : {}),
      ...(options.env !== undefined ? { env: options.env } : {}),
      ...(options.abortSignal !== undefined
        ? { abortSignal: options.abortSignal }
        : {}),
      ...(options.providerOptions !== undefined
        ? { providerOptions: options.providerOptions }
        : {}),
      stdin: 'ignore',
      id,
    });

    const [stdout, stderr, { exitCode }] = await Promise.all([
      readStreamToText(proc.stdout),
      readStreamToText(proc.stderr),
      proc.exited,
    ]);

    return { exitCode, stdout, stderr };
  }

  const workspace: SandboxWorkspace = {
    spawn,
    run,
    async readFiles(options) {
      return await provider.doReadFiles({
        paths: options.paths,
        ...(options.abortSignal !== undefined
          ? { abortSignal: options.abortSignal }
          : {}),
        ...(options.providerOptions !== undefined
          ? { providerOptions: options.providerOptions }
          : {}),
        id,
      });
    },
    async readFile({ path, abortSignal, providerOptions }) {
      const results = await provider.doReadFiles({
        id,
        paths: [path],
        abortSignal,
        providerOptions,
      });
      return results[0]?.content ?? null;
    },
    async readBinaryFile({ path, abortSignal, providerOptions }) {
      const stream = await workspace.readFile({
        path,
        abortSignal,
        providerOptions,
      });
      if (stream == null) {
        return null;
      }
      return await readStreamToUint8Array(stream);
    },
    async readTextFile({
      path,
      encoding,
      startLine,
      endLine,
      abortSignal,
      providerOptions,
    }) {
      const bytes = await workspace.readBinaryFile({
        path,
        abortSignal,
        providerOptions,
      });
      if (bytes == null) {
        return null;
      }
      const text = new TextDecoder(encoding ?? 'utf-8').decode(bytes);
      return extractLines({ text, startLine, endLine });
    },
    async writeFiles({ files, abortSignal, providerOptions }) {
      await provider.doWriteFiles({
        id,
        files: files.map(file => ({
          path: file.path,
          content: toByteStream(file.content),
        })),
        abortSignal,
        providerOptions,
      });
    },
  };

  return {
    id,
    workspace,
    async getStatus(options) {
      const info = await provider.doGet({
        id,
        abortSignal: options?.abortSignal,
        providerOptions: options?.providerOptions,
      });
      return info.status;
    },
    async stop(options) {
      if (provider.doStop == null) {
        throw new UnsupportedFunctionalityError({
          functionality: 'sandbox stop',
          message: 'The provider does not support stopping sandboxes.',
        });
      }
      await provider.doStop({
        id,
        abortSignal: options?.abortSignal,
        providerOptions: options?.providerOptions,
      });
    },
    async resume(options) {
      if (provider.doResume == null) {
        throw new UnsupportedFunctionalityError({
          functionality: 'sandbox resume',
          message: 'The provider does not support resuming sandboxes.',
        });
      }
      await provider.doResume({
        id,
        abortSignal: options?.abortSignal,
        providerOptions: options?.providerOptions,
      });
    },
    async delete(options) {
      await provider.doDelete({
        id,
        abortSignal: options?.abortSignal,
        providerOptions: options?.providerOptions,
      });
    },
    async getPortEndpoint(options) {
      if (provider.doGetPortEndpoint == null) {
        throw new UnsupportedFunctionalityError({
          functionality: 'sandbox port endpoints',
          message: 'The provider does not support sandbox port endpoints.',
        });
      }
      return await provider.doGetPortEndpoint({
        port: options.port,
        ...(options.abortSignal !== undefined
          ? { abortSignal: options.abortSignal }
          : {}),
        ...(options.providerOptions !== undefined
          ? { providerOptions: options.providerOptions }
          : {}),
        id,
      });
    },
    async setNetworkPolicy(options) {
      if (provider.doSetNetworkPolicy == null) {
        throw new UnsupportedFunctionalityError({
          functionality: 'sandbox network policy',
          message: 'The provider does not support sandbox network policies.',
        });
      }
      await provider.doSetNetworkPolicy({
        policy: options.policy,
        ...(options.abortSignal !== undefined
          ? { abortSignal: options.abortSignal }
          : {}),
        ...(options.providerOptions !== undefined
          ? { providerOptions: options.providerOptions }
          : {}),
        id,
      });
    },
    async addRequestTransformations(options) {
      if (provider.doAddRequestTransformations == null) {
        throw new UnsupportedFunctionalityError({
          functionality: 'sandbox request transformations',
          message:
            'The provider does not support sandbox request transformations.',
        });
      }
      await provider.doAddRequestTransformations({
        transformations: options.transformations,
        ...(options.abortSignal !== undefined
          ? { abortSignal: options.abortSignal }
          : {}),
        ...(options.providerOptions !== undefined
          ? { providerOptions: options.providerOptions }
          : {}),
        id,
      });
    },
  };
}

function toByteStream(
  content: string | Uint8Array | ReadableStream<Uint8Array>,
): ReadableStream<Uint8Array> {
  if (typeof content === 'string') {
    const bytes = utf8Encoder.encode(content);
    return new ReadableStream<Uint8Array>({
      start(controller) {
        if (bytes.byteLength > 0) {
          controller.enqueue(bytes);
        }
        controller.close();
      },
    });
  }

  if (content instanceof Uint8Array) {
    return new ReadableStream<Uint8Array>({
      start(controller) {
        if (content.byteLength > 0) {
          controller.enqueue(content);
        }
        controller.close();
      },
    });
  }

  return content;
}

async function readStreamToUint8Array(
  stream: ReadableStream<Uint8Array>,
): Promise<Uint8Array> {
  const reader = stream.getReader();
  const chunks: Array<Uint8Array> = [];
  let totalLength = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      if (value != null && value.byteLength > 0) {
        chunks.push(value);
        totalLength += value.byteLength;
      }
    }
  } finally {
    reader.releaseLock();
  }

  const result = new Uint8Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return result;
}

async function readStreamToText(
  stream: ReadableStream<Uint8Array>,
): Promise<string> {
  const bytes = await readStreamToUint8Array(stream);
  return new TextDecoder('utf-8').decode(bytes);
}
