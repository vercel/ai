import type {
  ProviderDefinedTool,
  ToolResultPart,
  ToolSet,
} from '@ai-sdk/provider-utils';
import { getOwn } from '../util/get-own';
import type { executeToolCall } from './execute-tool-call';
import type { SteeringRun } from './steering';
import type { TypedToolCall } from './tool-call';

type Execution<TOOLS extends ToolSet> = ReturnType<
  typeof executeToolCall<TOOLS>
>;

function findWaitTool(tools: ToolSet) {
  for (const [name, tool] of Object.entries(tools)) {
    if (
      tool.type === 'provider' &&
      !tool.isProviderExecuted &&
      tool.asyncToolExecution
    ) {
      // The wait call has already been validated against this tool's input schema.
      const protocol: NonNullable<ProviderDefinedTool['asyncToolExecution']> =
        tool.asyncToolExecution;
      return { name, tool, protocol };
    }
  }
}

/** One queue per generation. Only results from previous steps can be delivered. */
export class AsyncToolExecution<TOOLS extends ToolSet> {
  private readonly pending = new Set<Execution<TOOLS>>();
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
      await new Promise<void>(resolve => this.waiting.push(resolve));
    }

    try {
      this.signal.throwIfAborted();
      abortSignal?.throwIfAborted();
      return await execute();
    } finally {
      // Hand the slot directly to the oldest queued call.
      const next = this.waiting.shift();
      if (next) next();
      else this.active--;
    }
  }

  start(execution: Execution<TOOLS>) {
    this.pending.add(execution);
    execution
      .then(result => {
        this.pending.delete(execution);
        if (result != null) this.ready.push(result);
        this.wake?.();
      })
      .catch(error => {
        // Errors outside the tool (e.g. a lifecycle callback) fail the run.
        this.controller.abort(error);
        this.wake?.();
      });
  }

  async prepareStep({
    tools,
    toolCalls,
    allToolCalls,
    abortSignal,
    rawFinishReason,
  }: {
    tools: TOOLS;
    toolCalls: TypedToolCall<TOOLS>[];
    allToolCalls: TypedToolCall<TOOLS>[];
    abortSignal?: AbortSignal;
    rawFinishReason?: string;
  }) {
    const running: ToolResultPart[] = [];
    const waitTool = findWaitTool(tools);
    if (!waitTool) return { tools, running, late: [] };
    const { name: waitName, tool: wait, protocol } = waitTool;
    const startedAt = Date.now();
    const canSend = protocol.canSendResults(rawFinishReason);

    // Never hold up another call's first result. An empty turn also waits,
    // but without adding a synthetic wait call to the conversation.
    if (
      canSend &&
      this.pending.size > 0 &&
      this.ready.length === 0 &&
      allToolCalls.every(call => call.toolName === waitName) &&
      allToolCalls.length === toolCalls.length
    ) {
      const timeout = Math.min(
        ...toolCalls.map(
          call => protocol.getWaitTimeoutMs(call.input) ?? Infinity,
        ),
      );
      await this.waitForResult(timeout, abortSignal);
    }

    this.signal.throwIfAborted();
    const late = canSend ? this.ready.splice(0) : [];
    for (const call of toolCalls) {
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
      hasRunningCalls: this.pending.size > 0 || running.length > 0,
      elapsedMs: Date.now() - startedAt,
    });
    return {
      waitName,
      tools: { ...tools, [waitName]: { ...wait, execute: () => answer } },
      running,
      late,
    };
  }

  private async waitForResult(timeout: number, abortSignal?: AbortSignal) {
    abortSignal?.throwIfAborted();
    if (this.steering?.hasPendingMessages()) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let unsubscribe: (() => void) | undefined;
    try {
      await new Promise<void>(resolve => {
        this.wake = () => resolve();
        if (Number.isFinite(timeout)) timer = setTimeout(resolve, timeout);
        abortSignal?.addEventListener('abort', this.wake, { once: true });
        unsubscribe = this.steering?.watchMessage(resolve);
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
