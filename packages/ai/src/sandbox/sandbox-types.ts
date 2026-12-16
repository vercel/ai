import type {
  Experimental_SandboxProviderV4 as SandboxProviderV4,
  ProviderV4,
} from '@ai-sdk/provider';
import type {
  Experimental_Sandbox as Sandbox,
  Experimental_SandboxNetworkPolicy as SandboxNetworkPolicy,
  Experimental_SandboxTemplate as SandboxTemplate,
  ProviderOptions,
} from '@ai-sdk/provider-utils';

/**
 * Provider or lower-level sandbox provider interface accepted by core sandbox functions.
 */
export type SandboxProvider =
  | SandboxProviderV4
  | (ProviderV4 & {
      experimental_sandbox(): SandboxProviderV4;
    })
  | {
      experimental_sandbox(): SandboxProviderV4;
    }
  | ProviderV4;

type BaseCreateSandboxOptions = {
  /**
   * Provider used to manage the sandbox.
   */
  readonly provider: SandboxProvider;

  /**
   * Default environment variables applied to commands run in the sandbox.
   */
  readonly env?: Readonly<Record<string, string>>;

  /**
   * Initial outbound network policy for the sandbox.
   */
  readonly networkPolicy?: SandboxNetworkPolicy;

  /**
   * TCP ports to expose from the sandbox.
   */
  readonly ports?: ReadonlyArray<number>;

  /**
   * Timeout in milliseconds of running time until auto-stop; restarts on resume.
   */
  readonly timeout?: number;

  /**
   * Additional provider-specific options.
   */
  readonly providerOptions?: ProviderOptions;

  /**
   * Optional abort signal to cancel sandbox creation.
   */
  readonly abortSignal?: AbortSignal;
};

/**
 * Options for creating a sandbox with `experimental_createSandbox`.
 * `template` and `snapshotId` are mutually exclusive.
 */
export type CreateSandboxOptions = BaseCreateSandboxOptions &
  (
    | {
        readonly template?: SandboxTemplate;
        readonly snapshotId?: never;
      }
    | {
        readonly template?: never;
        readonly snapshotId?: string;
      }
  );

/**
 * Options for creating a lazily-provisioned sandbox with `experimental_lazySandbox`.
 */
export type LazySandboxOptions = CreateSandboxOptions & {
  /**
   * Called once after the sandbox is provisioned with `sandbox.id` populated.
   */
  readonly onCreate?: (options: {
    readonly sandbox: Sandbox & { readonly id: string };
  }) => void | PromiseLike<void>;
};

/**
 * Options for looking up an existing sandbox by ID.
 */
export type GetSandboxOptions = {
  readonly provider: SandboxProvider;
  readonly sandboxId: string;
  readonly providerOptions?: ProviderOptions;
  readonly abortSignal?: AbortSignal;
};

/**
 * Options for listing sandboxes from a provider.
 */
export type ListSandboxesOptions = {
  readonly provider: SandboxProvider;
  readonly providerOptions?: ProviderOptions;
  readonly abortSignal?: AbortSignal;
};

/**
 * Options for stopping a sandbox directly by ID.
 */
export type StopSandboxOptions = {
  readonly provider: SandboxProvider;
  readonly sandboxId: string;
  readonly providerOptions?: ProviderOptions;
  readonly abortSignal?: AbortSignal;
};

/**
 * Options for resuming a sandbox directly by ID.
 */
export type ResumeSandboxOptions = {
  readonly provider: SandboxProvider;
  readonly sandboxId: string;
  readonly providerOptions?: ProviderOptions;
  readonly abortSignal?: AbortSignal;
};

/**
 * Options for deleting a sandbox directly by ID.
 */
export type DeleteSandboxOptions = {
  readonly provider: SandboxProvider;
  readonly sandboxId: string;
  readonly providerOptions?: ProviderOptions;
  readonly abortSignal?: AbortSignal;
};
