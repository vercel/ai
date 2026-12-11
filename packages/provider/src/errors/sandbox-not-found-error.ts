import { AISDKError } from './ai-sdk-error';

const name = 'AI_SandboxNotFoundError';
const marker = `vercel.ai.error.${name}`;
const symbol = Symbol.for(marker);

/**
 * Thrown when a sandbox with the requested ID does not exist.
 */
export class SandboxNotFoundError extends AISDKError {
  private readonly [symbol] = true; // used in isInstance

  readonly sandboxId?: string;

  constructor({
    sandboxId,
    message = sandboxId != null
      ? `Sandbox "${sandboxId}" not found.`
      : 'Sandbox not found.',
    cause,
  }: {
    sandboxId?: string;
    message?: string;
    cause?: unknown;
  } = {}) {
    super({ name, message, cause });

    this.sandboxId = sandboxId;
  }

  static isInstance(error: unknown): error is SandboxNotFoundError {
    return AISDKError.hasMarker(error, marker);
  }
}
