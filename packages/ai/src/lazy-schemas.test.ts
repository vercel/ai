import { describe, expect, it, vi } from 'vitest';
import type * as ZodMini from 'zod/v4/mini';

const { constructed } = vi.hoisted(() => ({ constructed: vi.fn() }));

vi.mock('zod/v4/mini', async importOriginal => {
  const actual = await importOriginal<typeof ZodMini>();
  const factories = new Set([
    'object',
    'looseObject',
    'strictObject',
    'union',
    'discriminatedUnion',
    'enum',
    'string',
    'number',
    'boolean',
    'array',
    'literal',
    'record',
    'any',
    'unknown',
    'lazy',
    'json',
    'never',
    'null',
    'tuple',
    'intersection',
    'pipe',
    'custom',
    'transform',
  ]);
  const wrap = (value: unknown, key: PropertyKey) =>
    typeof value === 'function' && factories.has(String(key))
      ? (...args: unknown[]) => {
          constructed(String(key));
          return Reflect.apply(value, undefined, args);
        }
      : value;
  return {
    ...Object.fromEntries(
      Object.entries(actual).map(([key, value]) => [key, wrap(value, key)]),
    ),
    z: new Proxy(actual.z, {
      get: (target, key) => wrap(Reflect.get(target, key), key),
    }),
  };
});

describe('lazy internal Zod Mini schema initialization', () => {
  it('defers internal Zod Mini schema construction until first use', async () => {
    constructed.mockClear();

    const [realtimeMod, citationMod, chunksMod, validateUiMod, wsTransportMod] =
      await Promise.all([
        import('./realtime/validate-realtime-setup'),
        import('./types/citation'),
        import('./ui-message-stream/ui-message-chunks'),
        import('./ui/validate-ui-messages'),
        import('./ui/websocket-chat-transport'),
      ]);

    expect(constructed).not.toHaveBeenCalled();
    expect(typeof citationMod.createCitationSchema).toBe('function');

    // Verify each deferred schema initializes and validates on first use.
    expect(
      realtimeMod.validateRealtimeSetup({
        token: 'tok-1',
        url: 'wss://example.com/realtime',
      }),
    ).toEqual({
      token: 'tok-1',
      url: 'wss://example.com/realtime',
    });

    const chunkResult = await chunksMod
      .uiMessageChunkSchema()
      .validate?.({ type: 'start-step' });
    expect(chunkResult).toEqual({
      success: true,
      value: { type: 'start-step' },
    });

    const uiResult = await validateUiMod.safeValidateUIMessages({
      messages: [
        { id: '1', role: 'user', parts: [{ type: 'text', text: 'hi' }] },
      ],
    });
    expect(uiResult.success).toBe(true);

    const wsResult =
      await wsTransportMod.safeValidateWebSocketChatTransportRequest({
        value: { type: 'abort', requestId: 'req-1' },
      });
    expect(wsResult).toEqual({
      success: true,
      data: { type: 'abort', requestId: 'req-1' },
    });

    expect(constructed).toHaveBeenCalled();
  });
});
