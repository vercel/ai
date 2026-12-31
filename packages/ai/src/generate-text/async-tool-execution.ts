import {
  EXPERIMENTAL_ASYNC_TOOL_EXECUTION,
  type AsyncToolExecutionProtocol,
  type ProviderDefinedTool,
  type Tool,
  type ToolResultPart,
  type ToolSet,
} from '@ai-sdk/provider-utils';
import { getOwn } from '../util/get-own';
import type { executeToolCall } from './execute-tool-call';
import type { SteeringRun } from './steering';
import type { TypedToolCall } from './tool-call';

type Execution<TOOLS extends ToolSet> = ReturnType<
  typeof executeToolCall<TOOLS>
>;

type WaitTool = ProviderDefinedTool & {
  [EXPERIMENTAL_ASYNC_TOOL_EXECUTION]?: AsyncToolExecutionProtocol;
};

export function getAsyncToolExecutionProtocol(tool: Tool) {
  if (tool.type === 'provider' && !tool.isProviderExecuted) {
    return (tool as WaitTool)[EXPERIMENTAL_ASYNC_TOOL_EXECUTION];
  }
}

function findWaitTool(tools: ToolSet) {
  for (const [name, tool] of Object.entries(tools)) {
    const protocol = getAsyncToolExecutionProtocol(tool);
    if (protocol) return { name, tool, protocol };
  }
}

/** One queue per generation. Only results from previous steps can be delivered. */
export class AsyncToolExecution<TOOLS extends ToolSet> {
  private pending = 0;
  // Historical results require both the custom tool and wait declarations.
  historyTools?: ToolSet;
  private protocol?: AsyncToolExecutionProtocol;
  private readonly ready: Array<NonNullable<Awaited<Execution<TOOLS>>>> = [];
  private readonly controller = new AbortController();
  private wake?: () => void;
  private active = 0;
  private readonly waiting: Array<() => void> = [];

  constructor(private readonly steering?: SteeringRun) {}

  get signal() {
    return this.controller.signal;
  }

  stop() {
    this.controller.abort();
    this.wake?.();
  }

  // The per-step workers return after submitting a background call. Keep its
  // slot until execution settles, including across subsequent model steps.
  async runWithSlot(
    limit: number,
    execute: () => Execution<TOOLS>,
    abortSignal?: AbortSignal,
  ) {
    if (this.active < limit) {
      this.active++;
    } else {
      const signal = abortSignal
        ? AbortSignal.any([this.signal, abortSignal])
        : this.signal;
      signal.throwIfAborted();
      await new Promise<void>((resolve, reject) => {
        const acquire = () => {
          signal.removeEventListener('abort', cancel);
          resolve();
        };
        const cancel = () => {
          this.waiting.splice(this.waiting.indexOf(acquire), 1);
          reject(signal.reason);
        };
        this.waiting.push(acquire);
        signal.addEventListener('abort', cancel, { once: true });
      });
    }

    try {
      this.signal.throwIfAborted();
      abortSignal?.throwIfAborted();
      return await execute();
    } catch (error) {
      // Abort before handing off the slot: the caller sees the rejection later.
      this.controller.abort(error);
      throw error;
    } finally {
      // Hand the slot directly to the oldest queued call.
      const next = this.waiting.shift();
      if (next) next();
      else this.active--;
    }
  }

  async start(execution: Execution<TOOLS>) {
    this.pending++;
    try {
      const result = await execution;
      if (result != null) this.ready.push(result);
    } catch (error) {
      // Context validation and other failures outside the tool fail the run.
      this.controller.abort(error);
    } finally {
      this.pending--;
      this.wake?.();
    }
  }

  async prepareStep({
    tools,
    toolCalls,
    allToolCalls,
    abortSignal,
    rawFinishReason,
    lastStep,
  }: {
    tools: TOOLS;
    toolCalls: TypedToolCall<TOOLS>[];
    allToolCalls: TypedToolCall<TOOLS>[];
    abortSignal?: AbortSignal;
    rawFinishReason?: string;
    lastStep?: boolean;
  }) {
    const running: ToolResultPart[] = [];
    const waitTool = findWaitTool(tools);
    // A later step can disable tools. Keep the protocol for delivering
    // existing results, but only an active wait tool may start new work.
    if (waitTool) this.protocol = waitTool.protocol;
    if (!this.protocol) return { tools, running, late: [] };
    const startedAt = Date.now();
    const canSend = this.protocol.canSendResults(rawFinishReason);

    // The queue cannot outlive the run. At a step limit, approval or
    // client-side call, collect earlier results and run new calls inline.
    const pausing =
      lastStep ||
      !waitTool ||
      allToolCalls.some(
        call =>
          !call.providerExecuted &&
          !call.invalid &&
          (!toolCalls.includes(call) ||
            (call.toolName !== waitTool.name &&
              !getOwn(tools, call.toolName)?.execute)),
      );
    if (pausing && canSend) {
      while (this.pending > 0) {
        await this.waitForResult(Infinity, abortSignal, false);
      }
    }

    // Never hold up another call's first result. An empty turn also waits,
    // but without adding a synthetic wait call to the conversation.
    if (
      waitTool &&
      canSend &&
      this.pending > 0 &&
      this.ready.length === 0 &&
      allToolCalls.every(call => call.toolName === waitTool.name) &&
      allToolCalls.length === toolCalls.length
    ) {
      const timeout = Math.min(
        ...toolCalls.map(
          call => waitTool.protocol.getWaitTimeoutMs(call.input) ?? Infinity,
        ),
      );
      await this.waitForResult(timeout, abortSignal);
    }

    this.signal.throwIfAborted();
    const late = canSend ? this.ready.splice(0) : [];
    if (!waitTool) return { tools, running, late };

    const { name: waitName, tool: wait, protocol } = waitTool;
    for (const call of pausing ? [] : toolCalls) {
      const tool = getOwn(tools, call.toolName);
      if (tool == null || tool.type === 'provider' || tool.execute == null)
        continue;
      const result = protocol.getRunningResult({
        toolName: call.toolName,
        toolCallId: call.toolCallId,
        providerOptions: tool.providerOptions,
        providerMetadata: call.providerMetadata,
      });
      if (result != null) {
        this.historyTools ??= { [waitName]: wait };
        this.historyTools[call.toolName] = tool;
        running.push({
          type: 'tool-result',
          toolCallId: call.toolCallId,
          toolName: call.toolName,
          output: { type: 'text', value: result.text },
          providerOptions: result.providerOptions,
        });
      }
    }

    if (!toolCalls.some(call => call.toolName === waitName))
      return { tools, running, late };

    const answer = protocol.getWaitResult({
      hasResults: late.length > 0,
      hasRunningCalls: this.pending > 0 || running.length > 0,
      elapsedMs: Date.now() - startedAt,
    });
    return {
      waitName,
      tools: { ...tools, [waitName]: { ...wait, execute: () => answer } },
      running,
      late,
    };
  }

  private async waitForResult(
    timeout: number,
    abortSignal?: AbortSignal,
    allowSteering = true,
  ) {
    this.signal.throwIfAborted();
    abortSignal?.throwIfAborted();
    if (allowSteering && this.steering?.hasPendingMessages()) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let unsubscribe: (() => void) | undefined;
    try {
      await new Promise<void>(resolve => {
        this.wake = () => resolve();
        if (Number.isFinite(timeout)) timer = setTimeout(resolve, timeout);
        abortSignal?.addEventListener('abort', this.wake, { once: true });
        if (allowSteering) unsubscribe = this.steering?.watchMessage(resolve);
      });
      abortSignal?.throwIfAborted();
    } finally {
      if (this.wake) abortSignal?.removeEventListener('abort', this.wake);
      this.wake = undefined;
      clearTimeout(timer);
      unsubscribe?.();
    }
  }
}
