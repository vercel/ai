import {
  createAssistantMessageEventStream,
  type MutableModels,
} from '@earendil-works/pi-ai';
import { normalizeContext } from '@earendil-works/pi-ai/utils/transcript';
import { describe, expect, test, vi } from 'vitest';
import { PI_CLIENT_APP, createPiModelRuntime } from './pi-model-runtime';

describe('createPiModelRuntime', () => {
  test('resolves AI Gateway models with the configured base URL', () => {
    const runtime = createPiModelRuntime({
      auth: {
        mode: 'ai-gateway',
        apiKey: 'test-key',
        baseUrl: 'https://gateway.example.com',
      },
    });

    const model = runtime.resolveModel();

    expect(model).toMatchObject({
      provider: 'vercel-ai-gateway',
      id: 'anthropic/claude-sonnet-5.5',
      baseUrl: 'https://gateway.example.com',
    });
  });

  test('throws for a model AI Gateway does not offer', () => {
    const runtime = createPiModelRuntime({
      auth: {
        mode: 'ai-gateway',
        apiKey: 'test-key',
        baseUrl: 'https://ai-gateway.vercel.sh',
      },
    });

    expect(() => runtime.resolveModel({ modelId: 'unknown/model' })).toThrow(
      "Pi harness: the model 'unknown/model' is not available through AI Gateway.",
    );
  });

  test('resolves direct provider models with optional provider prefix and custom base URL', () => {
    const anthropicRuntime = createPiModelRuntime({
      auth: {
        mode: 'direct',
        provider: 'anthropic',
        apiKey: 'sk-ant-test',
        env: {
          ANTHROPIC_API_KEY: 'sk-ant-test',
          ANTHROPIC_BASE_URL: 'https://anthropic.proxy.example.com',
        },
      },
    });

    expect(
      anthropicRuntime.resolveModel({ modelId: 'claude-sonnet-4-6' }),
    ).toMatchObject({
      provider: 'anthropic',
      id: 'claude-sonnet-4-6',
      baseUrl: 'https://anthropic.proxy.example.com',
    });

    expect(
      anthropicRuntime.resolveModel({ modelId: 'anthropic/claude-sonnet-4-6' }),
    ).toMatchObject({
      provider: 'anthropic',
      id: 'claude-sonnet-4-6',
      baseUrl: 'https://anthropic.proxy.example.com',
    });

    expect(anthropicRuntime.resolveModel()).toMatchObject({
      provider: 'anthropic',
      id: 'claude-opus-5-5',
      baseUrl: 'https://anthropic.proxy.example.com',
    });

    const openaiRuntime = createPiModelRuntime({
      auth: {
        mode: 'direct',
        provider: 'openai',
        apiKey: 'sk-openai-test',
        env: { OPENAI_API_KEY: 'sk-openai-test' },
      },
    });
    expect(openaiRuntime.resolveModel()).toMatchObject({
      provider: 'openai',
      id: 'gpt-6.2-sol',
    });

    expect(
      openaiRuntime.resolveModel({ modelId: 'openai/gpt-4.1' }),
    ).toMatchObject({
      provider: 'openai',
      id: 'gpt-4.1',
    });
  });

  test('throws for an unsupported provider or unknown direct model', () => {
    expect(() =>
      createPiModelRuntime({
        auth: {
          mode: 'direct',
          provider: 'not-a-provider',
          apiKey: 'test-key',
          env: {},
        },
      }),
    ).toThrow("Pi harness: unsupported provider 'not-a-provider'.");

    const runtime = createPiModelRuntime({
      auth: {
        mode: 'direct',
        provider: 'openai',
        apiKey: 'test-key',
        env: {},
      },
    });

    expect(() => runtime.resolveModel({ modelId: 'unknown-model' })).toThrow(
      "Pi harness: the model 'unknown-model' is not available for provider 'openai'.",
    );
  });

  test('resolves login provider models and refreshes expiring tokens before streaming', async () => {
    const refresh = vi.fn(async () => ({
      accessToken: 'refreshed-access-token',
      refreshToken: 'refresh-token',
      expiresAt: Date.now() + 3_600_000,
    }));

    const runtime = createPiModelRuntime({
      auth: {
        mode: 'login',
        provider: 'openai-codex',
        token: {
          accessToken: 'expiring-access-token',
          refreshToken: 'refresh-token',
          expiresAt: Date.now() + 10_000,
        },
        refresh,
      },
    });

    const model = runtime.resolveModel({
      modelId: 'openai-codex/gpt-5.6-luna',
    });
    expect(model).toMatchObject({
      provider: 'openai-codex',
      id: 'gpt-5.6-luna',
    });

    const capturedOptions: Array<Record<string, unknown> | undefined> = [];
    const piAi = await import('@earendil-works/pi-ai');
    const originalCreateModels = piAi.createModels;
    const dummyStream = createAssistantMessageEventStream();
    const streamSimpleSpy = vi.fn(
      (
        _model: unknown,
        _context: unknown,
        options?: Record<string, unknown>,
      ) => {
        capturedOptions.push(options);
        return dummyStream;
      },
    );

    const prototype = Object.getPrototypeOf(
      originalCreateModels(),
    ) as MutableModels;
    const spy = vi
      .spyOn(prototype, 'streamSimple')
      .mockImplementation(streamSimpleSpy as MutableModels['streamSimple']);

    try {
      const transcriptContext = normalizeContext({ messages: [] });
      await runtime.streamFn(model, transcriptContext);
      await runtime.streamFn(model, transcriptContext);
    } finally {
      spy.mockRestore();
    }

    expect(refresh).toHaveBeenCalledTimes(1);
    expect(capturedOptions).toHaveLength(2);
    expect(capturedOptions[0]).toMatchObject({
      apiKey: 'refreshed-access-token',
      headers: {
        'User-Agent': PI_CLIENT_APP,
        'x-client-app': PI_CLIENT_APP,
      },
    });
    expect(capturedOptions[1]).toMatchObject({
      apiKey: 'refreshed-access-token',
    });
  });

  test('identifies the client app', () => {
    expect(PI_CLIENT_APP).toBe('ai-sdk-harness-pi-v2/0.0.0-test');
  });
});
