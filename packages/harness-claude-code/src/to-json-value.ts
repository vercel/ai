import {
  isJSONObject,
  type JSONObject,
  type JSONValue,
} from '@ai-sdk/provider';
import { secureJsonParse } from '@ai-sdk/provider-utils';

/**
 * Converts a value of Claude Code or an MCP server into a plain JSON value,
 * the way `JSON.stringify` serializes it: `undefined` properties are dropped,
 * `toJSON()` is applied, and a top-level `undefined` becomes `null`.
 *
 * Values recorded in the log must be plain JSON, while tool responses and
 * usage objects may carry `undefined` fields.
 */
export function toJSONValue(options: {
  /**
   * Value to convert.
   */
  value: unknown;
}): JSONValue {
  const serialized = JSON.stringify(options.value);
  return serialized === undefined ? null : secureJsonParse(serialized);
}

/**
 * Converts an object into a plain JSON object, like `toJSONValue()`. Throws
 * when the object does not serialize to a JSON object, e.g. because its
 * `toJSON()` returns another kind of value.
 */
export function toJSONObject(options: {
  /**
   * Object to convert.
   */
  value: object;
}): JSONObject {
  const value = toJSONValue(options);
  if (!isJSONObject(value) || Array.isArray(value)) {
    throw new Error('The value does not serialize to a JSON object.');
  }
  return value;
}
