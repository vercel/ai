import { DownloadError, withTelemetryRedaction } from '@ai-sdk/provider-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { VERSION } from '../version';
import { createTelemetryDispatcher } from './create-telemetry-dispatcher';
import { redactTelemetryCredentials } from './redact-telemetry-credentials';
import type { Telemetry } from './telemetry';
import { registerTelemetry } from './telemetry-registry';

const dummyEvent = {} as any;
const augmentedDummyEvent = {
  ...dummyEvent,
  aiVersion: VERSION,
  recordInputs: undefined,
  recordOutputs: undefined,
  functionId: undefined,
};

beforeEach(() => {
  globalThis.AI_SDK_TELEMETRY_INTEGRATIONS = undefined;
});

describe('createTelemetryDispatcher', () => {
  it('omits listeners when no integrations are configured', async () => {
    const telemetry = createTelemetryDispatcher({});

    expect(telemetry.onStart).toBeUndefined();
    expect(telemetry.onStepStart).toBeUndefined();
    expect(telemetry.onLanguageModelCallStart).toBeUndefined();
    expect(telemetry.onLanguageModelCallEnd).toBeUndefined();
    expect(telemetry.onToolExecutionStart).toBeUndefined();
    expect(telemetry.onToolExecutionEnd).toBeUndefined();
    expect(telemetry.onStepEnd).toBeUndefined();
    expect(telemetry.onObjectStepStart).toBeUndefined();
    expect(telemetry.onObjectStepEnd).toBeUndefined();
    expect(telemetry.onEmbedStart).toBeUndefined();
    expect(telemetry.onEmbedEnd).toBeUndefined();
    expect(telemetry.onRerankStart).toBeUndefined();
    expect(telemetry.onRerankEnd).toBeUndefined();
    expect(telemetry.experimental_onDecideStart).toBeUndefined();
    expect(telemetry.experimental_onDecisionModelCallStart).toBeUndefined();
    expect(telemetry.experimental_onDecisionModelCallEnd).toBeUndefined();
    expect(telemetry.experimental_onDecideEnd).toBeUndefined();
    expect(telemetry.experimental_onExtractStart).toBeUndefined();
    expect(telemetry.experimental_onExtractionModelCallStart).toBeUndefined();
    expect(telemetry.experimental_onExtractionModelCallEnd).toBeUndefined();
    expect(telemetry.experimental_onExtractEnd).toBeUndefined();
    expect(telemetry.experimental_onBatchStart).toBeUndefined();
    expect(telemetry.experimental_onBatchEnd).toBeUndefined();
    expect(telemetry.experimental_onStreamTranscriptionStart).toBeUndefined();
    expect(telemetry.experimental_onStreamTranscriptionEnd).toBeUndefined();
    expect(telemetry.onEnd).toBeUndefined();
    expect(telemetry.onAbort).toBeUndefined();
    expect(telemetry.onError).toBeUndefined();
    expect(telemetry.executeLanguageModelCall).toBeDefined();
    expect(telemetry.executeTool).toBeDefined();

    await expect(
      telemetry.executeLanguageModelCall!({
        callId: 'call-1',
        execute: async () => 'result',
      }),
    ).resolves.toBe('result');
    await expect(
      telemetry.executeTool!({
        callId: 'call-1',
        toolCallId: 'tool-1',
        execute: async () => 'result',
      }),
    ).resolves.toBe('result');
  });

  it('accepts a single integration', async () => {
    const integration: Telemetry = {
      onStart: vi.fn(),
    };

    const telemetry = createTelemetryDispatcher({
      telemetry: { integrations: integration },
    });

    await telemetry.onStart!(dummyEvent);

    expect(integration.onStart).toHaveBeenCalledWith(augmentedDummyEvent);
  });

  it('adds the emitting SDK version without modifying the original event', async () => {
    const onStart = vi.fn();
    const event = Object.freeze({
      ...dummyEvent,
      aiVersion: 'other-version',
    });
    const telemetry = createTelemetryDispatcher({
      telemetry: { integrations: { onStart } },
    });

    await telemetry.onStart!(event);

    expect(onStart).toHaveBeenCalledWith(augmentedDummyEvent);
    expect(event.aiVersion).toBe('other-version');
  });

  it('accepts an array of integrations', () => {
    const telemetry = createTelemetryDispatcher({
      telemetry: {
        integrations: [{ onStart: vi.fn() }, { onEnd: vi.fn() }],
      },
    });

    expect(telemetry.onStart).toBeDefined();
    expect(telemetry.onEnd).toBeDefined();
  });

  it('omits listeners for methods that no integration implements', () => {
    const telemetry = createTelemetryDispatcher({
      telemetry: { integrations: [{ onStart: vi.fn() }] },
    });

    expect(telemetry.onToolExecutionStart).toBeUndefined();
    expect(telemetry.onEmbedEnd).toBeUndefined();
  });

  it('broadcasts an event to all integrations that implement the method', async () => {
    const onStart1 = vi.fn();
    const onStart2 = vi.fn();

    const telemetry = createTelemetryDispatcher({
      telemetry: {
        integrations: [{ onStart: onStart1 }, { onStart: onStart2 }],
      },
    });

    await telemetry.onStart!(dummyEvent);

    expect(onStart1).toHaveBeenCalledWith(augmentedDummyEvent);
    expect(onStart2).toHaveBeenCalledWith(augmentedDummyEvent);
  });

  it('fans out step-end events to deprecated onStepFinish integrations', async () => {
    const onStepEnd = vi.fn();
    const onStepFinish = vi.fn();

    const telemetry = createTelemetryDispatcher({
      telemetry: {
        integrations: [{ onStepEnd }, { onStepFinish }],
      },
    });

    await telemetry.onStepEnd!(dummyEvent);

    expect(onStepEnd).toHaveBeenCalledWith(augmentedDummyEvent);
    expect(onStepFinish).toHaveBeenCalledWith(augmentedDummyEvent);
  });

  it('skips integrations that do not implement the method', async () => {
    const onStart = vi.fn();

    const telemetry = createTelemetryDispatcher({
      telemetry: { integrations: [{ onStart }, {}] },
    });

    await telemetry.onStart!(dummyEvent);

    expect(onStart).toHaveBeenCalledOnce();
  });

  it('swallows async errors from individual integrations without affecting others', async () => {
    const onStart1 = vi.fn().mockRejectedValue(new Error('boom'));
    const onStart2 = vi.fn();

    const telemetry = createTelemetryDispatcher({
      telemetry: {
        integrations: [{ onStart: onStart1 }, { onStart: onStart2 }],
      },
    });

    await telemetry.onStart!(dummyEvent);

    expect(onStart1).toHaveBeenCalledWith(augmentedDummyEvent);
    expect(onStart2).toHaveBeenCalledWith(augmentedDummyEvent);
  });

  it('swallows sync errors thrown by integrations', async () => {
    const telemetry = createTelemetryDispatcher({
      telemetry: {
        integrations: [
          {
            onStart: () => {
              throw new Error('sync boom');
            },
          },
        ],
      },
    });

    await expect(telemetry.onStart!(dummyEvent)).resolves.toBeUndefined();
  });

  it('works with all lifecycle methods', async () => {
    const integration: Telemetry = {
      onStart: vi.fn(),
      onStepStart: vi.fn(),
      onLanguageModelCallStart: vi.fn(),
      onLanguageModelCallEnd: vi.fn(),
      onToolExecutionStart: vi.fn(),
      onToolExecutionEnd: vi.fn(),
      onStepEnd: vi.fn(),
      onObjectStepStart: vi.fn(),
      onObjectStepEnd: vi.fn(),
      onEmbedStart: vi.fn(),
      onEmbedEnd: vi.fn(),
      onRerankStart: vi.fn(),
      onRerankEnd: vi.fn(),
      experimental_onDecideStart: vi.fn(),
      experimental_onDecisionModelCallStart: vi.fn(),
      experimental_onDecisionModelCallEnd: vi.fn(),
      experimental_onDecideEnd: vi.fn(),
      experimental_onExtractStart: vi.fn(),
      experimental_onExtractionModelCallStart: vi.fn(),
      experimental_onExtractionModelCallEnd: vi.fn(),
      experimental_onExtractEnd: vi.fn(),
      experimental_onBatchStart: vi.fn(),
      experimental_onBatchEnd: vi.fn(),
      experimental_onStreamTranscriptionStart: vi.fn(),
      experimental_onStreamTranscriptionEnd: vi.fn(),
      onEnd: vi.fn(),
      onAbort: vi.fn(),
      onError: vi.fn(),
    };

    const telemetry = createTelemetryDispatcher({
      telemetry: { integrations: integration },
    });

    await telemetry.onStart!(dummyEvent);
    await telemetry.onStepStart!(dummyEvent);
    await telemetry.onLanguageModelCallStart!(dummyEvent);
    await telemetry.onLanguageModelCallEnd!(dummyEvent);
    await telemetry.onToolExecutionStart!(dummyEvent);
    await telemetry.onToolExecutionEnd!(dummyEvent);
    await telemetry.onStepEnd!(dummyEvent);
    await telemetry.onObjectStepStart!(dummyEvent);
    await telemetry.onObjectStepEnd!(dummyEvent);
    await telemetry.onEmbedStart!(dummyEvent);
    await telemetry.onEmbedEnd!(dummyEvent);
    await telemetry.onRerankStart!(dummyEvent);
    await telemetry.onRerankEnd!(dummyEvent);
    await telemetry.experimental_onDecideStart!(dummyEvent);
    await telemetry.experimental_onDecisionModelCallStart!(dummyEvent);
    await telemetry.experimental_onDecisionModelCallEnd!(dummyEvent);
    await telemetry.experimental_onDecideEnd!(dummyEvent);
    await telemetry.experimental_onExtractStart!(dummyEvent);
    await telemetry.experimental_onExtractionModelCallStart!(dummyEvent);
    await telemetry.experimental_onExtractionModelCallEnd!(dummyEvent);
    await telemetry.experimental_onExtractEnd!(dummyEvent);
    await telemetry.experimental_onBatchStart!(dummyEvent);
    await telemetry.experimental_onBatchEnd!(dummyEvent);
    await telemetry.experimental_onStreamTranscriptionStart!(dummyEvent);
    await telemetry.experimental_onStreamTranscriptionEnd!(dummyEvent);
    await telemetry.onEnd!(dummyEvent);
    await telemetry.onAbort!(dummyEvent);
    await telemetry.onError!(dummyEvent);

    expect(integration.onStart).toHaveBeenCalledOnce();
    expect(integration.onStepStart).toHaveBeenCalledOnce();
    expect(integration.onLanguageModelCallStart).toHaveBeenCalledOnce();
    expect(integration.onLanguageModelCallEnd).toHaveBeenCalledOnce();
    expect(integration.onToolExecutionStart).toHaveBeenCalledOnce();
    expect(integration.onToolExecutionEnd).toHaveBeenCalledOnce();
    expect(integration.onStepEnd).toHaveBeenCalledOnce();
    expect(integration.onObjectStepStart).toHaveBeenCalledOnce();
    expect(integration.onObjectStepEnd).toHaveBeenCalledOnce();
    expect(integration.onEmbedStart).toHaveBeenCalledOnce();
    expect(integration.onEmbedEnd).toHaveBeenCalledOnce();
    expect(integration.onRerankStart).toHaveBeenCalledOnce();
    expect(integration.onRerankEnd).toHaveBeenCalledOnce();
    expect(integration.experimental_onDecideStart).toHaveBeenCalledOnce();
    expect(
      integration.experimental_onDecisionModelCallStart,
    ).toHaveBeenCalledOnce();
    expect(
      integration.experimental_onDecisionModelCallEnd,
    ).toHaveBeenCalledOnce();
    expect(integration.experimental_onDecideEnd).toHaveBeenCalledOnce();
    expect(integration.experimental_onExtractStart).toHaveBeenCalledOnce();
    expect(
      integration.experimental_onExtractionModelCallStart,
    ).toHaveBeenCalledOnce();
    expect(
      integration.experimental_onExtractionModelCallEnd,
    ).toHaveBeenCalledOnce();
    expect(integration.experimental_onExtractEnd).toHaveBeenCalledOnce();
    expect(integration.experimental_onBatchStart).toHaveBeenCalledOnce();
    expect(integration.experimental_onBatchEnd).toHaveBeenCalledOnce();
    expect(
      integration.experimental_onStreamTranscriptionStart,
    ).toHaveBeenCalledOnce();
    expect(
      integration.experimental_onStreamTranscriptionEnd,
    ).toHaveBeenCalledOnce();
    expect(integration.onEnd).toHaveBeenCalledOnce();
    expect(integration.onAbort).toHaveBeenCalledOnce();
    expect(integration.onError).toHaveBeenCalledOnce();
  });

  it('handles an empty array of integrations', () => {
    const telemetry = createTelemetryDispatcher({
      telemetry: { integrations: [] },
    });

    expect(telemetry.onStart).toBeUndefined();
    expect(telemetry.onEnd).toBeUndefined();
  });

  describe('isEnabled filter', () => {
    it('does not invoke any integration callbacks when isEnabled is false', async () => {
      const integration: Telemetry = {
        onStart: vi.fn(),
        onStepStart: vi.fn(),
        onToolExecutionStart: vi.fn(),
        onToolExecutionEnd: vi.fn(),
        onStepEnd: vi.fn(),
        onObjectStepStart: vi.fn(),
        onObjectStepEnd: vi.fn(),
        onEmbedStart: vi.fn(),
        onEmbedEnd: vi.fn(),
        onRerankStart: vi.fn(),
        onRerankEnd: vi.fn(),
        experimental_onDecideStart: vi.fn(),
        experimental_onDecisionModelCallStart: vi.fn(),
        experimental_onDecisionModelCallEnd: vi.fn(),
        experimental_onDecideEnd: vi.fn(),
        experimental_onExtractStart: vi.fn(),
        experimental_onExtractionModelCallStart: vi.fn(),
        experimental_onExtractionModelCallEnd: vi.fn(),
        experimental_onExtractEnd: vi.fn(),
        experimental_onBatchStart: vi.fn(),
        experimental_onBatchEnd: vi.fn(),
        experimental_onStreamTranscriptionStart: vi.fn(),
        experimental_onStreamTranscriptionEnd: vi.fn(),
        onEnd: vi.fn(),
        onAbort: vi.fn(),
        onError: vi.fn(),
        executeLanguageModelCall: async ({ execute }) => execute(),
        executeTool: async ({ execute }) => execute(),
      };

      const telemetry = createTelemetryDispatcher({
        telemetry: { isEnabled: false, integrations: integration },
      });

      expect(telemetry.onStart).toBeUndefined();
      expect(telemetry.onStepStart).toBeUndefined();
      expect(telemetry.onToolExecutionStart).toBeUndefined();
      expect(telemetry.onToolExecutionEnd).toBeUndefined();
      expect(telemetry.onStepEnd).toBeUndefined();
      expect(telemetry.onObjectStepStart).toBeUndefined();
      expect(telemetry.onObjectStepEnd).toBeUndefined();
      expect(telemetry.onEmbedStart).toBeUndefined();
      expect(telemetry.onEmbedEnd).toBeUndefined();
      expect(telemetry.onRerankStart).toBeUndefined();
      expect(telemetry.onRerankEnd).toBeUndefined();
      expect(telemetry.experimental_onDecideStart).toBeUndefined();
      expect(telemetry.experimental_onDecisionModelCallStart).toBeUndefined();
      expect(telemetry.experimental_onDecisionModelCallEnd).toBeUndefined();
      expect(telemetry.experimental_onDecideEnd).toBeUndefined();
      expect(telemetry.experimental_onExtractStart).toBeUndefined();
      expect(telemetry.experimental_onExtractionModelCallStart).toBeUndefined();
      expect(telemetry.experimental_onExtractionModelCallEnd).toBeUndefined();
      expect(telemetry.experimental_onExtractEnd).toBeUndefined();
      expect(telemetry.experimental_onBatchStart).toBeUndefined();
      expect(telemetry.experimental_onBatchEnd).toBeUndefined();
      expect(telemetry.experimental_onStreamTranscriptionStart).toBeUndefined();
      expect(telemetry.experimental_onStreamTranscriptionEnd).toBeUndefined();
      expect(telemetry.onEnd).toBeUndefined();
      expect(telemetry.onAbort).toBeUndefined();
      expect(telemetry.onError).toBeUndefined();
      expect(telemetry.executeLanguageModelCall).toBeUndefined();
      expect(telemetry.executeTool).toBeUndefined();
    });

    it('ignores globally registered integrations when isEnabled is false', () => {
      registerTelemetry({
        onStart: vi.fn(),
        executeLanguageModelCall: async ({ execute }) => execute(),
        executeTool: async ({ execute }) => execute(),
      });

      const telemetry = createTelemetryDispatcher({
        telemetry: { isEnabled: false },
      });

      expect(telemetry.onStart).toBeUndefined();
      expect(telemetry.executeLanguageModelCall).toBeUndefined();
      expect(telemetry.executeTool).toBeUndefined();
    });

    it('invokes integrations when isEnabled is true', async () => {
      const onStart = vi.fn();
      const telemetry = createTelemetryDispatcher({
        telemetry: { isEnabled: true, integrations: { onStart } },
      });

      await telemetry.onStart!(dummyEvent);

      expect(onStart).toHaveBeenCalledWith(augmentedDummyEvent);
    });

    it('invokes integrations when isEnabled is undefined (default enabled)', async () => {
      const onStart = vi.fn();
      const telemetry = createTelemetryDispatcher({
        telemetry: { integrations: { onStart } },
      });

      await telemetry.onStart!(dummyEvent);

      expect(onStart).toHaveBeenCalledWith(augmentedDummyEvent);
    });

    it('does not augment events with isEnabled', async () => {
      const onStart = vi.fn();
      const telemetry = createTelemetryDispatcher({
        telemetry: { isEnabled: true, integrations: { onStart } },
      });

      await telemetry.onStart!(dummyEvent);

      const receivedEvent = onStart.mock.calls[0][0];
      expect(receivedEvent).not.toHaveProperty('isEnabled');
    });
  });

  describe('global vs local integration resolution', () => {
    it('uses globally registered integrations when no local integrations are provided', async () => {
      const onStart = vi.fn();
      registerTelemetry({ onStart });

      const telemetry = createTelemetryDispatcher({});
      await telemetry.onStart!(dummyEvent);

      expect(onStart).toHaveBeenCalledWith(augmentedDummyEvent);
    });

    it('uses only local integrations when provided, ignoring global', async () => {
      const globalOnStart = vi.fn();
      const localOnStart = vi.fn();

      registerTelemetry({ onStart: globalOnStart });

      const telemetry = createTelemetryDispatcher({
        telemetry: { integrations: { onStart: localOnStart } },
      });
      await telemetry.onStart!(dummyEvent);

      expect(globalOnStart).not.toHaveBeenCalled();
      expect(localOnStart).toHaveBeenCalledWith(augmentedDummyEvent);
    });

    it('uses only local integration array when provided, ignoring global', async () => {
      const globalOnStart = vi.fn();
      const localOnStart1 = vi.fn();
      const localOnStart2 = vi.fn();

      registerTelemetry({ onStart: globalOnStart });

      const telemetry = createTelemetryDispatcher({
        telemetry: {
          integrations: [
            { onStart: localOnStart1 },
            { onStart: localOnStart2 },
          ],
        },
      });
      await telemetry.onStart!(dummyEvent);

      expect(globalOnStart).not.toHaveBeenCalled();
      expect(localOnStart1).toHaveBeenCalledWith(augmentedDummyEvent);
      expect(localOnStart2).toHaveBeenCalledWith(augmentedDummyEvent);
    });

    it('global integrations still work for calls without local integrations', async () => {
      const globalOnStart = vi.fn();
      const localOnStart = vi.fn();

      registerTelemetry({ onStart: globalOnStart });

      const withLocal = createTelemetryDispatcher({
        telemetry: { integrations: { onStart: localOnStart } },
      });
      const withoutLocal = createTelemetryDispatcher({});

      await withLocal.onStart!(dummyEvent);
      await withoutLocal.onStart!(dummyEvent);

      expect(localOnStart).toHaveBeenCalledOnce();
      expect(globalOnStart).toHaveBeenCalledOnce();
    });

    it('auto-binds class-based global integrations', async () => {
      class ClassGlobalIntegration implements Telemetry {
        calls = 0;

        onStart() {
          this.calls += 1;
        }
      }

      const integration = new ClassGlobalIntegration();
      registerTelemetry(integration);

      const telemetry = createTelemetryDispatcher({});
      await telemetry.onStart!(dummyEvent);

      expect(integration.calls).toBe(1);
    });
  });

  describe('class-based integrations', () => {
    it('preserves this context for local integrations', async () => {
      class MyIntegration implements Telemetry {
        value = '';

        async onStart() {
          this.value = 'called';
        }
      }

      const instance = new MyIntegration();
      const telemetry = createTelemetryDispatcher({
        telemetry: { integrations: instance },
      });

      await telemetry.onStart!(dummyEvent);

      expect(instance.value).toBe('called');
    });

    it('preserves this context across multiple methods', async () => {
      class DevToolsTelemetry implements Telemetry {
        calls: string[] = [];

        async onStart() {
          this.calls.push('start');
        }

        async onEnd() {
          this.calls.push('end');
        }
      }

      const instance = new DevToolsTelemetry();
      const telemetry = createTelemetryDispatcher({
        telemetry: { integrations: [instance] },
      });

      await telemetry.onStart!(dummyEvent);
      await telemetry.onEnd!(dummyEvent);

      expect(instance.calls).toEqual(['start', 'end']);
    });
  });

  describe('executeLanguageModelCall', () => {
    it.each([1, 2])(
      'preserves stream replacements through %s redacted integrations',
      async integrationCount => {
        const original = {
          stream: new ReadableStream<string>({
            start(controller) {
              controller.enqueue('hello');
              controller.close();
            },
          }),
          request: {
            body: withTelemetryRedaction(
              { credential: 'test-token' },
              body => ({ ...body, credential: '[redacted]' }),
            ),
          },
        };
        const observed: unknown[] = [];
        const integration: Telemetry = {
          executeLanguageModelCall: async ({ execute }) => {
            const result = await execute();
            observed.push(result);
            if (
              result != null &&
              typeof result === 'object' &&
              'stream' in result &&
              result.stream instanceof ReadableStream
            ) {
              result.stream = result.stream.pipeThrough(
                new TransformStream<string, string>({
                  transform(chunk, controller) {
                    controller.enqueue(`${chunk}!`);
                  },
                }),
              );
            }
            return result;
          },
        };
        const dispatcher = createTelemetryDispatcher({
          telemetry: {
            integrations: Array.from(
              { length: integrationCount },
              () => integration,
            ),
          },
        });

        const result = await dispatcher.executeLanguageModelCall!({
          callId: 'call-1',
          execute: async () => original,
        });

        expect(result).toBe(original);
        expect(result.request.body.credential).toBe('test-token');
        expect(observed).toHaveLength(integrationCount);
        for (const value of observed) {
          expect(value).toMatchObject({
            request: { body: { credential: '[redacted]' } },
          });
        }
        const reader = result.stream.getReader();
        expect(await reader.read()).toEqual({
          value: `hello${'!'.repeat(integrationCount)}`,
          done: false,
        });
        expect(await reader.read()).toEqual({ value: undefined, done: true });
      },
    );

    it('redacts provider error metadata for nested integrations and preserves the application error', async () => {
      const error = Object.assign(new Error('provider failed'), {
        requestBodyValues: withTelemetryRedaction(
          { credential: 'test-token' },
          body => ({ ...body, credential: '[redacted]' }),
        ),
      });
      const observed: unknown[] = [];
      const integration: Telemetry = {
        executeLanguageModelCall: async ({ execute }) => {
          try {
            return await execute();
          } catch (error) {
            observed.push(error);
            throw error;
          }
        },
      };
      const dispatcher = createTelemetryDispatcher({
        telemetry: { integrations: [integration, integration] },
      });

      await expect(
        dispatcher.executeLanguageModelCall!({
          callId: 'call-1',
          execute: async () => {
            throw error;
          },
        }),
      ).rejects.toBe(error);
      expect(observed).toHaveLength(2);
      for (const observedError of observed) {
        expect(observedError).toBeInstanceOf(Error);
        expect(observedError).toMatchObject({
          message: 'provider failed',
          requestBodyValues: { credential: '[redacted]' },
        });
      }
      expect(error.requestBodyValues.credential).toBe('test-token');
    });

    it('passes through when no integrations implement executeLanguageModelCall', async () => {
      const telemetry = createTelemetryDispatcher({
        telemetry: { integrations: { onStart: vi.fn() } },
      });

      await expect(
        telemetry.executeLanguageModelCall!({
          callId: 'call-1',
          execute: async () => 'result',
        }),
      ).resolves.toBe('result');
    });

    it('wraps execute with a single integration', async () => {
      const execute = vi.fn().mockResolvedValue('result');
      let wrapperCalls = 0;
      let version: string | undefined;
      const wrapper: Telemetry['executeLanguageModelCall'] = async ({
        execute,
        aiVersion,
      }) => {
        wrapperCalls += 1;
        version = aiVersion;
        return `wrapped:${await execute()}` as any;
      };

      const telemetry = createTelemetryDispatcher({
        telemetry: { integrations: { executeLanguageModelCall: wrapper } },
      });

      await expect(
        telemetry.executeLanguageModelCall!({
          callId: 'call-1',
          execute,
        }),
      ).resolves.toBe('wrapped:result');

      expect(wrapperCalls).toBe(1);
      expect(version).toBe(VERSION);
      expect(execute).toHaveBeenCalledOnce();
    });

    it('auto-binds class-based executeLanguageModelCall integrations', async () => {
      class ExecuteLanguageModelCallIntegration implements Telemetry {
        calls = 0;

        async executeLanguageModelCall<T>({
          execute,
        }: {
          execute: () => PromiseLike<T>;
        }) {
          this.calls += 1;
          return execute();
        }
      }

      const integration = new ExecuteLanguageModelCallIntegration();
      const telemetry = createTelemetryDispatcher({
        telemetry: { integrations: integration },
      });

      await telemetry.executeLanguageModelCall!({
        callId: 'call-1',
        execute: async () => 'done',
      });

      expect(integration.calls).toBe(1);
    });
  });

  describe('executeTool', () => {
    it('passes through when no integrations implement executeTool', async () => {
      const telemetry = createTelemetryDispatcher({
        telemetry: { integrations: { onStart: vi.fn() } },
      });

      await expect(
        telemetry.executeTool!({
          callId: 'call-1',
          toolCallId: 'tool-1',
          execute: async () => 'result',
        }),
      ).resolves.toBe('result');
    });

    it('wraps execute with a single integration', async () => {
      const execute = vi.fn().mockResolvedValue('result');
      let wrapperCalls = 0;
      let version: string | undefined;
      const wrapper: Telemetry['executeTool'] = async ({
        execute,
        aiVersion,
      }) => {
        wrapperCalls += 1;
        version = aiVersion;
        return `wrapped:${await execute()}` as any;
      };

      const telemetry = createTelemetryDispatcher({
        telemetry: { integrations: { executeTool: wrapper } },
      });

      await expect(
        telemetry.executeTool!({
          callId: 'call-1',
          toolCallId: 'tool-1',
          execute,
        }),
      ).resolves.toBe('wrapped:result');

      expect(wrapperCalls).toBe(1);
      expect(version).toBe(VERSION);
      expect(execute).toHaveBeenCalledOnce();
    });

    it('uses only local executeTool when provided, ignoring global', async () => {
      const callOrder: string[] = [];

      registerTelemetry({
        executeTool: async ({ execute }) => {
          callOrder.push('global-before');
          const result = await execute();
          callOrder.push('global-after');
          return result;
        },
      });

      const telemetry = createTelemetryDispatcher({
        telemetry: {
          integrations: {
            executeTool: async ({ execute }) => {
              callOrder.push('local-before');
              const result = await execute();
              callOrder.push('local-after');
              return result;
            },
          },
        },
      });

      const result = await telemetry.executeTool!({
        callId: 'call-1',
        toolCallId: 'tool-1',
        execute: async () => {
          callOrder.push('execute');
          return 'done';
        },
      });

      expect(result).toBe('done');
      expect(callOrder).toEqual(['local-before', 'execute', 'local-after']);
    });

    it('uses global executeTool when no local integrations are provided', async () => {
      const callOrder: string[] = [];

      registerTelemetry({
        executeTool: async ({ execute }) => {
          callOrder.push('global-before');
          const result = await execute();
          callOrder.push('global-after');
          return result;
        },
      });

      const telemetry = createTelemetryDispatcher({});

      const result = await telemetry.executeTool!({
        callId: 'call-1',
        toolCallId: 'tool-1',
        execute: async () => {
          callOrder.push('execute');
          return 'done';
        },
      });

      expect(result).toBe('done');
      expect(callOrder).toEqual(['global-before', 'execute', 'global-after']);
    });

    it('auto-binds class-based executeTool integrations', async () => {
      class ExecuteToolIntegration implements Telemetry {
        calls = 0;

        async executeTool<T>({ execute }: { execute: () => PromiseLike<T> }) {
          this.calls += 1;
          return execute();
        }
      }

      const integration = new ExecuteToolIntegration();
      const telemetry = createTelemetryDispatcher({
        telemetry: { integrations: integration },
      });

      await telemetry.executeTool!({
        callId: 'call-1',
        toolCallId: 'tool-1',
        execute: async () => 'done',
      });

      expect(integration.calls).toBe(1);
    });
  });
});

describe('recordInputs / recordOutputs filtering', () => {
  const promptEvent = {
    callId: 'call-1',
    operationId: 'ai.generateText',
    instructions: 'secret instructions',
    messages: [{ role: 'user', content: 'secret prompt' }],
    modelId: 'model-1',
  } as any;

  it('strips input content from events sent to integrations when recordInputs is false', async () => {
    const integration: Telemetry = { onStart: vi.fn() };
    const telemetry = createTelemetryDispatcher({
      telemetry: { integrations: integration, recordInputs: false },
    });

    await telemetry.onStart!(promptEvent);

    const delivered = vi.mocked(integration.onStart!).mock.calls[0][0] as any;
    expect(delivered.instructions).toBeUndefined();
    expect(delivered.messages).toEqual([]);
    expect(delivered.modelId).toBe('model-1');
    expect(delivered.recordInputs).toBe(false);
  });

  it('strips extraction fields and the reference date when recordInputs is false', async () => {
    const integration: Telemetry = { experimental_onExtractStart: vi.fn() };
    const telemetry = createTelemetryDispatcher({
      telemetry: { integrations: integration, recordInputs: false },
    });

    await telemetry.experimental_onExtractStart!({
      callId: 'call-1',
      operationId: 'ai.extract',
      state: 'secret invoice',
      fields: { total: { type: 'number', instructions: 'secret field' } },
      referenceDate: '2026-11-18',
    } as any);

    const delivered = vi.mocked(integration.experimental_onExtractStart!).mock
      .calls[0][0] as any;
    expect(delivered.state).toBe('');
    expect(delivered.fields).toEqual({});
    expect(delivered.referenceDate).toBeUndefined();
  });

  it('redacts download urls from errors sent to integrations', async () => {
    const integration: Telemetry = { onError: vi.fn() };
    const telemetry = createTelemetryDispatcher({
      telemetry: { integrations: integration },
    });
    const error = new DownloadError({
      url: 'https://files.example.com/invoice.pdf?X-Amz-Signature=secret',
      statusCode: 413,
      statusText: 'Payload Too Large',
    });

    await telemetry.onError!({ callId: 'call-1', error });

    const delivered = vi.mocked(integration.onError!).mock.calls[0][0] as any;
    expect(DownloadError.isInstance(delivered.error)).toBe(true);
    expect(delivered.error.url).toBe('[redacted]');
    expect(delivered.error.statusCode).toBe(413);
    expect(JSON.stringify(delivered.error)).not.toContain('secret');
    expect(delivered.error.message).not.toContain('secret');
    expect(delivered.error.stack).not.toContain('secret');
    expect(error.url).toContain('secret');
  });

  it('strips output content when recordOutputs is false', async () => {
    const integration: Telemetry = { onEnd: vi.fn() };
    const telemetry = createTelemetryDispatcher({
      telemetry: { integrations: integration, recordOutputs: false },
    });

    await telemetry.onEnd!({
      callId: 'call-1',
      operationId: 'ai.generateText',
      content: [{ type: 'text', text: 'secret reply' }],
      text: 'secret reply',
      responseMessages: [{ role: 'assistant', content: 'secret reply' }],
      usage: { inputTokens: 1, outputTokens: 1 },
    } as any);

    const delivered = vi.mocked(integration.onEnd!).mock.calls[0][0] as any;
    expect(delivered.content).toEqual([]);
    expect(delivered.text).toBe('');
    expect(delivered.responseMessages).toEqual([]);
    expect(delivered.usage).toEqual({ inputTokens: 1, outputTokens: 1 });
  });

  it('keeps content when the flags are not set', async () => {
    const integration: Telemetry = { onStart: vi.fn() };
    const telemetry = createTelemetryDispatcher({
      telemetry: { integrations: integration },
    });

    await telemetry.onStart!(promptEvent);

    const delivered = vi.mocked(integration.onStart!).mock.calls[0][0] as any;
    expect(delivered.instructions).toBe('secret instructions');
    expect(delivered.messages).toEqual([
      { role: 'user', content: 'secret prompt' },
    ]);
  });

  it('does not mutate the original event object', async () => {
    const integration: Telemetry = { onStart: vi.fn() };
    const telemetry = createTelemetryDispatcher({
      telemetry: { integrations: integration, recordInputs: false },
    });
    const original = {
      ...promptEvent,
      toolCall: { toolName: 'search', input: { q: 'secret' } },
    };

    await telemetry.onStart!(original);

    expect(original.instructions).toBe('secret instructions');
    expect(original.toolCall.input).toEqual({ q: 'secret' });
    const delivered = vi.mocked(integration.onStart!).mock.calls[0][0] as any;
    expect(delivered.toolCall.input).toBeUndefined();
    expect(delivered.toolCall.toolName).toBe('search');
  });

  it('treats text as input for speech and as output elsewhere', async () => {
    const speechIntegration: Telemetry = { onStart: vi.fn() };
    const speechTelemetry = createTelemetryDispatcher({
      telemetry: { integrations: speechIntegration, recordInputs: false },
    });
    await speechTelemetry.onStart!({
      callId: 'call-1',
      operationId: 'ai.generateSpeech',
      text: 'secret narration',
    } as any);
    expect(
      (vi.mocked(speechIntegration.onStart!).mock.calls[0][0] as any).text,
    ).toBe('');

    const textIntegration: Telemetry = { onEnd: vi.fn() };
    const textTelemetry = createTelemetryDispatcher({
      telemetry: { integrations: textIntegration, recordInputs: false },
    });
    await textTelemetry.onEnd!({
      callId: 'call-1',
      operationId: 'ai.generateText',
      text: 'generated reply',
    } as any);
    expect(
      (vi.mocked(textIntegration.onEnd!).mock.calls[0][0] as any).text,
    ).toBe('generated reply');
  });
});

describe('credential redaction', () => {
  it('applies provider-owned views throughout SDK metadata without mutating originals', () => {
    const rawBody = Object.freeze<{ credential: string; model: string }>({
      credential: 'test-secret',
      model: 'test',
    });
    const body = withTelemetryRedaction(rawBody, value => ({
      ...value,
      credential: '[redacted]',
    }));
    const definition = { type: 'provider', id: 'test.remote', args: body };
    const metadata = { body };
    const step = { request: metadata, response: metadata };
    const original = {
      tools: { remote: definition },
      stepTools: [definition],
      request: metadata,
      response: [metadata, { body: { tools: [definition] } }],
      steps: [step],
      finalStep: step,
      error: {
        cause: {
          errors: [{ requestBodyValues: body }],
          lastError: { requestBodyValues: body },
        },
      },
    };
    const before = structuredClone(original);
    const redacted = redactTelemetryCredentials(original);
    expect(JSON.stringify(redacted)).toBe(
      JSON.stringify(before).replaceAll('test-secret', '[redacted]'),
    );
    expect(original).toEqual(before);
  });

  it('omits an annotated value if its redactor throws', () => {
    const args = withTelemetryRedaction({ credential: 'test-secret' }, () => {
      throw new Error('broken redactor');
    });
    expect(redactTelemetryCredentials({ args })).toEqual({ args: undefined });
    expect(args.credential).toBe('test-secret');
  });
});
