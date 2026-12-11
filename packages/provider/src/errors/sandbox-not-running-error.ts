import { AISDKError } from './ai-sdk-error';

const name = 'AI_SandboxNotRunningError';
const marker = `vercel.ai.error.${name}`;
const symbol = Symbol.for(marker);

/**
 * Thrown when a workspace operation is called on a sandbox that is not running.
 */
export class SandboxNotRunningError extends AISDKError {
  private readonly [symbol] = true; // used in isInstance

  readonly sandboxId?: string;

  constructor({
    sandboxId,
    message = sandboxId != null
      ? `Sandbox "${sandboxId}" is not running.`
      : 'Sandbox is not running.',
    cause,
  }: {
    sandboxId?: string;
    message?: string;
    cause?: unknown;
  } = {}) {
    super({ name, message, cause });

    this.sandboxId = sandboxId;
  }

  static isInstance(error: unknown): error is SandboxNotRunningError {
    return AISDKError.hasMarker(error, marker);
  }
}
