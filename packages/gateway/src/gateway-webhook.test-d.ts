import { describe, expectTypeOf, it } from 'vitest';
import {
  verifyGatewayWebhook,
  type GatewayBatchWebhookEvent,
  type GatewayVideoWebhookEvent,
  type GatewayWebhookError,
  type GatewayWebhookEvent,
  type VerifyGatewayWebhookOptions,
} from './index';

describe('verifyGatewayWebhook types', () => {
  it('accepts request and secret options and returns GatewayWebhookEvent', () => {
    expectTypeOf(verifyGatewayWebhook).toEqualTypeOf<
      (options: VerifyGatewayWebhookOptions) => Promise<GatewayWebhookEvent>
    >();
  });

  it('narrows batch and video webhook events by type', () => {
    const event = {} as GatewayWebhookEvent;

    expectTypeOf(event.data.jobId).toEqualTypeOf<string>();
    expectTypeOf(event.data.status).toEqualTypeOf<
      'completed' | 'failed' | 'cancelled'
    >();

    if (event.type === 'batch.completed') {
      expectTypeOf(event).toExtend<GatewayBatchWebhookEvent>();
      expectTypeOf(event.data.status).toEqualTypeOf<'completed'>();
    }

    if (event.type === 'batch.failed') {
      expectTypeOf(event.data.status).toEqualTypeOf<'failed'>();
      expectTypeOf(event.data.error).toEqualTypeOf<
        GatewayWebhookError | undefined
      >();
    }

    if (event.type === 'video.generation.completed') {
      expectTypeOf(event).toExtend<GatewayVideoWebhookEvent>();
      expectTypeOf(event.data.status).toEqualTypeOf<'completed'>();
    }

    if (event.type === 'video.generation.failed') {
      expectTypeOf(event.data.error).toEqualTypeOf<
        GatewayWebhookError | undefined
      >();
    }
  });
});
