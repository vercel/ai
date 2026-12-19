import * as jsondiffpatch from 'jsondiffpatch';
import { AsyncLocalStorage } from 'node:async_hooks';
import { createResolvablePromise } from './util/create-resolvable-promise';
import { isFunction } from './util/is-function';
import type {
  AIProvider,
  InferAIState,
  InternalAIStateStorageOptions,
  MutableAIState,
  ValueOrUpdater,
} from './types';

type DiffContextConstructor = new (
  left: unknown,
  right: unknown,
) => jsondiffpatch.DiffContext;

const MAX_SHARED_AI_STATE_NODES = 100_000;

const sameValueDiffFilter: jsondiffpatch.Filter<
  jsondiffpatch.DiffContext
> = context => {
  if (
    Object.is(context.left, context.right) ||
    (context.left instanceof Date &&
      context.right instanceof Date &&
      Object.is(context.left.getTime(), context.right.getTime())) ||
    (context.left instanceof RegExp &&
      context.right instanceof RegExp &&
      context.left.source === context.right.source &&
      context.left.flags === context.right.flags)
  ) {
    context.setResult(undefined).exit();
    return;
  }

  if (
    (typeof context.left === 'bigint' || typeof context.left === 'symbol') &&
    typeof context.right === typeof context.left
  ) {
    context.setResult([context.left, context.right]).exit();
  }
};
sameValueDiffFilter.filterName = 'sameValue';

// Linear-time positional array diff filter replacing jsondiffpatch's default
// array filter (which runs O(n*m) arraysHaveMatchByRef + O(n*m) LCS matrix
// allocation and can exhaust heap memory on large arrays in AI state).
const positionalArraysDiffFilter: jsondiffpatch.Filter<
  jsondiffpatch.DiffContext
> = context => {
  if (!Array.isArray(context.left) || !Array.isArray(context.right)) {
    return;
  }

  const array1 = context.left;
  const array2 = context.right;
  const len1 = array1.length;
  const len2 = array2.length;
  const minLen = Math.min(len1, len2);
  // jsondiffpatch exports DiffContext as a type only, not a runtime class.
  const DiffContextCtor = context.constructor as DiffContextConstructor;

  let result: jsondiffpatch.ArrayDelta | undefined;

  for (let index = 0; index < minLen; index++) {
    const leftItem = array1[index];
    const rightItem = array2[index];

    if (leftItem === rightItem || Object.is(leftItem, rightItem)) {
      continue;
    }

    // In jsondiffpatch array deltas, a 1-element delta `[value]` means insert
    // at `index`, whereas `trivial.diffFilter` produces `[right]` when `left`
    // is `undefined`. Emit an explicit 2-element replacement so `patch` updates
    // the existing slot in place instead of shifting the array.
    if (leftItem === undefined) {
      if (typeof rightItem === 'function') {
        throw new Error('functions are not supported');
      }
      result = result ?? { _t: 'a' };
      result[index] = [undefined, rightItem];
      context.prepareDeltaResult(result[index]);
      continue;
    }

    context.push(new DiffContextCtor(leftItem, rightItem), index);
  }

  if (len2 > len1) {
    result = result ?? { _t: 'a' };
    for (let index = len1; index < len2; index++) {
      result[index] = [array2[index]];
      context.prepareDeltaResult(result[index]);
    }
  } else if (len1 > len2) {
    result = result ?? { _t: 'a' };
    for (let index = len2; index < len1; index++) {
      result[`_${index}`] = [array1[index], 0, 0];
      context.prepareDeltaResult(result[`_${index}`]);
    }
  }

  context.setResult(result).exit();
};
positionalArraysDiffFilter.filterName = 'arrays';

const aiStateDiffPatcher = jsondiffpatch.create({
  propertyFilter: name => name !== '__proto__',
});
aiStateDiffPatcher.processor.pipes.diff
  .before('trivial', sameValueDiffFilter)
  .replace('arrays', positionalArraysDiffFilter);

type CloneFrame =
  | {
      kind: 'array';
      source: unknown[];
      target: unknown[];
      index: number;
      inSharedSubtree: boolean;
    }
  | {
      kind: 'object';
      source: object;
      target: Record<string, unknown>;
      entries: Array<[string, unknown]>;
      index: number;
      inSharedSubtree: boolean;
    };

function cloneAIState(value: unknown): unknown {
  const ancestors = new WeakSet<object>();
  const seen = new WeakSet<object>();
  let sharedNodes = 0;

  function createFrame(
    source: object,
    parentInSharedSubtree: boolean,
  ): CloneFrame {
    if (ancestors.has(source)) {
      throw new TypeError('Converting circular structure to AI state');
    }

    const inSharedSubtree = parentInSharedSubtree || seen.has(source);
    if (inSharedSubtree) {
      sharedNodes++;
      if (
        sharedNodes > MAX_SHARED_AI_STATE_NODES ||
        (Array.isArray(source) &&
          sharedNodes + source.length > MAX_SHARED_AI_STATE_NODES)
      ) {
        throw new RangeError(
          'AI state shared-reference expansion limit exceeded',
        );
      }
    }

    ancestors.add(source);
    seen.add(source);

    if (Array.isArray(source)) {
      return {
        kind: 'array',
        source,
        target: new Array(source.length),
        index: 0,
        inSharedSubtree,
      };
    }

    return {
      kind: 'object',
      source,
      target: {},
      entries: Object.entries(source),
      index: 0,
      inSharedSubtree,
    };
  }

  const rootTarget: unknown[] = [undefined];
  const stack: CloneFrame[] = [
    {
      kind: 'array',
      source: [value],
      target: rootTarget,
      index: 0,
      inSharedSubtree: false,
    },
  ];

  while (stack.length > 0) {
    const frame = stack[stack.length - 1];
    const length =
      frame.kind === 'array' ? frame.source.length : frame.entries.length;

    if (frame.index >= length) {
      ancestors.delete(frame.source);
      stack.pop();
      continue;
    }

    if (frame.inSharedSubtree && ++sharedNodes > MAX_SHARED_AI_STATE_NODES) {
      throw new RangeError(
        'AI state shared-reference expansion limit exceeded',
      );
    }

    const i = frame.index++;
    let child: unknown;
    let objectKey = '';

    if (frame.kind === 'array') {
      child = frame.source[i];
    } else {
      const [key, entryValue] = frame.entries[i];
      if (key === '__proto__') {
        continue;
      }
      objectKey = key;
      child = entryValue;
    }

    let cloned: unknown;
    if (typeof child !== 'object' || child === null) {
      cloned = child;
    } else if (child instanceof Date) {
      cloned = new Date(child);
    } else if (child instanceof RegExp) {
      cloned = new RegExp(child.source, child.flags);
    } else {
      const childFrame = createFrame(child, frame.inSharedSubtree);
      cloned = childFrame.target;
      stack.push(childFrame);
    }

    if (frame.kind === 'array') {
      frame.target[i] = cloned;
    } else {
      frame.target[objectKey] = cloned;
    }
  }

  return rootTarget[0];
}

// It is possible that multiple AI requests get in concurrently, for different
// AI instances. So ALS is necessary here for a simpler API.
const asyncAIStateStorage = new AsyncLocalStorage<{
  currentState: any;
  originalState: any;
  sealed: boolean;
  options: InternalAIStateStorageOptions;
  mutationDeltaPromise?: Promise<any>;
  mutationDeltaResolve?: (v: any) => void;
}>();

function getAIStateStoreOrThrow(message: string) {
  const store = asyncAIStateStorage.getStore();
  if (!store) {
    throw new Error(message);
  }
  return store;
}

export function withAIState<S, T>(
  { state, options }: { state: S; options: InternalAIStateStorageOptions },
  fn: () => T,
): T {
  return asyncAIStateStorage.run(
    {
      currentState: cloneAIState(state),
      originalState: state,
      sealed: false,
      options,
    },
    fn,
  );
}

export function getAIStateDeltaPromise() {
  const store = getAIStateStoreOrThrow('Internal error occurred.');
  return store.mutationDeltaPromise;
}

// Internal method. This will be called after the AI Action has been returned
// and you can no longer call `getMutableAIState()` inside any async callbacks
// created by that Action.
export function sealMutableAIState() {
  const store = getAIStateStoreOrThrow('Internal error occurred.');
  store.sealed = true;
}

/**
 * Get the current AI state.
 * If `key` is provided, it will return the value of the specified key in the
 * AI state, if it's an object. If it's not an object, it will throw an error.
 *
 * @example const state = getAIState() // Get the entire AI state
 * @example const field = getAIState('key') // Get the value of the key
 */
function getAIState<AI extends AIProvider = any>(): Readonly<
  InferAIState<AI, any>
>;
function getAIState<AI extends AIProvider = any>(
  key: keyof InferAIState<AI, any>,
): Readonly<InferAIState<AI, any>[typeof key]>;
function getAIState<AI extends AIProvider = any>(
  ...args: [] | [key: keyof InferAIState<AI, any>]
) {
  const store = getAIStateStoreOrThrow(
    '`getAIState` must be called within an AI Action.',
  );

  if (args.length > 0) {
    const key = args[0];
    if (typeof store.currentState !== 'object') {
      throw new Error(
        `You can't get the "${String(
          key,
        )}" field from the AI state because it's not an object.`,
      );
    }
    return store.currentState[key as keyof typeof store.currentState];
  }

  return store.currentState;
}

/**
 * Get the mutable AI state. Note that you must call `.done()` when finishing
 * updating the AI state.
 *
 * @example
 * ```tsx
 * const state = getMutableAIState()
 * state.update({ ...state.get(), key: 'value' })
 * state.update((currentState) => ({ ...currentState, key: 'value' }))
 * state.done()
 * ```
 *
 * @example
 * ```tsx
 * const state = getMutableAIState()
 * state.done({ ...state.get(), key: 'value' }) // Done with a new state
 * ```
 */
function getMutableAIState<AI extends AIProvider = any>(): MutableAIState<
  InferAIState<AI, any>
>;
function getMutableAIState<AI extends AIProvider = any>(
  key: keyof InferAIState<AI, any>,
): MutableAIState<InferAIState<AI, any>[typeof key]>;
function getMutableAIState<AI extends AIProvider = any>(
  ...args: [] | [key: keyof InferAIState<AI, any>]
) {
  type AIState = InferAIState<AI, any>;
  type AIStateWithKey = typeof args extends [key: keyof AIState]
    ? AIState[(typeof args)[0]]
    : AIState;
  type NewStateOrUpdater = ValueOrUpdater<AIStateWithKey>;

  const store = getAIStateStoreOrThrow(
    '`getMutableAIState` must be called within an AI Action.',
  );

  if (store.sealed) {
    throw new Error(
      "`getMutableAIState` must be called before returning from an AI Action. Please move it to the top level of the Action's function body.",
    );
  }

  if (!store.mutationDeltaPromise) {
    const { promise, resolve } = createResolvablePromise();
    store.mutationDeltaPromise = promise;
    store.mutationDeltaResolve = resolve;
  }

  function doUpdate(newState: NewStateOrUpdater, done: boolean) {
    if (args.length > 0) {
      if (typeof store.currentState !== 'object') {
        const key = args[0];
        throw new Error(
          `You can't modify the "${String(
            key,
          )}" field of the AI state because it's not an object.`,
        );
      }
    }

    if (isFunction(newState)) {
      if (args.length > 0) {
        store.currentState[args[0]] = newState(store.currentState[args[0]]);
      } else {
        store.currentState = newState(store.currentState);
      }
    } else {
      if (args.length > 0) {
        store.currentState[args[0]] = newState;
      } else {
        store.currentState = newState;
      }
    }

    store.options.onSetAIState?.({
      key: args.length > 0 ? args[0] : undefined,
      state: store.currentState,
      done,
    });
  }

  const mutableState = {
    get: () => {
      if (args.length > 0) {
        const key = args[0];
        if (typeof store.currentState !== 'object') {
          throw new Error(
            `You can't get the "${String(
              key,
            )}" field from the AI state because it's not an object.`,
          );
        }
        return store.currentState[key] as Readonly<AIStateWithKey>;
      }

      return store.currentState as Readonly<AIState>;
    },
    update: function update(newAIState: NewStateOrUpdater) {
      doUpdate(newAIState, false);
    },
    done: function done(...doneArgs: [] | [NewStateOrUpdater]) {
      if (doneArgs.length > 0) {
        doUpdate(doneArgs[0] as NewStateOrUpdater, true);
      }

      const delta = aiStateDiffPatcher.diff(
        store.originalState,
        store.currentState,
      );
      store.mutationDeltaResolve!(delta);
    },
  };

  return mutableState;
}

export { getAIState, getMutableAIState };
