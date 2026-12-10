import * as jsondiffpatch from 'jsondiffpatch';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  withAIState,
  getAIState,
  getMutableAIState,
  sealMutableAIState,
  getAIStateDeltaPromise,
} from './ai-state';

describe('AI State Management', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('should get the current AI state', () => {
    const initialState = { foo: 'bar' };
    const result = withAIState({ state: initialState, options: {} }, () => {
      return getAIState();
    });
    expect(result).toEqual(initialState);
  });

  it('should get a specific key from the AI state', () => {
    const initialState = { foo: 'bar', baz: 'qux' };
    const result = withAIState({ state: initialState, options: {} }, () => {
      return getAIState('foo');
    });
    expect(result).toBe('bar');
  });

  it('should update the AI state', () => {
    const initialState = { foo: 'bar' };
    withAIState({ state: initialState, options: {} }, () => {
      const mutableState = getMutableAIState();
      mutableState.update({ foo: 'baz' });
      expect(getAIState()).toEqual({ foo: 'baz' });
    });
  });

  it('should update a specific key in the AI state', () => {
    const initialState = { foo: 'bar', baz: 'qux' };
    withAIState({ state: initialState, options: {} }, () => {
      const mutableState = getMutableAIState('foo');
      mutableState.update('newValue');
      expect(getAIState()).toEqual({ foo: 'newValue', baz: 'qux' });
    });
  });

  it('should throw an error when accessing AI state outside of withAIState', () => {
    expect(() => getAIState()).toThrow(
      '`getAIState` must be called within an AI Action.',
    );
  });

  it('should throw an error when updating AI state after it has been sealed', () => {
    withAIState({ state: {}, options: {} }, () => {
      sealMutableAIState();
      expect(() => getMutableAIState()).toThrow(
        '`getMutableAIState` must be called before returning from an AI Action.',
      );
    });
  });

  it('should call onSetAIState when updating state', () => {
    const onSetAIState = vi.fn();
    const initialState = { foo: 'bar' };
    withAIState({ state: initialState, options: { onSetAIState } }, () => {
      const mutableState = getMutableAIState();
      mutableState.update({ foo: 'baz' });
      mutableState.done({ foo: 'baz' });
    });
    expect(onSetAIState).toHaveBeenCalledWith(
      expect.objectContaining({
        state: { foo: 'baz' },
        done: true,
      }),
    );
  });

  it('should handle updates with and without key', async () => {
    type Message = { role: string; content: string };

    type AIState = {
      chatId: string;
      messages: Array<Message>;
    };

    const initialState: AIState = {
      chatId: '123',
      messages: [],
    };

    await withAIState({ state: initialState, options: {} }, async () => {
      // Test with getMutableState()
      const stateWithoutKey = getMutableAIState();

      stateWithoutKey.update((current: AIState) => ({
        ...current,
        messages: [...current.messages, { role: 'user', content: 'Hello!' }],
      }));

      stateWithoutKey.done((current: AIState) => ({
        ...current,
        messages: [
          ...current.messages,
          { role: 'assistant', content: 'Hello! How can I assist you today?' },
        ],
      }));

      const deltaWithoutKey = await getAIStateDeltaPromise();
      expect(deltaWithoutKey).toBeDefined();
      expect(getAIState()).toEqual({
        chatId: '123',
        messages: [
          { role: 'user', content: 'Hello!' },
          { role: 'assistant', content: 'Hello! How can I assist you today?' },
        ],
      });
    });

    await withAIState({ state: initialState, options: {} }, async () => {
      // Test with getMutableState('messages')
      const stateWithKey = getMutableAIState('messages');

      stateWithKey.update((current: Array<Message>) => [
        ...current,
        { role: 'user', content: 'Hello!' },
      ]);

      stateWithKey.done((current: Array<Message>) => [
        ...current,
        { role: 'assistant', content: 'Hello! How can I assist you today?' },
      ]);

      const deltaWithKey = await getAIStateDeltaPromise();
      expect(deltaWithKey).toBeDefined();
      expect(getAIState()).toEqual({
        chatId: '123',
        messages: [
          { role: 'user', content: 'Hello!' },
          { role: 'assistant', content: 'Hello! How can I assist you today?' },
        ],
      });
    });
  });

  it('should diff large arrays containing NaN at both ends without quadratic LCS allocation', async () => {
    const initialState = [
      {
        role: 'user',
        content: 'hello',
        junk: [Number.NaN, ...new Array(25_000).fill(0), Number.NaN],
      },
    ];

    await withAIState({ state: initialState, options: {} }, async () => {
      const mutableState = getMutableAIState();
      mutableState.done([
        ...mutableState.get(),
        { role: 'assistant', content: 'reply' },
      ]);

      const delta = await getAIStateDeltaPromise();
      expect(delta).toEqual({
        _t: 'a',
        1: [{ role: 'assistant', content: 'reply' }],
      });

      const patched = jsondiffpatch.patch(
        jsondiffpatch.clone(initialState),
        delta,
      );
      expect(patched).toEqual([
        initialState[0],
        { role: 'assistant', content: 'reply' },
      ]);
    });
  });

  it('should diff large pure-JSON arrays with objects at both ends without quadratic LCS allocation', async () => {
    const initialState = [
      {
        role: 'user',
        content: 'hello',
        junk: [{}, ...new Array(25_000).fill(0), {}],
      },
    ];

    await withAIState({ state: initialState, options: {} }, async () => {
      const mutableState = getMutableAIState();
      mutableState.done([
        ...mutableState.get(),
        { role: 'assistant', content: 'reply' },
      ]);

      const delta = await getAIStateDeltaPromise();
      expect(delta).toEqual({
        _t: 'a',
        1: [{ role: 'assistant', content: 'reply' }],
      });
    });
  });

  it('should diff large arrays of distinct primitives in linear time', async () => {
    const initialState = {
      items: Array.from({ length: 25_000 }, (_, i) => i),
    };

    await withAIState({ state: initialState, options: {} }, async () => {
      const mutableState = getMutableAIState();
      mutableState.done();

      const delta = await getAIStateDeltaPromise();
      expect(delta).toBeUndefined();
    });
  });

  it('should produce valid jsondiffpatch deltas for array mutations including sliding windows and undefined slots', async () => {
    const cases: Array<{ name: string; initial: unknown; next: unknown }> = [
      {
        name: 'append and modify in place',
        initial: [{ role: 'user', content: 'a' }],
        next: [
          { role: 'user', content: 'a-edited' },
          { role: 'assistant', content: 'b' },
        ],
      },
      {
        name: 'truncate and modify',
        initial: [{ a: 1 }, { b: 2 }, { c: 3 }],
        next: [{ a: 99 }],
      },
      {
        name: 'sliding window on large array',
        initial: Array.from({ length: 5_000 }, (_, i) => i),
        next: [...Array.from({ length: 4_999 }, (_, i) => i + 1), 5_000],
      },
      {
        name: 'undefined element replaced with defined value',
        initial: [undefined, 'keep', undefined],
        next: ['replaced', 'keep', [1]],
      },
      {
        name: 'defined element replaced with undefined',
        initial: ['drop', 'keep'],
        next: [undefined, 'keep'],
      },
      {
        name: 'append and remove undefined',
        initial: [1, 2],
        next: [1, 2, undefined],
      },
    ];

    for (const testCase of cases) {
      await withAIState({ state: testCase.initial, options: {} }, async () => {
        const mutableState = getMutableAIState();
        mutableState.done(testCase.next);

        const delta = await getAIStateDeltaPromise();
        const patched = jsondiffpatch.patch(
          jsondiffpatch.clone(testCase.initial),
          delta,
        );
        expect(patched, testCase.name).toEqual(testCase.next);
      });
    }
  });

  it('should preserve Date, invalid Date, RegExp, Infinity, bigint, undefined, and shared non-circular references', async () => {
    const createdAt = new Date('2026-01-01T00:00:00.000Z');
    const invalidDate = new Date(Number.NaN);
    const shared = { tag: 'shared' };
    const initialState = {
      createdAt,
      invalidDate,
      pattern: /hello/gi,
      score: Number.POSITIVE_INFINITY,
      count: 1n,
      optional: undefined,
      a: shared,
      b: shared,
    };

    await withAIState({ state: initialState, options: {} }, async () => {
      const mutableState = getMutableAIState();
      expect(mutableState.get().createdAt).toBeInstanceOf(Date);
      expect(mutableState.get().pattern).toBeInstanceOf(RegExp);
      mutableState.done();

      const delta = await getAIStateDeltaPromise();
      expect(delta).toBeUndefined();
    });

    await withAIState({ state: { count: 1n }, options: {} }, async () => {
      const mutableState = getMutableAIState();
      mutableState.done({ count: 2n });

      const delta = await getAIStateDeltaPromise();
      expect(delta).toEqual({ count: [1n, 2n] });
    });

    await withAIState({ state: 1n, options: {} }, async () => {
      const mutableState = getMutableAIState();
      mutableState.done(2n);

      const delta = await getAIStateDeltaPromise();
      expect(delta).toEqual([1n, 2n]);
    });

    await withAIState({ state: undefined, options: {} }, async () => {
      const mutableState = getMutableAIState();
      mutableState.done({ ready: true });

      const delta = await getAIStateDeltaPromise();
      expect(delta).toEqual([{ ready: true }]);
    });
  });

  it('should ignore __proto__ keys and handle deeply nested state without stack overflow', async () => {
    const stateWithProto = JSON.parse(
      '{"safe":"ok","__proto__":{"polluted":true}}',
    );

    await withAIState({ state: stateWithProto, options: {} }, async () => {
      const mutableState = getMutableAIState();
      mutableState.done({ ...mutableState.get(), safe: 'updated' });

      const delta = await getAIStateDeltaPromise();
      expect(delta).toEqual({ safe: ['ok', 'updated'] });
      expect(({} as { polluted?: boolean }).polluted).toBeUndefined();
    });

    let deep: unknown = 'leaf';
    for (let i = 0; i < 5_000; i++) {
      deep = [deep];
    }

    await withAIState({ state: deep, options: {} }, async () => {
      const mutableState = getMutableAIState();
      mutableState.done();

      const delta = await getAIStateDeltaPromise();
      expect(delta).toBeUndefined();
    });
  });

  it('should reject circular AI state instead of hanging', () => {
    const circular: unknown[] = [];
    circular.push(circular);

    expect(() =>
      withAIState({ state: circular, options: {} }, () => getAIState()),
    ).toThrow('Converting circular structure to AI state');
  });

  it('should reject exponential shared-reference DAGs while allowing moderate shared references', async () => {
    let smallDag: unknown = [0];
    for (let i = 0; i < 8; i++) {
      smallDag = [smallDag, smallDag];
    }

    await withAIState({ state: smallDag, options: {} }, async () => {
      const mutableState = getMutableAIState();
      mutableState.done();

      const delta = await getAIStateDeltaPromise();
      expect(delta).toBeUndefined();
    });

    let binaryDag: unknown = [];
    for (let i = 0; i < 20; i++) {
      binaryDag = [binaryDag, binaryDag];
    }

    expect(() =>
      withAIState({ state: binaryDag, options: {} }, () => getAIState()),
    ).toThrow('AI state shared-reference expansion limit exceeded');

    let largeLeafDag: unknown = new Array(10_000).fill(0);
    for (let i = 0; i < 5; i++) {
      largeLeafDag = [largeLeafDag, largeLeafDag];
    }

    expect(() =>
      withAIState({ state: largeLeafDag, options: {} }, () => getAIState()),
    ).toThrow('AI state shared-reference expansion limit exceeded');
  });
});
