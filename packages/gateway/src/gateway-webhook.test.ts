import { InvalidArgumentError } from '@ai-sdk/provider';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GatewayError, GatewayWebhookVerificationError } from './errors';
import { verifyGatewayWebhook } from './gateway-webhook';

const TEST_SECRET = 'whsec_test_signing_secret_1234567890';
const NOW_MS = 1_791_324_000_000;
const NOW_SECONDS = Math.floor(NOW_MS / 1000);
const encoder = new TextEncoder();

async function signPayload(
  rawBody: string | Uint8Array,
  secret: string,
  timestampSeconds = NOW_SECONDS,
): Promise<string> {
  const secretBytes = new Uint8Array(encoder.encode(secret));
  const key = await crypto.subtle.importKey(
    'raw',
    secretBytes,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );

  const bodyBytes =
    typeof rawBody === 'string' ? encoder.encode(rawBody) : rawBody;
  const prefix = encoder.encode(`${timestampSeconds}.`);
  const message = new Uint8Array(prefix.length + bodyBytes.length);
  message.set(prefix, 0);
  message.set(bodyBytes, prefix.length);

  const signature = new Uint8Array(
    await crypto.subtle.sign('HMAC', key, message),
  );
  const hex = Array.from(signature, byte =>
    byte.toString(16).padStart(2, '0'),
  ).join('');

  return `t=${timestampSeconds},v1=${hex}`;
}

async function createSignedRequest(
  payload: unknown,
  {
    secret = TEST_SECRET,
    timestampSeconds = NOW_SECONDS,
    headers: extraHeaders,
  }: {
    secret?: string;
    timestampSeconds?: number;
    headers?: Record<string, string>;
  } = {},
): Promise<Request> {
  const rawBody =
    typeof payload === 'string' ? payload : JSON.stringify(payload);
  const signature = await signPayload(rawBody, secret, timestampSeconds);

  return new Request('https://example.com/api/batch-webhook?token=tok_123', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-ai-gateway-signature': signature,
      ...extraHeaders,
    },
    body: rawBody,
  });
}

async function expectVerificationError(
  promise: Promise<unknown>,
  expectedStatus: number,
  expectedMessagePattern: RegExp,
) {
  let caught: unknown;
  try {
    await promise;
  } catch (error) {
    caught = error;
  }

  expect(GatewayWebhookVerificationError.isInstance(caught)).toBe(true);
  expect(GatewayError.isInstance(caught)).toBe(true);
  const err = caught as GatewayWebhookVerificationError;
  expect(err.statusCode).toBe(expectedStatus);
  expect(err.isRetryable).toBe(false);
  expect(err.message).toMatch(expectedMessagePattern);
}

describe('verifyGatewayWebhook', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW_MS);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('verifies and parses a batch.completed webhook event', async () => {
    const payload = {
      type: 'batch.completed',
      createdAt: '2026-10-06T18:00:00.000Z',
      data: {
        jobId: 'job_01JABC',
        status: 'completed',
        modelId: 'anthropic/claude-haiku-4.5',
        createdAt: 1791320400000,
        completedAt: 1791324000000,
      },
    };

    const request = await createSignedRequest(payload, {
      headers: { 'x-ai-gateway-idempotency-key': 'job_01JABC-completed' },
    });

    const event = await verifyGatewayWebhook({
      request,
      secret: TEST_SECRET,
    });

    expect(event).toEqual(payload);
  });

  it('verifies and parses batch.failed and batch.cancelled events', async () => {
    const failedPayload = {
      type: 'batch.failed',
      createdAt: '2026-10-06T18:00:00.000Z',
      data: {
        jobId: 'job_01JFAIL',
        status: 'failed',
        modelId: 'openai/gpt-5-mini',
        error: {
          message: 'Upstream batch expired',
          code: 'batch_expired',
        },
      },
    };

    const cancelledPayload = {
      type: 'batch.cancelled',
      data: {
        jobId: 'job_01JCANCEL',
        status: 'cancelled',
      },
    };

    expect(
      await verifyGatewayWebhook({
        request: await createSignedRequest(failedPayload),
        secret: TEST_SECRET,
      }),
    ).toEqual(failedPayload);

    expect(
      await verifyGatewayWebhook({
        request: await createSignedRequest(cancelledPayload),
        secret: TEST_SECRET,
      }),
    ).toEqual(cancelledPayload);
  });

  it('verifies and parses video generation webhook events', async () => {
    const payload = {
      type: 'video.generation.completed',
      data: {
        jobId: 'job_01M0BR9PFAW07NGK9813RGPJJ2',
        modelId: 'alibaba/wan-v2.6-t2v',
        status: 'completed',
        createdAt: 1787100977641,
        completedAt: 1787101050089,
      },
    };

    const event = await verifyGatewayWebhook({
      request: await createSignedRequest(payload),
      secret: TEST_SECRET,
    });

    expect(event).toEqual(payload);
  });

  it('allows future unknown event types with a valid envelope', async () => {
    const payload = {
      type: 'image.generation.completed',
      createdAt: '2026-10-06T18:00:00.000Z',
      data: {
        jobId: 'job_future_1',
        status: 'completed',
        extraField: true,
      },
    };

    const event = await verifyGatewayWebhook({
      request: await createSignedRequest(payload),
      secret: TEST_SECRET,
    });

    expect(event).toEqual(payload);
  });

  it('handles non-ASCII UTF-8 bytes in the raw body', async () => {
    const payload = {
      type: 'batch.failed',
      data: {
        jobId: 'job_utf8',
        status: 'failed',
        error: { message: 'Échec du lot 🚀 — 日本語' },
      },
    };

    const event = await verifyGatewayWebhook({
      request: await createSignedRequest(payload),
      secret: TEST_SECRET,
    });

    expect(event).toEqual(payload);
  });

  it('accepts uppercase hex digests, whitespace, unknown header keys, and multiple v1 signatures', async () => {
    const payload = {
      type: 'batch.completed',
      data: { jobId: 'job_rot', status: 'completed' },
    };
    const rawBody = JSON.stringify(payload);
    const validHeader = await signPayload(rawBody, TEST_SECRET);
    const validDigest = validHeader.split('v1=')[1].toUpperCase();
    const otherDigest = '0'.repeat(64);

    const request = new Request('https://example.com/webhook', {
      method: 'POST',
      headers: {
        'x-ai-gateway-signature': `t=${NOW_SECONDS}, v1=${otherDigest}, v1=${validDigest}, v2=ignored`,
      },
      body: rawBody,
    });

    const event = await verifyGatewayWebhook({
      request,
      secret: TEST_SECRET,
    });

    expect(event).toEqual(payload);
  });

  it('accepts null for optional fields on known event types', async () => {
    const payload = {
      type: 'batch.failed',
      createdAt: null,
      data: {
        jobId: 'job_nulls',
        status: 'failed',
        modelId: null,
        createdAt: null,
        completedAt: null,
        error: null,
      },
    };

    const event = await verifyGatewayWebhook({
      request: await createSignedRequest(payload),
      secret: TEST_SECRET,
    });

    expect(event).toEqual(payload);
  });

  describe('signature and timestamp failures (401)', () => {
    it('rejects an empty signing secret', async () => {
      const request = await createSignedRequest({
        type: 'batch.completed',
        data: { jobId: 'job_1', status: 'completed' },
      });

      await expectVerificationError(
        verifyGatewayWebhook({ request, secret: '' }),
        401,
        /signing secret/i,
      );
    });

    it('rejects a missing x-ai-gateway-signature header', async () => {
      const request = new Request('https://example.com/webhook', {
        method: 'POST',
        body: JSON.stringify({
          type: 'batch.completed',
          data: { jobId: 'job_1', status: 'completed' },
        }),
      });

      await expectVerificationError(
        verifyGatewayWebhook({ request, secret: TEST_SECRET }),
        401,
        /Missing x-ai-gateway-signature/,
      );
    });

    it.each([
      'malformed',
      't=notanumber,v1=' + 'a'.repeat(64),
      `t=${NOW_SECONDS},v1=short`,
      `t=${NOW_SECONDS},t=${NOW_SECONDS},v1=${'a'.repeat(64)}`,
      `v1=${'a'.repeat(64)}`,
      `t=${NOW_SECONDS}`,
      `t=${NOW_SECONDS},v1=${'a'.repeat(64)},`,
    ])('rejects malformed signature header: %s', async badHeader => {
      const request = new Request('https://example.com/webhook', {
        method: 'POST',
        headers: { 'x-ai-gateway-signature': badHeader },
        body: '{}',
      });

      await expectVerificationError(
        verifyGatewayWebhook({ request, secret: TEST_SECRET }),
        401,
        /Invalid x-ai-gateway-signature header format/,
      );
    });

    it('rejects a wrong signing secret', async () => {
      const request = await createSignedRequest(
        {
          type: 'batch.completed',
          data: { jobId: 'job_1', status: 'completed' },
        },
        { secret: 'whsec_different_secret' },
      );

      await expectVerificationError(
        verifyGatewayWebhook({ request, secret: TEST_SECRET }),
        401,
        /Invalid webhook signature/,
      );
    });

    it('rejects a tampered body', async () => {
      const original = JSON.stringify({
        type: 'batch.completed',
        data: { jobId: 'job_1', status: 'completed' },
      });
      const tampered = JSON.stringify({
        type: 'batch.completed',
        data: { jobId: 'job_2', status: 'completed' },
      });
      const signature = await signPayload(original, TEST_SECRET);

      const request = new Request('https://example.com/webhook', {
        method: 'POST',
        headers: { 'x-ai-gateway-signature': signature },
        body: tampered,
      });

      await expectVerificationError(
        verifyGatewayWebhook({ request, secret: TEST_SECRET }),
        401,
        /Invalid webhook signature/,
      );
    });

    it('rejects timestamps older than maxAgeSeconds (default 300s)', async () => {
      const request = await createSignedRequest(
        {
          type: 'batch.completed',
          data: { jobId: 'job_1', status: 'completed' },
        },
        { timestampSeconds: NOW_SECONDS - 301 },
      );

      await expectVerificationError(
        verifyGatewayWebhook({ request, secret: TEST_SECRET }),
        401,
        /timestamp is outside the allowed tolerance/,
      );
    });

    it('rejects timestamps further in the future than maxAgeSeconds', async () => {
      const request = await createSignedRequest(
        {
          type: 'batch.completed',
          data: { jobId: 'job_1', status: 'completed' },
        },
        { timestampSeconds: NOW_SECONDS + 301 },
      );

      await expectVerificationError(
        verifyGatewayWebhook({ request, secret: TEST_SECRET }),
        401,
        /timestamp is outside the allowed tolerance/,
      );
    });

    it('respects a custom maxAgeSeconds option', async () => {
      const payload = {
        type: 'batch.completed',
        data: { jobId: 'job_1', status: 'completed' },
      };

      const oldRequest = await createSignedRequest(payload, {
        timestampSeconds: NOW_SECONDS - 600,
      });

      expect(
        await verifyGatewayWebhook({
          request: oldRequest,
          secret: TEST_SECRET,
          maxAgeSeconds: 900,
        }),
      ).toEqual(payload);

      const strictRequest = await createSignedRequest(payload, {
        timestampSeconds: NOW_SECONDS - 10,
      });

      await expectVerificationError(
        verifyGatewayWebhook({
          request: strictRequest,
          secret: TEST_SECRET,
          maxAgeSeconds: 5,
        }),
        401,
        /timestamp is outside the allowed tolerance/,
      );
    });
  });

  describe('body size limit (413)', () => {
    it('rejects when content-length exceeds maxBodyBytes', async () => {
      const request = await createSignedRequest(
        {
          type: 'batch.completed',
          data: { jobId: 'job_1', status: 'completed' },
        },
        { headers: { 'content-length': '100000' } },
      );

      await expectVerificationError(
        verifyGatewayWebhook({
          request,
          secret: TEST_SECRET,
          maxBodyBytes: 1024,
        }),
        413,
        /exceeds maximum size/,
      );
    });

    it('rejects when streamed body exceeds maxBodyBytes without content-length', async () => {
      const largeBody = JSON.stringify({
        type: 'batch.completed',
        data: {
          jobId: 'job_1',
          status: 'completed',
          padding: 'x'.repeat(2048),
        },
      });
      const signature = await signPayload(largeBody, TEST_SECRET);
      const chunks = [
        encoder.encode(largeBody.slice(0, 600)),
        encoder.encode(largeBody.slice(600, 1200)),
        encoder.encode(largeBody.slice(1200)),
      ];
      let index = 0;
      let cancelled = false;
      const stream = new ReadableStream<Uint8Array>({
        pull(controller) {
          if (index < chunks.length) {
            controller.enqueue(chunks[index++]);
          } else {
            controller.close();
          }
        },
        cancel() {
          cancelled = true;
        },
      });

      const request = new Request('https://example.com/webhook', {
        method: 'POST',
        headers: { 'x-ai-gateway-signature': signature },
        body: stream,
        // @ts-expect-error duplex is required by Node's undici Request for ReadableStream bodies
        duplex: 'half',
      });

      await expectVerificationError(
        verifyGatewayWebhook({
          request,
          secret: TEST_SECRET,
          maxBodyBytes: 1024,
        }),
        413,
        /exceeds maximum size/,
      );
      expect(cancelled).toBe(true);
    });

    it('rejects oversized cloned requests without waiting on the sibling branch', async () => {
      const largeBody = JSON.stringify({
        type: 'batch.completed',
        data: {
          jobId: 'job_1',
          status: 'completed',
          padding: 'x'.repeat(2048),
        },
      });
      const signature = await signPayload(largeBody, TEST_SECRET);
      const chunks = [
        encoder.encode(largeBody.slice(0, 600)),
        encoder.encode(largeBody.slice(600, 1200)),
        encoder.encode(largeBody.slice(1200)),
      ];
      let index = 0;
      const stream = new ReadableStream<Uint8Array>({
        pull(controller) {
          if (index < chunks.length) {
            controller.enqueue(chunks[index++]);
          } else {
            controller.close();
          }
        },
      });

      const original = new Request('https://example.com/webhook', {
        method: 'POST',
        headers: { 'x-ai-gateway-signature': signature },
        body: stream,
        // @ts-expect-error duplex is required by Node's undici Request for ReadableStream bodies
        duplex: 'half',
      });
      const cloned = original.clone();

      await expectVerificationError(
        verifyGatewayWebhook({
          request: cloned,
          secret: TEST_SECRET,
          maxBodyBytes: 1024,
        }),
        413,
        /exceeds maximum size/,
      );

      // Clean up the untouched sibling branch.
      await original.body?.cancel();
    });
  });

  describe('malformed payload failures (400)', () => {
    it('rejects a request whose body was already read', async () => {
      const request = await createSignedRequest({
        type: 'batch.completed',
        data: { jobId: 'job_1', status: 'completed' },
      });
      await request.text();

      await expectVerificationError(
        verifyGatewayWebhook({ request, secret: TEST_SECRET }),
        400,
        /already been read/,
      );
    });

    it('rejects invalid UTF-8 bytes even when signed', async () => {
      const invalidUtf8 = new Uint8Array([0xff, 0xfe, 0xfd]);
      const signature = await signPayload(invalidUtf8, TEST_SECRET);
      const request = new Request('https://example.com/webhook', {
        method: 'POST',
        headers: { 'x-ai-gateway-signature': signature },
        body: invalidUtf8,
      });

      await expectVerificationError(
        verifyGatewayWebhook({ request, secret: TEST_SECRET }),
        400,
        /not valid UTF-8/,
      );
    });

    it('rejects invalid JSON even when signed', async () => {
      const request = await createSignedRequest('not valid json');

      await expectVerificationError(
        verifyGatewayWebhook({ request, secret: TEST_SECRET }),
        400,
        /not valid JSON/,
      );
    });

    it('rejects prototype pollution payloads safely via safeParseJSON', async () => {
      const request = await createSignedRequest(
        '{"__proto__":{"polluted":true},"type":"batch.completed","data":{"jobId":"job_1","status":"completed"}}',
      );

      await expectVerificationError(
        verifyGatewayWebhook({ request, secret: TEST_SECRET }),
        400,
        /not valid JSON/,
      );
      expect(({} as { polluted?: unknown }).polluted).toBeUndefined();
    });
  });

  describe('invalid options', () => {
    it('throws InvalidArgumentError for negative or NaN maxAgeSeconds', async () => {
      const request = await createSignedRequest({
        type: 'batch.completed',
        data: { jobId: 'job_1', status: 'completed' },
      });

      await expect(
        verifyGatewayWebhook({
          request,
          secret: TEST_SECRET,
          maxAgeSeconds: -1,
        }),
      ).rejects.toThrow(InvalidArgumentError);

      await expect(
        verifyGatewayWebhook({
          request,
          secret: TEST_SECRET,
          maxAgeSeconds: Number.NaN,
        }),
      ).rejects.toThrow(InvalidArgumentError);
    });

    it('throws InvalidArgumentError for non-positive or non-finite maxBodyBytes', async () => {
      const request = await createSignedRequest({
        type: 'batch.completed',
        data: { jobId: 'job_1', status: 'completed' },
      });

      await expect(
        verifyGatewayWebhook({
          request,
          secret: TEST_SECRET,
          maxBodyBytes: 0,
        }),
      ).rejects.toThrow(InvalidArgumentError);

      await expect(
        verifyGatewayWebhook({
          request,
          secret: TEST_SECRET,
          maxBodyBytes: Number.POSITIVE_INFINITY,
        }),
      ).rejects.toThrow(InvalidArgumentError);
    });
  });
});
