import type {
  Experimental_SandboxV4KeyValueMatcher as SandboxV4KeyValueMatcher,
  Experimental_SandboxV4NetworkPolicy as SandboxV4NetworkPolicy,
  Experimental_SandboxV4PortEndpoint as SandboxV4PortEndpoint,
  Experimental_SandboxV4Process as SandboxV4Process,
  Experimental_SandboxV4ReadFileEntry as SandboxV4ReadFileEntry,
  Experimental_SandboxV4RequestTransformation as SandboxV4RequestTransformation,
  Experimental_SandboxV4RunResult as SandboxV4RunResult,
  Experimental_SandboxV4Status as SandboxV4Status,
  Experimental_SandboxV4StringMatcher as SandboxV4StringMatcher,
} from '@ai-sdk/provider';
import type { ProviderOptions } from './provider-options';

/**
 * Common options accepted by every `Sandbox` and `SandboxWorkspace` method.
 */
export type SandboxCallOptions = {
  /**
   * Signal that can be used to abort the operation.
   */
  readonly abortSignal?: AbortSignal;

  /**
   * Additional provider-specific options.
   */
  readonly providerOptions?: ProviderOptions;
};

/**
 * Lifecycle status of a `Sandbox`. Unprovisioned lazy sandboxes report `'not-created'`.
 */
export type SandboxStatus = SandboxV4Status | 'not-created';

/**
 * Outbound network policy applied by the sandbox runtime.
 */
export type SandboxNetworkPolicy = SandboxV4NetworkPolicy;

/**
 * String matcher used in outbound request transformation rules.
 */
export type SandboxStringMatcher = SandboxV4StringMatcher;

/**
 * Key/value matcher used in outbound request transformation rules.
 */
export type SandboxKeyValueMatcher = SandboxV4KeyValueMatcher;

/**
 * Outbound HTTP/HTTPS request transformation applied outside the sandbox boundary.
 */
export type SandboxRequestTransformation = SandboxV4RequestTransformation;

/**
 * Connection details for a sandbox-exposed port.
 */
export type SandboxPortEndpoint = SandboxV4PortEndpoint;

/**
 * Handle to a process spawned in a sandbox.
 */
export type SandboxProcess = SandboxV4Process;

/**
 * Handle to a process spawned with `stdin: 'pipe'`.
 */
export type WritableSandboxProcess = SandboxProcess & {
  /**
   * Stream of bytes written to the process's standard input. Closing the stream
   * delivers EOF after pending writes without terminating the process.
   */
  readonly stdin: WritableStream<Uint8Array>;
};

/**
 * Options for spawning a command in a sandbox workspace.
 */
export type SandboxSpawnOptions = SandboxCallOptions & {
  /**
   * Command to execute via a fresh non-login `bash -c <command>`.
   */
  readonly command: string;

  /**
   * Working directory to execute the command in.
   */
  readonly workingDirectory?: string;

  /**
   * Environment variables to set for this command. Merged over create-time env;
   * values here take precedence.
   */
  readonly env?: Readonly<Record<string, string>>;

  /**
   * Standard input handling. Defaults to `'ignore'`.
   */
  readonly stdin?: 'pipe' | 'ignore';
};

export type SandboxSpawnOptionsWithStdin = Omit<
  SandboxSpawnOptions,
  'stdin'
> & {
  readonly stdin: 'pipe';
};

export type SandboxSpawnOptionsWithoutStdin = Omit<
  SandboxSpawnOptions,
  'stdin'
> & {
  readonly stdin?: 'ignore';
};

/**
 * Options for running a command to completion in a sandbox workspace.
 */
export type SandboxRunOptions = Omit<SandboxSpawnOptions, 'stdin'>;

/**
 * Result of running a command to completion in a sandbox workspace.
 */
export type SandboxRunResult = SandboxV4RunResult;

/**
 * Options for reading multiple files from a sandbox workspace.
 */
export type SandboxReadFilesOptions = SandboxCallOptions & {
  readonly paths: ReadonlyArray<string>;
};

/**
 * One file entry returned by `SandboxWorkspace.readFiles`.
 */
export type SandboxReadFileEntry = SandboxV4ReadFileEntry;

/**
 * Options for reading one file from a sandbox workspace.
 */
export type SandboxReadFileOptions = SandboxCallOptions & {
  readonly path: string;
};

/**
 * Options for reading one file as raw bytes from a sandbox workspace.
 */
export type SandboxReadBinaryFileOptions = SandboxReadFileOptions;

/**
 * Options for reading one text file from a sandbox workspace.
 */
export type SandboxReadTextFileOptions = SandboxReadFileOptions & {
  /**
   * Text encoding used to decode the file bytes. Defaults to `"utf-8"`.
   */
  readonly encoding?: string;

  /**
   * 1-based inclusive start line. Defaults to 1.
   */
  readonly startLine?: number;

  /**
   * 1-based inclusive end line. When past the file's line count, the read
   * returns through EOF without error.
   */
  readonly endLine?: number;
};

/**
 * One file to write to a sandbox workspace.
 */
export type SandboxWriteFile = {
  readonly path: string;
  readonly content: string | Uint8Array | ReadableStream<Uint8Array>;
};

/**
 * Options for writing one or more files to a sandbox workspace.
 */
export type SandboxWriteFilesOptions = SandboxCallOptions & {
  readonly files: ReadonlyArray<SandboxWriteFile>;
};

/**
 * Options for resolving a sandbox-exposed port endpoint.
 */
export type SandboxGetPortEndpointOptions = SandboxCallOptions & {
  readonly port: number;
};

/**
 * Options for setting a sandbox's outbound network policy.
 */
export type SandboxSetNetworkPolicyOptions = SandboxCallOptions & {
  readonly policy: SandboxNetworkPolicy;
};

/**
 * Options for adding outbound request transformations to a sandbox.
 */
export type SandboxAddRequestTransformationsOptions = SandboxCallOptions & {
  readonly transformations: ReadonlyArray<SandboxRequestTransformation>;
};

/**
 * Provider-agnostic recipe for preparing a sandbox template.
 */
export type SandboxTemplate = {
  /**
   * Cache key for the template. Change whenever `prepare` changes.
   */
  readonly identity: string;

  /**
   * Callback that populates the sandbox before snapshotting or use.
   */
  readonly prepare: (options: {
    readonly sandbox: Sandbox & { readonly id: string };
    readonly abortSignal?: AbortSignal;
  }) => Promise<void>;
};

/**
 * Shell and filesystem surface exposed to tools via `experimental_sandboxWorkspace`.
 * Does not expose sandbox id, lifecycle, or network configuration methods.
 */
export type SandboxWorkspace = {
  /**
   * Spawn a process in the sandbox.
   */
  readonly spawn: {
    (options: SandboxSpawnOptionsWithStdin): Promise<WritableSandboxProcess>;
    (options: SandboxSpawnOptionsWithoutStdin): Promise<SandboxProcess>;
    (options: SandboxSpawnOptions): Promise<SandboxProcess>;
  };

  /**
   * Run a command to completion in the sandbox. Falls back to `spawn` when the
   * provider does not implement `doRun`.
   */
  readonly run: (options: SandboxRunOptions) => Promise<SandboxRunResult>;

  /**
   * Read multiple files from the sandbox as byte streams, preserving input order.
   * Missing files have `content: null`.
   */
  readonly readFiles: (
    options: SandboxReadFilesOptions,
  ) => Promise<Array<SandboxReadFileEntry>>;

  /**
   * Read one file from the sandbox as a stream of bytes. Resolves to `null`
   * when the file does not exist.
   */
  readonly readFile: (
    options: SandboxReadFileOptions,
  ) => Promise<ReadableStream<Uint8Array> | null>;

  /**
   * Read one text file from the sandbox, decoded using the requested encoding.
   * Resolves to `null` when the file does not exist.
   */
  readonly readTextFile: (
    options: SandboxReadTextFileOptions,
  ) => Promise<string | null>;

  /**
   * Read one file from the sandbox as raw bytes. Resolves to `null` when the
   * file does not exist.
   */
  readonly readBinaryFile: (
    options: SandboxReadBinaryFileOptions,
  ) => Promise<Uint8Array | null>;

  /**
   * Write one or more files to the sandbox. Creates missing parent directories.
   */
  readonly writeFiles: (options: SandboxWriteFilesOptions) => Promise<void>;
};

/**
 * Full sandbox handle with lifecycle, configuration, and workspace access.
 */
export type Sandbox = {
  /**
   * Sandbox identifier. `undefined` until a lazy sandbox is provisioned.
   */
  readonly id: string | undefined;

  /**
   * Shell and filesystem workspace for this sandbox.
   */
  readonly workspace: SandboxWorkspace;

  // lifecycle
  getStatus(options?: SandboxCallOptions): Promise<SandboxStatus>;
  stop(options?: SandboxCallOptions): Promise<void>;
  resume(options?: SandboxCallOptions): Promise<void>;
  delete(options?: SandboxCallOptions): Promise<void>;

  // configuration
  getPortEndpoint(
    options: SandboxGetPortEndpointOptions,
  ): Promise<SandboxPortEndpoint>;
  setNetworkPolicy(options: SandboxSetNetworkPolicyOptions): Promise<void>;
  addRequestTransformations(
    options: SandboxAddRequestTransformationsOptions,
  ): Promise<void>;
};
