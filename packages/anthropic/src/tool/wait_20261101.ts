import {
  createProviderDefinedToolFactory,
  EXPERIMENTAL_ASYNC_TOOL_EXECUTION,
  type AsyncToolExecutionProtocol,
  lazySchema,
  zodSchema,
  type InferSchema,
  type ProviderDefinedTool,
} from '@ai-sdk/provider-utils';
import { z } from 'zod/v4';

export const wait_20261101ArgsSchema = lazySchema(() =>
  zodSchema(
    z.object({
      maxWaitSeconds: z.number().int().min(1).max(86400).optional(),
    }),
  ),
);

type WaitInput = { timeout_seconds?: number };

const createWait = createProviderDefinedToolFactory<
  WaitInput,
  InferSchema<typeof wait_20261101ArgsSchema>
>({
  id: 'anthropic.wait_20261101',
  inputSchema: lazySchema(() =>
    zodSchema(
      z.object({ timeout_seconds: z.number().nonnegative().optional() }),
    ),
  ),
});

export function wait_20261101(
  options: InferSchema<typeof wait_20261101ArgsSchema> = {},
): ProviderDefinedTool<WaitInput, string, {}> {
  const protocol: AsyncToolExecutionProtocol<WaitInput> = {
    getRunningResult({
      toolCallId,
      toolName,
      providerOptions,
      providerMetadata,
    }) {
      const caller = providerMetadata?.anthropic?.caller;
      if (
        providerOptions?.anthropic?.async !== true ||
        (caller != null &&
          typeof caller === 'object' &&
          'type' in caller &&
          caller.type !== 'direct')
      ) {
        return;
      }
      return {
        text: `${toolName} (${toolCallId}) is still running.`,
        providerOptions: { anthropic: { status: 'running' } },
      };
    },
    getWaitTimeoutMs({ timeout_seconds }) {
      const limit = Math.min(
        timeout_seconds ?? Infinity,
        options.maxWaitSeconds ?? Infinity,
      );
      return Number.isFinite(limit) ? limit * 1000 : undefined;
    },
    getWaitResult({ hasResults, hasRunningCalls, elapsedMs }) {
      if (hasResults) return 'A result arrived.';
      if (!hasRunningCalls) return 'No call is running.';
      return `No news. The wait ended after ${Math.floor(elapsedMs / 1000)} seconds.`;
    },
    canSendResults: reason => reason !== 'pause_turn',
  };
  return Object.assign(createWait<string>(options), {
    [EXPERIMENTAL_ASYNC_TOOL_EXECUTION]: protocol,
  });
}
