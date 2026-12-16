import { describe, expect, it } from 'vitest';
import { AISDKError } from './ai-sdk-error';
import { SandboxNotFoundError } from './sandbox-not-found-error';
import { SandboxNotRunningError } from './sandbox-not-running-error';

describe('SandboxNotFoundError', () => {
  it('sets default message with sandboxId and supports isInstance', () => {
    const error = new SandboxNotFoundError({ sandboxId: 'sbx-123' });

    expect(error).toBeInstanceOf(Error);
    expect(AISDKError.isInstance(error)).toBe(true);
    expect(SandboxNotFoundError.isInstance(error)).toBe(true);
    expect(SandboxNotRunningError.isInstance(error)).toBe(false);
    expect(error.name).toBe('AI_SandboxNotFoundError');
    expect(error.sandboxId).toBe('sbx-123');
    expect(error.message).toBe('Sandbox "sbx-123" not found.');
  });

  it('supports default message without sandboxId and custom message/cause', () => {
    const empty = new SandboxNotFoundError();
    expect(empty.message).toBe('Sandbox not found.');
    expect(empty.sandboxId).toBeUndefined();

    const cause = new Error('404');
    const custom = new SandboxNotFoundError({
      sandboxId: 'sbx-1',
      message: 'Custom missing',
      cause,
    });
    expect(custom.message).toBe('Custom missing');
    expect(custom.cause).toBe(cause);
  });
});

describe('SandboxNotRunningError', () => {
  it('sets default message with sandboxId and supports isInstance', () => {
    const error = new SandboxNotRunningError({ sandboxId: 'sbx-456' });

    expect(error).toBeInstanceOf(Error);
    expect(AISDKError.isInstance(error)).toBe(true);
    expect(SandboxNotRunningError.isInstance(error)).toBe(true);
    expect(SandboxNotFoundError.isInstance(error)).toBe(false);
    expect(error.name).toBe('AI_SandboxNotRunningError');
    expect(error.sandboxId).toBe('sbx-456');
    expect(error.message).toBe('Sandbox "sbx-456" is not running.');
  });

  it('supports default message without sandboxId and custom message/cause', () => {
    const empty = new SandboxNotRunningError();
    expect(empty.message).toBe('Sandbox is not running.');
    expect(empty.sandboxId).toBeUndefined();

    const cause = new Error('stopped');
    const custom = new SandboxNotRunningError({
      sandboxId: 'sbx-2',
      message: 'Custom stopped',
      cause,
    });
    expect(custom.message).toBe('Custom stopped');
    expect(custom.cause).toBe(cause);
  });
});
