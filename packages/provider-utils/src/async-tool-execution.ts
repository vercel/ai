import type { ProviderOptions } from './types/provider-options';

/** Opt-in capability for wait tools, kept off the public tool types. */
export const ASYNC_TOOL_EXECUTION = Symbol.for(
  'vercel.ai.tool.asyncToolExecution',
);

/** Protocol supplied by a wait tool for running client tools across steps. */
export type AsyncToolExecutionProtocol<INPUT = unknown> = {
  getRunningResult(options: {
    toolCallId: string;
    toolName: string;
    providerOptions?: ProviderOptions;
    providerMetadata?: ProviderOptions;
  }): { text: string; providerOptions: ProviderOptions } | undefined;
  getWaitTimeoutMs(input: INPUT): number | undefined;
  getWaitResult(options: {
    hasResults: boolean;
    hasRunningCalls: boolean;
    elapsedMs: number;
  }): string;
  canSendResults(rawFinishReason: string | undefined): boolean;
};
