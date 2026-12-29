import { GatewayError } from './gateway-error';

const name = 'GatewayWebhookVerificationError';
const marker = `vercel.ai.gateway.error.${name}`;
const symbol = Symbol.for(marker);

/**
 * Webhook verification failed - missing or invalid signature, stale timestamp,
 * oversized body, or malformed webhook payload.
 */
export class GatewayWebhookVerificationError extends GatewayError {
  private readonly [symbol] = true; // used in isInstance

  readonly name = name;
  readonly type = 'webhook_verification_error';

  constructor({
    message = 'Webhook verification failed',
    statusCode = 401,
    cause,
  }: {
    message?: string;
    statusCode?: number;
    cause?: unknown;
  } = {}) {
    super({ message, statusCode, cause, isRetryable: false });
  }

  static isInstance(error: unknown): error is GatewayWebhookVerificationError {
    return GatewayError.hasMarker(error) && symbol in error;
  }
}
