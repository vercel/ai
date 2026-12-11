import type { JSONValue } from '@ai-sdk/provider';

/**
 * Returns whether a value is a plain JSON value: `null`, a string, number or
 * boolean, an array of JSON values, or a plain object whose properties are
 * JSON values or `undefined`. Unlike `isJSONValue`, class instances such as a
 * `Date` and cyclic structures are rejected.
 */
export function isPlainJSONValue(options: {
  /**
   * Value to check.
   */
  value: unknown;

  /**
   * Objects in the current recursion path, used to reject cycles.
   */
  ancestors?: WeakSet<object>;
}): boolean {
  const { value } = options;
  if (
    value === null ||
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean'
  ) {
    return true;
  }
  if (typeof value !== 'object') return false;

  const ancestors = options.ancestors ?? new WeakSet<object>();
  if (ancestors.has(value)) return false;
  ancestors.add(value);
  try {
    if (Array.isArray(value)) {
      return value.every(item => isPlainJSONValue({ value: item, ancestors }));
    }
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) return false;
    return Object.values(value).every(
      item =>
        item === undefined || isPlainJSONValue({ value: item, ancestors }),
    );
  } finally {
    ancestors.delete(value);
  }
}

/**
 * Returns whether two JSON values are equal, regardless of the order of object
 * keys.
 */
export function isSameJSONValue(options: {
  /**
   * First value.
   */
  left: JSONValue;

  /**
   * Second value.
   */
  right: JSONValue;
}): boolean {
  const { left, right } = options;
  if (left === right) return true;
  if (Array.isArray(left) || Array.isArray(right)) {
    return (
      Array.isArray(left) &&
      Array.isArray(right) &&
      left.length === right.length &&
      left.every((value, index) =>
        isSameJSONValue({ left: value, right: right[index] }),
      )
    );
  }
  if (
    typeof left !== 'object' ||
    typeof right !== 'object' ||
    left == null ||
    right == null
  ) {
    return false;
  }
  const leftObject = left as { readonly [key: string]: JSONValue | undefined };
  const rightObject = right as {
    readonly [key: string]: JSONValue | undefined;
  };
  const leftKeys = Object.keys(leftObject).filter(
    key => leftObject[key] !== undefined,
  );
  const rightKeys = Object.keys(rightObject).filter(
    key => rightObject[key] !== undefined,
  );
  return (
    leftKeys.length === rightKeys.length &&
    leftKeys.every(key => {
      if (!Object.hasOwn(rightObject, key)) return false;
      const leftValue = leftObject[key];
      const rightValue = rightObject[key];
      return (
        leftValue !== undefined &&
        rightValue !== undefined &&
        isSameJSONValue({ left: leftValue, right: rightValue })
      );
    })
  );
}
