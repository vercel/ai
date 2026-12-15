import { LoadSettingError } from '@ai-sdk/provider';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  deserializeModelOptions,
  serializeModelOptions,
} from './serialize-model-options';
import { SerializationError } from './serialization-error';

type TestConfig = Record<string, unknown> & {
  headers?: () => Record<string, string | undefined>;
};

describe('serializeModelOptions', () => {
  it('returns modelId and serializable config', () => {
    const result = serializeModelOptions({
      modelId: 'claude-sonnet-4-20250514',
      config: {
        provider: 'anthropic.messages',
        baseURL: 'https://api.anthropic.com/v1',
        headers: () => ({ 'x-api-key': 'sk-test' }),
        fetch: undefined,
        generateId: () => 'id',
        supportedUrls: () => ({}),
        supportsNativeStructuredOutput: true,
        supportsStrictTools: false,
      },
    });

    expect(result).toEqual({
      modelId: 'claude-sonnet-4-20250514',
      config: {
        provider: 'anthropic.messages',
        baseURL: 'https://api.anthropic.com/v1',
        headers: { 'x-api-key': 'sk-test' },
        supportsNativeStructuredOutput: true,
        supportsStrictTools: false,
      },
    });
  });

  it('resolves headers functions but filters out other functions', () => {
    const result = serializeModelOptions({
      modelId: 'gpt-4',
      config: {
        provider: 'openai',
        headers: () => ({ authorization: 'Bearer sk-test' }),
        url: () => 'https://api.openai.com/v1/chat/completions',
      },
    });

    expect(result).toEqual({
      modelId: 'gpt-4',
      config: {
        provider: 'openai',
        headers: { authorization: 'Bearer sk-test' },
      },
    });
  });

  it('filters out objects containing functions', () => {
    const config: TestConfig = {
      provider: 'openai-compatible',
      errorStructure: {
        errorSchema: {},
        errorToMessage: () => 'error',
      },
      metadataExtractor: {
        extractMetadata: async () => undefined,
        createStreamExtractor: () => ({}),
      },
    };

    const result = serializeModelOptions({
      modelId: 'model',
      config,
    });

    expect(result).toEqual({
      modelId: 'model',
      config: { provider: 'openai-compatible' },
    });
  });

  it('keeps arrays of primitives', () => {
    const config: TestConfig = {
      provider: 'test',
      tags: ['a', 'b'],
      fn: () => {},
    };

    const result = serializeModelOptions({
      modelId: 'model',
      config,
    });

    expect(result).toEqual({
      modelId: 'model',
      config: { provider: 'test', tags: ['a', 'b'] },
    });
  });

  it('throws when headers resolve asynchronously', () => {
    expect(() =>
      serializeModelOptions({
        modelId: 'model',
        config: {
          provider: 'test',
          headers: async () => ({ 'x-api-key': 'sk-test' }),
        },
      }),
    ).toThrow(SerializationError);
  });

  it('throws when headers is a function returning a Promise', () => {
    expect(() =>
      serializeModelOptions({
        modelId: 'model',
        config: {
          provider: 'test',
          headers: () => Promise.resolve({ 'x-api-key': 'sk-test' }),
        },
      }),
    ).toThrow('Cannot serialize asynchronous model options.');
  });

  it('marks serialization errors for cross-realm detection', () => {
    let serializationError: unknown;

    try {
      serializeModelOptions({
        modelId: 'model',
        config: {
          headers: async () => ({}),
        },
      });
    } catch (error) {
      serializationError = error;
    }

    expect(SerializationError.isInstance(serializationError)).toBe(true);
  });

  it('filters out class instances', () => {
    const config: TestConfig = {
      provider: 'test',
      date: new Date(),
      regex: /test/,
    };

    const result = serializeModelOptions({
      modelId: 'model',
      config,
    });

    expect(result).toEqual({
      modelId: 'model',
      config: { provider: 'test' },
    });
  });
});

describe('serializeModelOptions with referenceEnvironmentVariables', () => {
  const apiKey = 'sk-test-0123456789abcdef';

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('keeps environment variable values when not enabled', () => {
    vi.stubEnv('TEST_PROVIDER_API_KEY', apiKey);

    const result = serializeModelOptions({
      modelId: 'model',
      config: {
        provider: 'test',
        headers: () => ({ authorization: `Bearer ${apiKey}` }),
      },
    });

    expect(result.config).toEqual({
      provider: 'test',
      headers: { authorization: `Bearer ${apiKey}` },
    });
  });

  it('replaces environment variable values in resolved headers with references', () => {
    vi.stubEnv('TEST_PROVIDER_API_KEY', apiKey);

    const result = serializeModelOptions({
      modelId: 'model',
      config: {
        provider: 'test',
        headers: () => ({
          authorization: `Bearer ${apiKey}`,
          'user-agent': 'ai-sdk/test',
        }),
      },
      referenceEnvironmentVariables: true,
    });

    expect(JSON.stringify(result)).not.toContain(apiKey);
    expect(result.config.headers).toEqual({
      authorization: { '~env': ['Bearer ', { name: 'TEST_PROVIDER_API_KEY' }] },
      'user-agent': 'ai-sdk/test',
    });
  });

  it('replaces environment variable values in nested config strings', () => {
    vi.stubEnv('TEST_PROVIDER_API_KEY', apiKey);

    const config: TestConfig = {
      provider: 'test',
      apiKey,
      nested: { values: [`${apiKey}:${apiKey}`] },
    };

    const result = serializeModelOptions({
      modelId: 'model',
      config,
      referenceEnvironmentVariables: true,
    });

    expect(JSON.stringify(result)).not.toContain(apiKey);
    expect(result.config).toEqual({
      provider: 'test',
      apiKey: { '~env': [{ name: 'TEST_PROVIDER_API_KEY' }] },
      nested: {
        values: [
          {
            '~env': [
              { name: 'TEST_PROVIDER_API_KEY' },
              ':',
              { name: 'TEST_PROVIDER_API_KEY' },
            ],
          },
        ],
      },
    });
  });

  it('prefers the longest environment variable value', () => {
    vi.stubEnv('TEST_SHORT_VALUE', apiKey.slice(0, -1));
    vi.stubEnv('TEST_PROVIDER_API_KEY', apiKey);

    const result = serializeModelOptions({
      modelId: 'model',
      config: { headers: () => ({ 'x-api-key': apiKey }) },
      referenceEnvironmentVariables: true,
    });

    expect(result.config.headers).toEqual({
      'x-api-key': { '~env': [{ name: 'TEST_PROVIDER_API_KEY' }] },
    });
  });

  it('does not reference short environment variable values', () => {
    vi.stubEnv('TEST_SHORT_FLAG', 'test');

    const config: TestConfig = { provider: 'test' };

    const result = serializeModelOptions({
      modelId: 'model',
      config,
      referenceEnvironmentVariables: true,
    });

    expect(result.config).toEqual({ provider: 'test' });
  });

  it('keeps values that are not environment variable values', () => {
    const result = serializeModelOptions({
      modelId: 'model',
      config: { headers: () => ({ 'x-api-key': 'sk-explicit-not-in-env' }) },
      referenceEnvironmentVariables: true,
    });

    expect(result.config.headers).toEqual({
      'x-api-key': 'sk-explicit-not-in-env',
    });
  });

  it('round-trips through deserializeModelOptions', () => {
    vi.stubEnv('TEST_PROVIDER_API_KEY', apiKey);
    const config = {
      provider: 'test',
      baseURL: 'https://example.com/v1',
      headers: { authorization: `Bearer ${apiKey}`, 'user-agent': 'ai-sdk' },
      tags: ['a', apiKey],
    };

    const serialized = serializeModelOptions({
      modelId: 'model',
      config,
      referenceEnvironmentVariables: true,
    });

    expect(
      deserializeModelOptions(JSON.parse(JSON.stringify(serialized.config))),
    ).toEqual(config);
  });

  it('reads the environment variable at deserialization time', () => {
    vi.stubEnv('TEST_PROVIDER_API_KEY', apiKey);
    const serialized = serializeModelOptions({
      modelId: 'model',
      config: { headers: () => ({ 'x-api-key': apiKey }) },
      referenceEnvironmentVariables: true,
    });

    vi.stubEnv('TEST_PROVIDER_API_KEY', 'sk-rotated-0123456789abcdef');

    expect(deserializeModelOptions(serialized.config)).toEqual({
      headers: { 'x-api-key': 'sk-rotated-0123456789abcdef' },
    });
  });

  it('throws when a referenced environment variable is not set', () => {
    vi.stubEnv('TEST_PROVIDER_API_KEY', apiKey);
    const serialized = serializeModelOptions({
      modelId: 'model',
      config: { headers: () => ({ 'x-api-key': apiKey }) },
      referenceEnvironmentVariables: true,
    });

    vi.stubEnv('TEST_PROVIDER_API_KEY', undefined);

    expect(() => deserializeModelOptions(serialized.config)).toThrow(
      LoadSettingError,
    );
  });

  it('returns configs without references unchanged', () => {
    const config = {
      provider: 'test',
      headers: { 'x-api-key': 'sk-explicit' },
      nested: { '~env': 'not a reference', other: true },
    };

    expect(deserializeModelOptions(config)).toEqual(config);
  });
});
