import { InvalidArgumentError } from '@ai-sdk/provider';
import { safeParseJSON } from '@ai-sdk/provider-utils';
import { GatewayWebhookVerificationError } from './errors/gateway-webhook-verification-error';

const SIGNATURE_HEADER_NAME = 'x-ai-gateway-signature';
const DEFAULT_MAX_AGE_SECONDS = 5 * 60;
const DEFAULT_MAX_BODY_BYTES = 64 * 1024;

/**
 * Error details included on failed AI Gateway webhook events.
 */
export type GatewayWebhookError = {
  readonly message: string;
  readonly type?: string;
  readonly code?: string;
  readonly [key: string]: unknown;
};

/**
 * Common fields present on asynchronous AI Gateway job webhook payloads.
 */
type GatewayAsyncJobWebhookDataBase = {
  readonly jobId: string;
  readonly modelId?: string;
  readonly createdAt?: number;
  readonly completedAt?: number;
  readonly [key: string]: unknown;
};

/**
 * Terminal webhook events delivered for AI Gateway batch jobs.
 */
export type GatewayBatchWebhookEvent =
  | {
      readonly type: 'batch.completed';
      readonly createdAt?: string;
      readonly data: GatewayAsyncJobWebhookDataBase & {
        readonly status: 'completed';
      };
    }
  | {
      readonly type: 'batch.failed';
      readonly createdAt?: string;
      readonly data: GatewayAsyncJobWebhookDataBase & {
        readonly status: 'failed';
        readonly error?: GatewayWebhookError;
      };
    }
  | {
      readonly type: 'batch.cancelled';
      readonly createdAt?: string;
      readonly data: GatewayAsyncJobWebhookDataBase & {
        readonly status: 'cancelled';
      };
    };

/**
 * Terminal webhook events delivered for AI Gateway asynchronous video jobs.
 */
export type GatewayVideoWebhookEvent =
  | {
      readonly type: 'video.generation.completed';
      readonly createdAt?: string;
      readonly data: GatewayAsyncJobWebhookDataBase & {
        readonly status: 'completed';
      };
    }
  | {
      readonly type: 'video.generation.failed';
      readonly createdAt?: string;
      readonly data: GatewayAsyncJobWebhookDataBase & {
        readonly status: 'failed';
        readonly error?: GatewayWebhookError;
      };
    }
  | {
      readonly type: 'video.generation.cancelled';
      readonly createdAt?: string;
      readonly data: GatewayAsyncJobWebhookDataBase & {
        readonly status: 'cancelled';
      };
    };

/**
 * Verified AI Gateway webhook event returned by {@link verifyGatewayWebhook}.
 */
export type GatewayWebhookEvent =
  | GatewayBatchWebhookEvent
  | GatewayVideoWebhookEvent;

/**
 * Options for {@link verifyGatewayWebhook}.
 */
export type VerifyGatewayWebhookOptions = {
  /**
   * Incoming webhook `Request` sent by AI Gateway.
   * The raw request body is read once with a size limit before verification.
   */
  request: Request;

  /**
   * Signing secret returned by AI Gateway when the asynchronous job started
   * (`providerMetadata.gateway.asyncJob.webhookSigningSecret`).
   */
  secret: string;

  /**
   * Maximum allowed difference in seconds between the signature timestamp and
   * the current time (in either direction). Set to `Infinity` to disable age
   * checks.
   *
   * @default 300 (5 minutes)
   */
  maxAgeSeconds?: number;

  /**
   * Maximum allowed raw request body size in bytes. Requests exceeding this
   * limit are rejected with a 413 {@link GatewayWebhookVerificationError}.
   *
   * @default 65536 (64 KiB)
   */
  maxBodyBytes?: number;
};

/**
 * Verifies an incoming AI Gateway webhook request and returns the parsed,
 * typed webhook event.
 *
 * Checks the `x-ai-gateway-signature` header (`t=<unix seconds>,v1=<hex>`)
 * against a size-bounded raw request body using HMAC-SHA256 via Web Crypto,
 * enforces the timestamp tolerance window, and parses the JSON payload.
 *
 * Throws {@link GatewayWebhookVerificationError} when verification fails
 * (`statusCode` is `401` for signature/timestamp failures, `413` for oversized
 * payloads, and `400` for malformed bodies).
 */
export async function verifyGatewayWebhook({
  request,
  secret,
  maxAgeSeconds = DEFAULT_MAX_AGE_SECONDS,
  maxBodyBytes = DEFAULT_MAX_BODY_BYTES,
}: VerifyGatewayWebhookOptions): Promise<GatewayWebhookEvent> {
  if (
    typeof maxAgeSeconds !== 'number' ||
    Number.isNaN(maxAgeSeconds) ||
    maxAgeSeconds < 0
  ) {
    throw new InvalidArgumentError({
      argument: 'maxAgeSeconds',
      message: 'maxAgeSeconds must be a non-negative number.',
    });
  }

  if (
    typeof maxBodyBytes !== 'number' ||
    !Number.isFinite(maxBodyBytes) ||
    maxBodyBytes <= 0
  ) {
    throw new InvalidArgumentError({
      argument: 'maxBodyBytes',
      message: 'maxBodyBytes must be a positive finite number.',
    });
  }

  if (typeof secret !== 'string' || secret.length === 0) {
    throw new GatewayWebhookVerificationError({
      message: 'Webhook signing secret must be a non-empty string.',
      statusCode: 401,
    });
  }

  const signatureHeader = request.headers.get(SIGNATURE_HEADER_NAME);
  if (signatureHeader == null || signatureHeader.trim().length === 0) {
    throw new GatewayWebhookVerificationError({
      message: `Missing ${SIGNATURE_HEADER_NAME} header.`,
      statusCode: 401,
    });
  }

  const { timestampRaw, timestamp, digests } =
    parseSignatureHeader(signatureHeader);

  const declaredLength = request.headers.get('content-length');
  if (declaredLength != null) {
    const trimmedLength = declaredLength.trim();
    if (/^\d+$/.test(trimmedLength) && Number(trimmedLength) > maxBodyBytes) {
      throw new GatewayWebhookVerificationError({
        message: `Webhook request body exceeds maximum size of ${maxBodyBytes} bytes.`,
        statusCode: 413,
      });
    }
  }

  const rawBodyBytes = await readBodyBytesWithLimit(request, maxBodyBytes);

  const isSignatureValid = await verifyHmacSignature({
    secret,
    timestampRaw,
    rawBodyBytes,
    digests,
  });

  if (!isSignatureValid) {
    throw new GatewayWebhookVerificationError({
      message: 'Invalid webhook signature.',
      statusCode: 401,
    });
  }

  if (Math.abs(Date.now() / 1000 - timestamp) > maxAgeSeconds) {
    throw new GatewayWebhookVerificationError({
      message: 'Webhook signature timestamp is outside the allowed tolerance.',
      statusCode: 401,
    });
  }

  let rawBodyText: string;
  try {
    rawBodyText = new TextDecoder('utf-8', { fatal: true }).decode(
      rawBodyBytes,
    );
  } catch (error) {
    throw new GatewayWebhookVerificationError({
      message: 'Webhook request body is not valid UTF-8.',
      statusCode: 400,
      cause: error,
    });
  }

  const parsed = await safeParseJSON({ text: rawBodyText });
  if (!parsed.success) {
    throw new GatewayWebhookVerificationError({
      message: 'Webhook request body is not valid JSON.',
      statusCode: 400,
      cause: parsed.error,
    });
  }

  return parsed.value as GatewayWebhookEvent;
}

function parseSignatureHeader(header: string): {
  timestampRaw: string;
  timestamp: number;
  digests: Array<Uint8Array<ArrayBuffer>>;
} {
  let timestampRaw: string | undefined;
  let timestamp: number | undefined;
  const digests: Array<Uint8Array<ArrayBuffer>> = [];

  for (const part of header.split(',')) {
    const trimmed = part.trim();
    const eqIndex = trimmed.indexOf('=');
    if (eqIndex <= 0) {
      throw new GatewayWebhookVerificationError({
        message: `Invalid ${SIGNATURE_HEADER_NAME} header format.`,
        statusCode: 401,
      });
    }

    const key = trimmed.slice(0, eqIndex).trim();
    const value = trimmed.slice(eqIndex + 1).trim();

    if (key === 't') {
      if (timestampRaw !== undefined || !/^\d+$/.test(value)) {
        throw new GatewayWebhookVerificationError({
          message: `Invalid ${SIGNATURE_HEADER_NAME} header format.`,
          statusCode: 401,
        });
      }
      const parsed = Number(value);
      if (!Number.isSafeInteger(parsed)) {
        throw new GatewayWebhookVerificationError({
          message: `Invalid ${SIGNATURE_HEADER_NAME} header format.`,
          statusCode: 401,
        });
      }
      timestampRaw = value;
      timestamp = parsed;
    } else if (key === 'v1') {
      if (/^[0-9a-fA-F]{64}$/.test(value)) {
        digests.push(decodeHex(value));
      }
    }
  }

  if (
    timestampRaw === undefined ||
    timestamp === undefined ||
    digests.length === 0
  ) {
    throw new GatewayWebhookVerificationError({
      message: `Invalid ${SIGNATURE_HEADER_NAME} header format.`,
      statusCode: 401,
    });
  }

  return { timestampRaw, timestamp, digests };
}

function decodeHex(hex: string): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

async function readBodyBytesWithLimit(
  request: Request,
  maxBytes: number,
): Promise<Uint8Array<ArrayBuffer>> {
  if (request.bodyUsed) {
    throw new GatewayWebhookVerificationError({
      message: 'Webhook request body has already been read.',
      statusCode: 400,
    });
  }

  if (request.body == null) {
    return new Uint8Array(0);
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }

      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        // Do not await cancellation: on a cloned (tee'd) Request body,
        // reader.cancel() waits for the untouched sibling branch to cancel too.
        void reader.cancel().catch(() => {});
        throw new GatewayWebhookVerificationError({
          message: `Webhook request body exceeds maximum size of ${maxBytes} bytes.`,
          statusCode: 413,
        });
      }

      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const result = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return result;
}

async function verifyHmacSignature({
  secret,
  timestampRaw,
  rawBodyBytes,
  digests,
}: {
  secret: string;
  timestampRaw: string;
  rawBodyBytes: Uint8Array<ArrayBuffer>;
  digests: ReadonlyArray<Uint8Array<ArrayBuffer>>;
}): Promise<boolean> {
  if (
    typeof crypto === 'undefined' ||
    typeof crypto.subtle?.importKey !== 'function' ||
    typeof crypto.subtle?.verify !== 'function'
  ) {
    throw new GatewayWebhookVerificationError({
      message:
        'Web Crypto API is required to verify AI Gateway webhook signatures.',
      statusCode: 500,
    });
  }

  const encoder = new TextEncoder();
  const secretBytes = new Uint8Array(encoder.encode(secret));
  const key = await crypto.subtle.importKey(
    'raw',
    secretBytes,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['verify'],
  );

  const prefix = encoder.encode(`${timestampRaw}.`);
  const message = new Uint8Array(prefix.length + rawBodyBytes.length);
  message.set(prefix, 0);
  message.set(rawBodyBytes, prefix.length);

  for (const digest of digests) {
    if (await crypto.subtle.verify('HMAC', key, digest, message)) {
      return true;
    }
  }

  return false;
}
