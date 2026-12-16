import {
  WORKFLOW_DESERIALIZE,
  WORKFLOW_SERIALIZE,
  type Experimental_Sandbox as Sandbox,
} from '@ai-sdk/provider-utils';
import { describe, expect, test, vi } from 'vitest';
import {
  DefaultHarnessAgentSession,
  type HarnessAgentSandboxResolver,
} from './harness-agent-session';

describe('DefaultHarnessAgentSession', () => {
  test('derives the stream name from a Workflow run ID', () => {
    const session = new DefaultHarnessAgentSession({
      sessionId: 'session-id',
      sandboxId: 'sandbox-id',
      runId: 'wrun_01ABC',
    });

    expect(session.getStreamName()).toBe('strm_01ABC_harness_agent');
  });

  test('keeps the stream name after serialization', () => {
    const session = new DefaultHarnessAgentSession({
      sessionId: 'session-id',
      sandboxId: 'sandbox-id',
      runId: 'wrun_01ABC',
    });
    const restored = DefaultHarnessAgentSession[WORKFLOW_DESERIALIZE](
      DefaultHarnessAgentSession[WORKFLOW_SERIALIZE](session),
    );

    expect(restored.getStreamName()).toBe(session.getStreamName());
  });

  test('returns a supplied sandbox without resolving it', async () => {
    const sandbox = {} as Sandbox;
    const resolver = vi.fn(async () => ({}) as Sandbox);
    const session = new DefaultHarnessAgentSession({
      sessionId: 'session-id',
      sandboxId: 'sandbox-id',
      runId: 'run-id',
      sandbox,
    });
    session.setSandboxResolver(resolver);

    await expect(session.getSandbox()).resolves.toBe(sandbox);
    expect(resolver).not.toHaveBeenCalled();
  });

  test('lazily resolves and caches the sandbox', async () => {
    const sandbox = {} as Sandbox;
    const resolver = vi.fn(async () => sandbox);
    const session = new DefaultHarnessAgentSession({
      sessionId: 'session-id',
      sandboxId: 'sandbox-id',
      runId: 'run-id',
    });
    session.setSandboxResolver(resolver);

    await expect(session.getSandbox()).resolves.toBe(sandbox);
    await expect(session.getSandbox()).resolves.toBe(sandbox);
    expect(resolver).toHaveBeenCalledTimes(1);
    expect(resolver).toHaveBeenCalledWith({
      sandboxId: 'sandbox-id',
      abortSignal: expect.any(AbortSignal),
    });
  });

  test('aborts an in-progress sandbox lookup when its resolver is replaced', async () => {
    const session = new DefaultHarnessAgentSession({
      sessionId: 'session-id',
      sandboxId: 'sandbox-id',
      runId: 'run-id',
    });
    const sandbox = {} as Sandbox;
    let resolutionAbortSignal: AbortSignal | undefined;
    const staleResolver: HarnessAgentSandboxResolver = ({ abortSignal }) => {
      resolutionAbortSignal = abortSignal;
      return new Promise<Sandbox>((_, reject) => {
        abortSignal.addEventListener(
          'abort',
          () => reject(new Error('sandbox lookup aborted')),
          { once: true },
        );
      });
    };
    const currentResolver: HarnessAgentSandboxResolver = async ({
      abortSignal,
    }) => {
      expect(abortSignal.aborted).toBe(false);
      return sandbox;
    };
    const staleResolverSpy = vi.fn(staleResolver);
    const currentResolverSpy = vi.fn(currentResolver);

    session.setSandboxResolver(staleResolverSpy);
    const pendingResolution = session.getSandbox();
    const pendingRejection = expect(pendingResolution).rejects.toThrow(
      'sandbox lookup aborted',
    );
    expect(resolutionAbortSignal?.aborted).toBe(false);

    session.setSandboxResolver(currentResolverSpy);
    expect(resolutionAbortSignal?.aborted).toBe(true);
    await pendingRejection;

    await expect(session.getSandbox()).resolves.toBe(sandbox);
    expect(staleResolverSpy).toHaveBeenCalledWith({
      sandboxId: 'sandbox-id',
      abortSignal: resolutionAbortSignal,
    });
    expect(currentResolverSpy).toHaveBeenCalledWith({
      sandboxId: 'sandbox-id',
      abortSignal: expect.any(AbortSignal),
    });
  });

  test('serializes only session identity', async () => {
    const sandbox = {} as Sandbox;
    const session = new DefaultHarnessAgentSession({
      sessionId: 'session-id',
      sandboxId: 'sandbox-id',
      runId: 'run-id',
      sandbox,
    });
    session.setSandboxResolver(async () => sandbox);

    const serialized = DefaultHarnessAgentSession[WORKFLOW_SERIALIZE](session);
    expect(serialized).toEqual({
      sessionId: 'session-id',
      sandboxId: 'sandbox-id',
      runId: 'run-id',
    });

    const restored =
      DefaultHarnessAgentSession[WORKFLOW_DESERIALIZE](serialized);
    await expect(restored.getSandbox()).rejects.toThrow(
      'no sandbox or sandbox resolver is available',
    );
  });
});
