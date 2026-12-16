import {
  WORKFLOW_DESERIALIZE,
  WORKFLOW_SERIALIZE,
  type Experimental_Sandbox as Sandbox,
} from '@ai-sdk/provider-utils';

/**
 * Resolves a sandbox from its stable sandbox ID.
 */
export type HarnessAgentSandboxResolver = (options: {
  /** Stable identifier used to look up the sandbox. */
  sandboxId: string;
  /** Aborts sandbox lookup when the resolver is replaced. */
  abortSignal: AbortSignal;
}) => Sandbox | PromiseLike<Sandbox>;

/**
 * Session identity and sandbox access used by HarnessAgent.
 */
export type HarnessAgentSession = {
  /**
   * Stable identifier for this agent session.
   */
  readonly sessionId: string;

  /**
   * Stable identifier used to reacquire the session's sandbox.
   */
  readonly sandboxId: string;

  /**
   * ID of the World run that holds the session's log and stream. A session
   * always maps to exactly one run, created with the session; the World mints
   * its ID, independent of `sessionId`.
   */
  readonly runId: string;

  /**
   * Returns the name of the World stream that holds the stream parts
   * HarnessAgent emits for this session. Must return the same name on every
   * call, including after the session is serialized and restored, and must
   * not be shared with any other session.
   */
  getStreamName(): string;

  /**
   * Rebinds lazy lookup to the current agent and aborts any in-progress lookup.
   */
  setSandboxResolver(sandboxResolver: HarnessAgentSandboxResolver): void;

  /**
   * Resolves the sandbox for the current agent operation.
   */
  getSandbox(): Promise<Sandbox>;
};

/**
 * Session identity shared by durable and in-memory HarnessAgent execution.
 *
 * Serialization preserves only the IDs. The current agent supplies sandbox
 * access at runtime, which is retained in memory or resolved lazily as needed.
 */
export class DefaultHarnessAgentSession implements HarnessAgentSession {
  readonly sessionId: string;
  readonly sandboxId: string;
  readonly runId: string;
  private sandbox: Sandbox | undefined;
  private sandboxResolver: HarnessAgentSandboxResolver | undefined;
  private sandboxResolutionPromise: Promise<Sandbox> | undefined;
  private sandboxResolutionAbortController: AbortController | undefined;

  /**
   * Persists only stable identity, leaving process-local sandbox access behind.
   */
  static [WORKFLOW_SERIALIZE](session: DefaultHarnessAgentSession) {
    return {
      sessionId: session.sessionId,
      sandboxId: session.sandboxId,
      runId: session.runId,
    };
  }

  /**
   * Recreates a session handle without runtime sandbox references.
   */
  static [WORKFLOW_DESERIALIZE](data: {
    sessionId: string;
    sandboxId: string;
    runId: string;
  }) {
    return new DefaultHarnessAgentSession(data);
  }

  /**
   * Creates a session with optional in-memory sandbox access.
   */
  constructor(options: {
    sessionId: string;
    sandboxId: string;
    runId: string;
    sandbox?: Sandbox;
  }) {
    this.sessionId = options.sessionId;
    this.sandboxId = options.sandboxId;
    this.runId = options.runId;
    this.sandbox = options.sandbox;
  }

  /**
   * Derives the stream name from the run ID, following the Workflow convention
   * of naming a run's streams `strm_<id>_<suffix>`.
   */
  getStreamName(): string {
    return this.runId.replace(/^wrun_/, 'strm_') + '_harness_agent';
  }

  /**
   * Rebinds lookup to the current agent and aborts any in-progress lookup.
   */
  setSandboxResolver(sandboxResolver: HarnessAgentSandboxResolver): void {
    const activeResolutionAbortController =
      this.sandboxResolutionAbortController;
    this.sandboxResolutionAbortController = undefined;
    this.sandboxResolutionPromise = undefined;
    this.sandboxResolver = sandboxResolver;
    activeResolutionAbortController?.abort();
  }

  /**
   * Returns the retained sandbox or lazily resolves and caches it.
   * Rejects when neither a sandbox nor a resolver is available.
   */
  async getSandbox(): Promise<Sandbox> {
    if (this.sandbox != null) {
      return this.sandbox;
    }

    if (this.sandboxResolutionPromise != null) {
      return this.sandboxResolutionPromise;
    }

    if (this.sandboxResolver == null) {
      throw new Error(
        'HarnessAgentSession: no sandbox or sandbox resolver is available.',
      );
    }

    const abortController = new AbortController();
    this.sandboxResolutionAbortController = abortController;
    let sandboxResolutionPromise: Promise<Sandbox>;

    try {
      sandboxResolutionPromise = Promise.resolve(
        this.sandboxResolver({
          sandboxId: this.sandboxId,
          abortSignal: abortController.signal,
        }),
      );
    } catch (error) {
      if (this.sandboxResolutionAbortController === abortController) {
        this.sandboxResolutionAbortController = undefined;
      }
      throw error;
    }

    if (this.sandboxResolutionAbortController === abortController) {
      this.sandboxResolutionPromise = sandboxResolutionPromise;
    }

    try {
      const sandbox = await sandboxResolutionPromise;
      if (this.sandboxResolutionPromise === sandboxResolutionPromise) {
        this.sandbox = sandbox;
      }
      return sandbox;
    } finally {
      if (this.sandboxResolutionPromise === sandboxResolutionPromise) {
        this.sandboxResolutionPromise = undefined;
      }
      if (this.sandboxResolutionAbortController === abortController) {
        this.sandboxResolutionAbortController = undefined;
      }
    }
  }
}
