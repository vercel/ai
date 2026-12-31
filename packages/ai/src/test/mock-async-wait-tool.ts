import {
  EXPERIMENTAL_ASYNC_TOOL_EXECUTION,
  type AsyncToolExecutionProtocol,
} from '@ai-sdk/provider-utils';
import { z } from 'zod/v4';

export const mockAsyncWaitTool = {
  type: 'provider',
  id: 'test.wait',
  args: {},
  isProviderExecuted: false,
  inputSchema: z.object({}),
  [EXPERIMENTAL_ASYNC_TOOL_EXECUTION]: {
    getRunningResult: ({ toolName }) =>
      toolName === 'build'
        ? {
            text: 'running',
            providerOptions: {},
          }
        : undefined,
    getWaitTimeoutMs: () => undefined,
    getWaitResult: ({ hasResults }) => (hasResults ? 'ready' : 'waiting'),
    canSendResults: () => true,
  } satisfies AsyncToolExecutionProtocol,
} as const;
