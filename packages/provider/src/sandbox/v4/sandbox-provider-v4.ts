import type { SharedV4ProviderOptions } from '../../shared';

/**
 * Common call options accepted by every `SandboxProviderV4` operation.
 */
export type SandboxV4CallOptions = {
  /**
   * Additional provider-specific options.
   */
  readonly providerOptions?: SharedV4ProviderOptions;

  /**
   * Optional abort signal to cancel the operation.
   */
  readonly abortSignal?: AbortSignal;
};

/**
 * Normalized lifecycle status for a sandbox.
 */
export type SandboxV4Status =
  | 'starting'
  | 'running'
  | 'stopping'
  | 'stopped'
  | 'failed';

/**
 * Summary information about a sandbox returned by `doGet` and `doList`.
 */
export type SandboxV4Info = {
  readonly id: string;
  readonly status: SandboxV4Status;
  /**
   * Provider's raw status string for debugging.
   */
  readonly rawStatus?: string;
};

/**
 * Outbound network policy applied by the sandbox runtime.
 */
export type SandboxV4NetworkPolicy =
  | { readonly mode: 'allow-all' }
  | { readonly mode: 'deny-all' }
  | {
      readonly mode: 'custom';
      readonly allowedHosts?: ReadonlyArray<string>;
      readonly allowedCIDRs?: ReadonlyArray<string>;
      readonly deniedCIDRs?: ReadonlyArray<string>;
    };

/**
 * String matcher used in outbound request transformation rules.
 */
export type SandboxV4StringMatcher =
  | { readonly exact: string }
  | { readonly startsWith: string }
  | { readonly regex: string };

/**
 * Key/value matcher used in outbound request transformation rules.
 */
export type SandboxV4KeyValueMatcher = {
  readonly key?: SandboxV4StringMatcher;
  readonly value?: SandboxV4StringMatcher;
};

/**
 * Outbound HTTP/HTTPS request transformation applied outside the sandbox boundary.
 */
export type SandboxV4RequestTransformation = {
  readonly match: {
    readonly host: string;
    readonly path?: SandboxV4StringMatcher;
    readonly method?: ReadonlyArray<string>;
    readonly queryString?: ReadonlyArray<SandboxV4KeyValueMatcher>;
    readonly headers?: ReadonlyArray<SandboxV4KeyValueMatcher>;
  };
  readonly transform: {
    readonly headers: Readonly<Record<string, string>>;
  };
};

/**
 * Connection details for a sandbox-exposed port.
 */
export type SandboxV4PortEndpoint = {
  readonly url: string;
  readonly headers?: Readonly<Record<string, string>>;
};

/**
 * Options for creating a sandbox via `SandboxProviderV4.doCreate`.
 */
export type SandboxV4CreateOptions = SandboxV4CallOptions & {
  /**
   * Default environment variables applied to commands run in the sandbox.
   */
  readonly env?: Readonly<Record<string, string>>;

  /**
   * Initial outbound network policy for the sandbox.
   */
  readonly networkPolicy?: SandboxV4NetworkPolicy;

  /**
   * TCP ports to expose from the sandbox.
   */
  readonly ports?: ReadonlyArray<number>;

  /**
   * Timeout in milliseconds of running time until auto-stop; restarts on resume.
   */
  readonly timeout?: number;

  /**
   * Provider-specific snapshot identifier to create the sandbox from.
   */
  readonly snapshotId?: string;
};

/**
 * Template recipe passed to `SandboxProviderV4.doPrepareTemplate`.
 */
export type SandboxV4Template = {
  /**
   * Cache key for the prepared template. Change whenever `prepare` changes.
   */
  readonly identity: string;

  /**
   * Callback that populates a builder sandbox identified by `id` before snapshotting.
   */
  readonly prepare: (options: {
    readonly id: string;
    readonly abortSignal?: AbortSignal;
  }) => Promise<void>;
};

export type SandboxV4PrepareTemplateOptions = SandboxV4Template &
  SandboxV4CallOptions;

export type SandboxV4GetOptions = SandboxV4CallOptions & {
  readonly id: string;
};

export type SandboxV4DeleteOptions = SandboxV4CallOptions & {
  readonly id: string;
};

export type SandboxV4StopOptions = SandboxV4CallOptions & {
  readonly id: string;
};

export type SandboxV4ResumeOptions = SandboxV4CallOptions & {
  readonly id: string;
};

export type SandboxV4ListOptions = SandboxV4CallOptions;

/**
 * Options for spawning a command in the sandbox.
 */
export type SandboxV4SpawnOptions = SandboxV4CallOptions & {
  /**
   * Command executed via a fresh non-login `bash -c <command>`.
   */
  readonly command: string;

  /**
   * Working directory for the command. Relative paths resolve against the
   * sandbox's default working directory.
   */
  readonly workingDirectory?: string;

  /**
   * Per-command environment variables merged over create-time `env`.
   */
  readonly env?: Readonly<Record<string, string>>;

  /**
   * Standard input handling. Defaults to `'ignore'`.
   */
  readonly stdin?: 'pipe' | 'ignore';
};

export type SandboxV4DoSpawnOptions = SandboxV4SpawnOptions & {
  readonly id: string;
};

/**
 * Handle to a spawned process inside a sandbox.
 */
export type SandboxV4Process = {
  /**
   * Writable stream for standard input. Present only when `stdin: 'pipe'`.
   */
  readonly stdin?: WritableStream<Uint8Array>;

  /**
   * Readable stream of standard output bytes.
   */
  readonly stdout: ReadableStream<Uint8Array>;

  /**
   * Readable stream of standard error bytes.
   */
  readonly stderr: ReadableStream<Uint8Array>;

  /**
   * Resolves with the process exit code. Never rejects once the process has
   * started, even on non-zero exit, kill, or abort.
   */
  readonly exited: Promise<{ exitCode: number }>;

  /**
   * Terminates the process. Idempotent.
   */
  kill(): Promise<void>;
};

/**
 * Options for running a command to completion in the sandbox.
 */
export type SandboxV4RunOptions = Omit<SandboxV4SpawnOptions, 'stdin'>;

export type SandboxV4DoRunOptions = SandboxV4RunOptions & {
  readonly id: string;
};

/**
 * Result of running a command to completion in the sandbox.
 */
export type SandboxV4RunResult = {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
};

/**
 * One file entry returned by `doReadFiles`.
 */
export type SandboxV4ReadFileEntry = {
  readonly path: string;
  readonly content: ReadableStream<Uint8Array> | null;
};

export type SandboxV4DoReadFilesOptions = SandboxV4CallOptions & {
  readonly id: string;
  readonly paths: ReadonlyArray<string>;
};

/**
 * One file entry passed to `doWriteFiles`.
 */
export type SandboxV4WriteFile = {
  readonly path: string;
  readonly content: ReadableStream<Uint8Array>;
};

export type SandboxV4DoWriteFilesOptions = SandboxV4CallOptions & {
  readonly id: string;
  readonly files: ReadonlyArray<SandboxV4WriteFile>;
};

export type SandboxV4DoGetPortEndpointOptions = SandboxV4CallOptions & {
  readonly id: string;
  readonly port: number;
};

export type SandboxV4DoSetNetworkPolicyOptions = SandboxV4CallOptions & {
  readonly id: string;
  readonly policy: SandboxV4NetworkPolicy;
};

export type SandboxV4DoAddRequestTransformationsOptions =
  SandboxV4CallOptions & {
    readonly id: string;
    readonly transformations: ReadonlyArray<SandboxV4RequestTransformation>;
  };

/**
 * Specification for a sandbox provider implementing interface version 4.
 */
export interface SandboxProviderV4 {
  /**
   * The sandbox provider must specify which interface version it implements.
   */
  readonly specificationVersion: 'v4';

  /**
   * Provider ID (e.g. `'vercel.sandbox'`, `'just-bash.sandbox'`).
   */
  readonly provider: string;

  // lifecycle: required
  doCreate(options: SandboxV4CreateOptions): PromiseLike<{ id: string }>;
  doGet(options: SandboxV4GetOptions): PromiseLike<SandboxV4Info>;
  doDelete(options: SandboxV4DeleteOptions): PromiseLike<void>;

  // lifecycle: optional (presence declares capability)
  doStop?(options: SandboxV4StopOptions): PromiseLike<void>;
  doResume?(options: SandboxV4ResumeOptions): PromiseLike<void>;
  doList?(options: SandboxV4ListOptions): PromiseLike<Array<SandboxV4Info>>;
  doPrepareTemplate?(
    options: SandboxV4PrepareTemplateOptions,
  ): PromiseLike<{ snapshotId: string }>;

  // workspace: required
  doSpawn(options: SandboxV4DoSpawnOptions): PromiseLike<SandboxV4Process>;
  doReadFiles(
    options: SandboxV4DoReadFilesOptions,
  ): PromiseLike<Array<SandboxV4ReadFileEntry>>;
  doWriteFiles(options: SandboxV4DoWriteFilesOptions): PromiseLike<void>;

  // workspace: optional (core falls back to doSpawn)
  doRun?(options: SandboxV4DoRunOptions): PromiseLike<SandboxV4RunResult>;

  // configuration: optional (no fallback)
  doGetPortEndpoint?(
    options: SandboxV4DoGetPortEndpointOptions,
  ): PromiseLike<SandboxV4PortEndpoint>;
  doSetNetworkPolicy?(
    options: SandboxV4DoSetNetworkPolicyOptions,
  ): PromiseLike<void>;
  doAddRequestTransformations?(
    options: SandboxV4DoAddRequestTransformationsOptions,
  ): PromiseLike<void>;
}
