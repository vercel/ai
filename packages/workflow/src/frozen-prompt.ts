import type { LanguageModelV4Prompt } from '@ai-sdk/provider';
import type { ModelCallResult } from './model-call.js';

/**
 * The conversation as a deeply frozen value, for the input of a model step.
 *
 * The workflow runtime stores a step input in full, so a conversation that is
 * passed to every model step is stored again by each of them. A deeply frozen
 * value is the exception: the runtime stores it as its change from a version
 * that an earlier step returned. A model step that the loop continues after
 * therefore returns the frozen prompt it received (see `ModelCallResult`),
 * and the next prompt is built on that returned value, so that it is stored
 * as the messages added since.
 *
 * The agent's own conversation stays mutable, since callbacks receive it. The
 * frozen value is a copy that is brought up to date before each model step:
 * a message that still equals its frozen copy keeps that copy, which is how
 * the runtime recognizes it as unchanged.
 *
 * Runs in workflow context.
 */
export interface PromptFreezer {
  /**
   * A deeply frozen copy of the prompt, or the prompt itself when it holds
   * something that cannot be frozen as plain data.
   */
  freeze(prompt: LanguageModelV4Prompt): LanguageModelV4Prompt;

  /**
   * Continues from the frozen prompt that a model step returned: the runtime
   * knows that value, and not the one that was passed to the step.
   */
  continueFrom(returned: LanguageModelV4Prompt): void;

  /** Stops freezing, for a runtime that does not store frozen values. */
  disable(): void;
}

export function createPromptFreezer(): PromptFreezer {
  let frozen: LanguageModelV4Prompt | undefined;
  let enabled = true;

  return {
    freeze(prompt) {
      if (!enabled) return prompt;

      const messages: unknown[] = [];
      let reused = frozen != null && frozen.length === prompt.length;
      for (let index = 0; index < prompt.length; index++) {
        const known = frozen?.[index];
        if (known !== undefined && sameData(known, prompt[index])) {
          messages.push(known);
          continue;
        }
        const copy = frozenCopy(prompt[index]);
        if (copy === NOT_PLAIN_DATA) {
          // Stored in full by the runtime either way.
          return prompt;
        }
        messages.push(copy);
        reused = false;
      }

      if (!reused) {
        frozen = Object.freeze(messages) as LanguageModelV4Prompt;
      }
      return frozen as LanguageModelV4Prompt;
    },
    continueFrom(returned) {
      if (enabled && isFrozenPrompt(returned)) frozen = returned;
    },
    disable() {
      enabled = false;
      frozen = undefined;
    },
  };
}

/**
 * Whether a value is one that {@link PromptFreezer} made, possibly after the
 * runtime stored and rebuilt it. A runtime that does not store frozen values
 * rebuilds a step input as ordinary, unfrozen objects.
 */
export function isFrozenPrompt(prompt: unknown): boolean {
  return Array.isArray(prompt) && prompt.length > 0 && Object.isFrozen(prompt);
}

/**
 * Runs a model step's call. A frozen prompt is passed on as an unfrozen copy,
 * since a provider or a middleware may change the prompt it is given, and is
 * returned with the result when the model called tools that the workflow
 * runs: the loop then continues with another model step, whose prompt the
 * runtime can store as its change from the returned one. A result that ends
 * the loop does not return it, since it would only be stored once more.
 *
 * Runs in step context.
 */
export async function runWithStoredPrompt(
  prompt: LanguageModelV4Prompt,
  run: (prompt: LanguageModelV4Prompt) => Promise<ModelCallResult>,
): Promise<ModelCallResult> {
  if (!isFrozenPrompt(prompt)) return run(prompt);

  const result = await run(unfrozenCopy(prompt));
  return continuesWithToolResults(result) ? { ...result, prompt } : result;
}

/** Whether the workflow runs tools for this result and calls the model again. */
export function continuesWithToolResults(
  result: ModelCallResult,
): result is Exclude<ModelCallResult, { aborted: true }> {
  return (
    !result.aborted &&
    !('terminalError' in result) &&
    result.toolCalls.some(toolCall => !toolCall.providerExecuted)
  );
}

/**
 * An unfrozen copy of a frozen prompt, for code that may change the prompt it
 * is given, such as a provider or a middleware. Byte arrays and dates are
 * shared with the frozen value.
 */
export function unfrozenCopy<VALUE>(value: VALUE): VALUE {
  if (Array.isArray(value)) return value.map(unfrozenCopy) as VALUE;
  if (isPlainObject(value)) {
    const copy: Record<string, unknown> = {};
    for (const key of Object.keys(value)) copy[key] = unfrozenCopy(value[key]);
    return copy as VALUE;
  }
  return value;
}

const NOT_PLAIN_DATA = Symbol('not plain data');

/**
 * A deeply frozen copy of plain data: objects, arrays, primitives, byte
 * arrays and dates. Byte arrays and dates are copied, because they can still
 * change after freezing and the runtime trusts that they do not. Returns
 * {@link NOT_PLAIN_DATA} for anything else, such as a `URL` or a class
 * instance, which the runtime does not store by reference.
 */
function frozenCopy(value: unknown): unknown {
  if (value === null || typeof value !== 'object') {
    return typeof value === 'function' || typeof value === 'symbol'
      ? NOT_PLAIN_DATA
      : value;
  }
  if (Array.isArray(value)) {
    const copy: unknown[] = [];
    for (let index = 0; index < value.length; index++) {
      // A sparse array is stored in full.
      if (!(index in value)) return NOT_PLAIN_DATA;
      const item = frozenCopy(value[index]);
      if (item === NOT_PLAIN_DATA) return NOT_PLAIN_DATA;
      copy.push(item);
    }
    return Object.freeze(copy);
  }
  if (isPlainObject(value)) {
    const copy: Record<string, unknown> = {};
    for (const key of Object.keys(value)) {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (descriptor == null || !('value' in descriptor)) return NOT_PLAIN_DATA;
      const item = frozenCopy(descriptor.value);
      if (item === NOT_PLAIN_DATA) return NOT_PLAIN_DATA;
      copy[key] = item;
    }
    return Object.freeze(copy);
  }
  if (isUint8Array(value)) return value.slice();
  if (isDate(value)) return new Date(value);
  return NOT_PLAIN_DATA;
}

/** Whether a frozen copy still holds the same data as the value it was made from. */
function sameData(frozen: unknown, value: unknown): boolean {
  if (Object.is(frozen, value)) return true;
  if (
    frozen === null ||
    value === null ||
    typeof frozen !== 'object' ||
    typeof value !== 'object'
  ) {
    return false;
  }
  if (Array.isArray(frozen)) {
    if (!Array.isArray(value) || frozen.length !== value.length) return false;
    for (let index = 0; index < frozen.length; index++) {
      if (!(index in value) || !sameData(frozen[index], value[index])) {
        return false;
      }
    }
    return true;
  }
  if (isPlainObject(frozen)) {
    if (!isPlainObject(value)) return false;
    const keys = Object.keys(frozen);
    const valueKeys = Object.keys(value);
    if (keys.length !== valueKeys.length) return false;
    for (let index = 0; index < keys.length; index++) {
      const key = keys[index];
      // In the same order: a provider may read the keys in that order.
      if (valueKeys[index] !== key || !sameData(frozen[key], value[key])) {
        return false;
      }
    }
    return true;
  }
  if (isUint8Array(frozen)) {
    if (!isUint8Array(value) || frozen.length !== value.length) {
      return false;
    }
    for (let index = 0; index < frozen.length; index++) {
      if (frozen[index] !== value[index]) return false;
    }
    return true;
  }
  if (isDate(frozen)) {
    return isDate(value) && frozen.getTime() === value.getTime();
  }
  return false;
}

/**
 * Not by prototype identity: an object made in workflow code and one that the
 * runtime rebuilt from a step result have different `Object.prototype`s.
 */
function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === null || Object.getPrototypeOf(prototype) === null;
}

function isDate(value: unknown): value is Date {
  return Object.prototype.toString.call(value) === '[object Date]';
}

/** Not `instanceof`: the runtime rebuilds byte arrays with its own class. */
function isUint8Array(value: unknown): value is Uint8Array {
  return Object.prototype.toString.call(value) === '[object Uint8Array]';
}
