import {
  LoadSettingError,
  type JSONObject,
  type JSONValue,
} from '@ai-sdk/provider';
import { isJSONSerializable } from './is-json-serializable';
import type { Resolvable } from './resolve';
import { SerializationError } from './serialization-error';

/**
 * Environment variable values shorter than this are never replaced by a
 * reference, so that short values such as `1` or `production` don't match
 * unrelated parts of the configuration.
 */
const MIN_ENVIRONMENT_VALUE_LENGTH = 16;

/**
 * Key of the marker object that stands in for a configuration string built
 * from environment variable values.
 */
const ENVIRONMENT_REFERENCE_KEY = '~env';

type EnvironmentReferenceSegment = string | { name: string };

type EnvironmentReference = {
  [ENVIRONMENT_REFERENCE_KEY]: EnvironmentReferenceSegment[];
};

/**
 * Serializes a model instance for workflow step boundaries.
 * Returns the `modelId` plus the JSON-serializable config properties.
 *
 * Non-serializable values are omitted. As a special case, a
 * function-valued `headers` property is resolved during serialization
 * and included if the returned value is JSON-serializable.
 *
 * With `referenceEnvironmentVariables`, every part of a config string that
 * equals the value of an environment variable (for example an API key read
 * from `OPENAI_API_KEY`, inside a resolved `Authorization` header) is
 * serialized as a reference to that variable instead of its value, and is
 * read from the environment again by {@link deserializeModelOptions} when
 * the model is deserialized. The deserializer must call
 * `deserializeModelOptions` on the config.
 *
 * Used as the body of `static [WORKFLOW_SERIALIZE]` in provider models.
 *
 * @example
 * ```ts
 * static [WORKFLOW_SERIALIZE](model: MyLanguageModel) {
 *   return serializeModelOptions({
 *     modelId: model.modelId,
 *     config: model.config,
 *     referenceEnvironmentVariables: true,
 *   });
 * }
 *
 * static [WORKFLOW_DESERIALIZE](options: {
 *   modelId: string;
 *   config: MyLanguageModelConfig;
 * }) {
 *   return new MyLanguageModel(
 *     options.modelId,
 *     deserializeModelOptions(options.config),
 *   );
 * }
 * ```
 */
export function serializeModelOptions<
  CONFIG extends {
    headers?: Resolvable<Record<string, string | undefined>>;
  },
>(options: {
  modelId: string;
  config: CONFIG;
  referenceEnvironmentVariables?: boolean;
}): {
  modelId: string;
  config: JSONObject;
} {
  const serializableConfig: JSONObject = {};
  for (const [key, value] of Object.entries(options.config)) {
    if (key === 'headers') {
      const resolvedHeaders = resolveSync(value);
      if (isJSONSerializable(resolvedHeaders)) {
        serializableConfig[key] = resolvedHeaders;
      }
    } else if (isJSONSerializable(value)) {
      serializableConfig[key] = value;
    }
  }

  if (options.referenceEnvironmentVariables !== true) {
    return { modelId: options.modelId, config: serializableConfig };
  }

  const environmentValues = getEnvironmentValues();
  return {
    modelId: options.modelId,
    config:
      environmentValues.length === 0
        ? serializableConfig
        : (referenceEnvironmentValues(
            serializableConfig,
            environmentValues,
          ) as JSONObject),
  };
}

/**
 * Restores a model config serialized by {@link serializeModelOptions} with
 * `referenceEnvironmentVariables`: every environment variable reference is
 * replaced by the variable's current value. A config without references is
 * returned as is.
 *
 * Used in `static [WORKFLOW_DESERIALIZE]` in provider models.
 *
 * @throws {LoadSettingError} When a referenced environment variable is not
 * set.
 */
export function deserializeModelOptions<CONFIG>(config: CONFIG): CONFIG {
  return restoreEnvironmentValues(config) as CONFIG;
}

function resolveSync<T>(value: Resolvable<T>): T {
  let next: unknown = value;
  if (typeof value === 'function') {
    next = (value as () => unknown)();
  }

  if (next instanceof Promise) {
    throw new SerializationError({
      message: 'Cannot serialize asynchronous model options.',
    });
  }

  return next as T;
}

/**
 * Environment variables whose values are long enough to reference, longest
 * value first (ties by name), so that a value containing another one wins.
 */
function getEnvironmentValues(): Array<[name: string, value: string]> {
  if (typeof process === 'undefined' || process.env == null) {
    return [];
  }

  return Object.entries(process.env)
    .filter(
      (entry): entry is [string, string] =>
        typeof entry[1] === 'string' &&
        entry[1].length >= MIN_ENVIRONMENT_VALUE_LENGTH,
    )
    .sort(
      ([nameA, valueA], [nameB, valueB]) =>
        valueB.length - valueA.length || nameA.localeCompare(nameB),
    );
}

function referenceEnvironmentValues(
  value: JSONValue,
  environmentValues: Array<[name: string, value: string]>,
): JSONValue {
  if (typeof value === 'string') {
    return referenceEnvironmentValuesInString(value, environmentValues);
  }

  if (Array.isArray(value)) {
    return value.map(item =>
      referenceEnvironmentValues(item, environmentValues),
    );
  }

  if (value != null && typeof value === 'object') {
    const result: JSONObject = {};
    for (const [key, item] of Object.entries(value)) {
      result[key] =
        item === undefined
          ? item
          : referenceEnvironmentValues(item, environmentValues);
    }
    return result;
  }

  return value;
}

function referenceEnvironmentValuesInString(
  value: string,
  environmentValues: Array<[name: string, value: string]>,
): string | EnvironmentReference {
  const segments: EnvironmentReferenceSegment[] = [];
  let rest = value;
  let hasReference = false;

  while (rest.length > 0) {
    let match: { index: number; name: string; length: number } | undefined;

    for (const [name, environmentValue] of environmentValues) {
      const index = rest.indexOf(environmentValue);
      // Values are sorted longest first, so on an equal index the first
      // match is the longest one.
      if (index !== -1 && (match == null || index < match.index)) {
        match = { index, name, length: environmentValue.length };
      }
    }

    if (match == null) {
      segments.push(rest);
      break;
    }

    if (match.index > 0) {
      segments.push(rest.slice(0, match.index));
    }
    segments.push({ name: match.name });
    hasReference = true;
    rest = rest.slice(match.index + match.length);
  }

  return hasReference ? { [ENVIRONMENT_REFERENCE_KEY]: segments } : value;
}

function restoreEnvironmentValues(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(restoreEnvironmentValues);
  }

  if (value == null || typeof value !== 'object') {
    return value;
  }

  if (isEnvironmentReference(value)) {
    return value[ENVIRONMENT_REFERENCE_KEY]
      .map(segment =>
        typeof segment === 'string'
          ? segment
          : loadEnvironmentValue(segment.name),
      )
      .join('');
  }

  const result: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    result[key] = restoreEnvironmentValues(item);
  }
  return result;
}

function isEnvironmentReference(value: object): value is EnvironmentReference {
  const keys = Object.keys(value);
  if (keys.length !== 1 || keys[0] !== ENVIRONMENT_REFERENCE_KEY) {
    return false;
  }

  const segments = (value as Record<string, unknown>)[
    ENVIRONMENT_REFERENCE_KEY
  ];
  return (
    Array.isArray(segments) &&
    segments.every(
      segment =>
        typeof segment === 'string' ||
        (segment != null &&
          typeof segment === 'object' &&
          typeof (segment as { name?: unknown }).name === 'string'),
    )
  );
}

function loadEnvironmentValue(name: string): string {
  const value =
    typeof process === 'undefined' ? undefined : process.env?.[name];

  if (value == null) {
    throw new LoadSettingError({
      message: `The model configuration reads the ${name} environment variable, which is not set.`,
    });
  }

  return value;
}
