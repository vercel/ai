import type { BridgeTurn } from '@ai-sdk/harness/bridge';
import type { CodexStepTracker } from './codex-step-tracker';
import type { CodexEvent, CodexItem } from './create-emit-stream-event';
import type { CodexAppServerNotification } from './codex-app-server-client';

type UsageBreakdown = {
  inputTokens: number;
  cachedInputTokens: number;
  cacheWriteInputTokens: number;
  outputTokens: number;
};

export type AppServerTurnResult = {
  status: string;
  error?: string;
};

export type AppServerBackgroundCompletion =
  | {
      kind: 'command_execution';
      itemId: string;
      command: string;
      exitCode: number | undefined;
      status: 'in_progress' | 'completed' | 'failed';
    }
  | {
      kind: 'subagent';
      threadId: string;
      status: string;
    };

const TERMINAL_COLLAB_AGENT_STATUSES = new Set([
  'completed',
  'errored',
  'interrupted',
  'shutdown',
  'notFound',
]);

/*
 * `subAgentActivity` kinds (openai/codex `SubAgentActivityKind`). Codex reports
 * a successful sub-agent only through an activity item on the initiating
 * thread; a failed one is reported by the sub-agent thread's own failed
 * `turn/completed`, so both signals feed the same tracking.
 */
const TERMINAL_SUBAGENT_ACTIVITY_KINDS = new Set(['completed', 'interrupted']);
const SUBAGENT_SPAWN_TOOLS = new Set([
  'spawnAgent',
  'resumeAgent',
  'sendInput',
  'followupTask',
]);

type NativeToolName = 'apply_patch' | 'view_image';

type NativeToolCall = {
  name: NativeToolName;
  resultEmitted: boolean;
  successConfirmed: boolean;
};

export function createAppServerEventHandler({
  stepTracker,
  emitStreamEvent,
  emitWarning,
  emitError,
}: {
  stepTracker: CodexStepTracker;
  emitStreamEvent: (event: CodexEvent) => void;
  emitWarning: BridgeTurn['emitWarning'];
  emitError: BridgeTurn['emitError'];
}): {
  announceThread(threadId: string): void;
  beginTurn(): void;
  handle(notification: CodexAppServerNotification): void;
  setTurnId(turnId: string): void;
  waitForCompletion(): Promise<AppServerTurnResult>;
  waitForCommandExecutions(options?: {
    timeoutMs?: number;
  }): Promise<{ timedOut: boolean }>;
  waitForSubagents(): Promise<void>;
  /** True while a tracked sub-agent has not reported its completion yet. */
  hasUnsettledSubagents(): boolean;
  consumeIdleCompletions(): ReadonlyArray<AppServerBackgroundCompletion>;
  /** Running turns of spawned threads, for interrupting them on abort. */
  activeChildTurns(): ReadonlyArray<{ threadId: string; turnId: string }>;
} {
  let activeThreadId: string | undefined;
  let activeTurnId: string | undefined;
  let settled = false;
  let turnIdle = false;
  let accumulatedUsage: UsageBreakdown = emptyUsageBreakdown();
  let lastCumulativeUsageKey: string | undefined;
  const textByItem = new Map<string, string>();
  const reasoningByItem = new Map<string, string>();
  const nativeToolCalls = new Map<string, NativeToolCall>();
  const pendingCommandExecutionIds = new Set<string>();
  const commandExecutionWaiters = new Set<() => void>();
  const openedCollabReceivers = new Map<string, Set<string>>();
  let pendingTurnCompletedUsage: Record<string, number> | undefined;
  const trackedSubagents = new Map<
    string,
    { settled: boolean; status: string; hasRun: boolean; turnId?: string }
  >();
  /*
   * Running turns of threads other than the active one. A spawned thread can
   * start its first turn before the collab tool call that names it completes,
   * so interrupts read from here instead of from per-sub-agent tracking.
   */
  const runningChildTurns = new Map<string, string>();
  /*
   * Threads of spawned sub-agents that reported a completed turn. A child can
   * finish before the collab tool call that names it lands, and tracking it
   * afterwards would wait for a completion that already passed.
   */
  const finishedChildThreads = new Set<string>();
  /*
   * Every thread a collab tool call named as a receiver. A later turn of such a
   * thread means an agent that was handed more work is running again.
   */
  const knownChildThreads = new Set<string>();
  const subagentWaiters = new Set<() => void>();
  const idleCompletions: AppServerBackgroundCompletion[] = [];
  let resolveCompletion: (result: AppServerTurnResult) => void = () => {};
  let completion = new Promise<AppServerTurnResult>(resolve => {
    resolveCompletion = resolve;
  });
  const announceThread = (threadId: string): void => {
    if (activeThreadId != null) return;
    activeThreadId = threadId;
    emitStreamEvent({ type: 'thread.started', thread_id: threadId });
  };

  const notifySubagentWaitersIfDone = (): void => {
    for (const subagent of trackedSubagents.values()) {
      if (!subagent.settled) return;
    }
    for (const resolve of subagentWaiters) resolve();
    subagentWaiters.clear();
  };

  const settleSubagent = ({
    threadId,
    status,
  }: {
    threadId: string;
    status: string;
  }): void => {
    const entry = trackedSubagents.get(threadId);
    if (entry == null || entry.settled) return;
    entry.settled = true;
    entry.status = status;
    runningChildTurns.delete(threadId);
    if (turnIdle) {
      idleCompletions.push({
        kind: 'subagent',
        threadId,
        status: entry.status,
      });
    }
    notifySubagentWaitersIfDone();
  };

  const flushPendingTurnCompleted = (): void => {
    if (pendingTurnCompletedUsage == null) return;
    const usage = pendingTurnCompletedUsage;
    pendingTurnCompletedUsage = undefined;
    emitStreamEvent({ type: 'turn.completed', usage });
  };

  const removeQueuedSubagentCompletion = (threadId: string): void => {
    for (let i = idleCompletions.length - 1; i >= 0; i--) {
      const entry = idleCompletions[i];
      if (entry.kind === 'subagent' && entry.threadId === threadId) {
        idleCompletions.splice(i, 1);
      }
    }
  };

  const handleSubAgentActivity = (item: Record<string, unknown>): void => {
    const threadId =
      typeof item.agentThreadId === 'string' ? item.agentThreadId : undefined;
    const kind = typeof item.kind === 'string' ? item.kind : undefined;
    if (threadId == null || kind == null) return;
    if (TERMINAL_SUBAGENT_ACTIVITY_KINDS.has(kind)) {
      settleSubagent({ threadId, status: kind });
      return;
    }
    /*
     * `started` marks a newly created agent. MultiAgentV2 reports spawns
     * through it instead of a `collabAgentToolCall` receiver, so an untracked
     * thread is tracked here. It counts as already active, which lets an idle
     * thread status settle it if the agent ends without a terminal activity,
     * and a thread whose turn already completed is not tracked again.
     * `interacted` and unknown kinds open no wait: they carry no start of a
     * turn that this handler can follow to the end.
     */
    if (kind !== 'started' || finishedChildThreads.has(threadId)) return;
    const existing = trackedSubagents.get(threadId);
    if (existing != null && !existing.settled) return;
    removeQueuedSubagentCompletion(threadId);
    trackedSubagents.set(threadId, {
      settled: false,
      status: 'running',
      hasRun: true,
    });
  };

  const handleCollabItem = ({
    eventType,
    item,
  }: {
    eventType: 'item.started' | 'item.completed';
    item: Record<string, unknown>;
  }): void => {
    const tool = typeof item.tool === 'string' ? item.tool : undefined;
    const receiverThreadIds = stringArray(item.receiverThreadIds);
    const agentsStates = asRecord(item.agentsStates);
    if (tool != null && SUBAGENT_SPAWN_TOOLS.has(tool)) {
      const callId = typeof item.id === 'string' ? item.id : undefined;
      const itemFailed =
        eventType === 'item.completed' && item.status === 'failed';
      let openedForCall =
        callId != null ? openedCollabReceivers.get(callId) : undefined;
      if (
        eventType === 'item.started' &&
        callId != null &&
        openedForCall == null
      ) {
        openedForCall = new Set<string>();
        openedCollabReceivers.set(callId, openedForCall);
      }
      for (const receiverId of receiverThreadIds) {
        const state = asRecord(agentsStates?.[receiverId]);
        const status =
          typeof state?.status === 'string'
            ? state.status
            : itemFailed
              ? 'errored'
              : 'running';
        knownChildThreads.add(receiverId);
        /*
         * Only a spawn starts a turn of its own, so only a spawn opens a wait
         * here. `resumeAgent`, `sendInput` and `followupTask` may leave the
         * agent idle; their work is picked up when the child's own
         * `turn/started` arrives, which is why every receiver is remembered as
         * a known child thread. A child that already completed its turn has
         * nothing left to report either, so it is not tracked again.
         */
        const running =
          runningChildTurns.has(receiverId) ||
          (!itemFailed && !TERMINAL_COLLAB_AGENT_STATUSES.has(status));
        const opensWait =
          (tool === 'spawnAgent' || runningChildTurns.has(receiverId)) &&
          running &&
          !finishedChildThreads.has(receiverId);
        if (!opensWait) {
          const existing = trackedSubagents.get(receiverId);
          if (existing != null && !existing.settled) {
            existing.settled = true;
            existing.status = status;
          }
          if (itemFailed || TERMINAL_COLLAB_AGENT_STATUSES.has(status)) {
            runningChildTurns.delete(receiverId);
          }
          continue;
        }
        if (eventType === 'item.started' || !openedForCall?.has(receiverId)) {
          trackedSubagents.set(receiverId, {
            settled: false,
            status,
            hasRun: false,
          });
          if (eventType === 'item.started') {
            openedForCall?.add(receiverId);
          }
        }
      }
      if (eventType === 'item.completed') {
        if (callId != null) openedCollabReceivers.delete(callId);
        notifySubagentWaitersIfDone();
      }
      return;
    }
    if (
      eventType === 'item.completed' &&
      (tool === 'wait' || tool === 'closeAgent')
    ) {
      for (const receiverId of receiverThreadIds) {
        const state = asRecord(agentsStates?.[receiverId]);
        const status =
          typeof state?.status === 'string' ? state.status : undefined;
        if (
          tool === 'closeAgent' ||
          (status != null && TERMINAL_COLLAB_AGENT_STATUSES.has(status))
        ) {
          const entry = trackedSubagents.get(receiverId);
          if (entry != null) entry.settled = true;
          removeQueuedSubagentCompletion(receiverId);
          runningChildTurns.delete(receiverId);
        }
      }
      notifySubagentWaitersIfDone();
    }
  };

  const handleItem = ({
    eventType,
    params,
  }: {
    eventType: 'item.started' | 'item.completed';
    params: Record<string, unknown>;
  }): void => {
    if (!matchesActiveTurn({ params, activeThreadId, activeTurnId })) return;
    const item = asRecord(params.item);
    if (item == null || typeof item.type !== 'string') return;
    if (item.type === 'collabAgentToolCall') {
      handleCollabItem({ eventType, item });
      return;
    }
    if (item.type === 'subAgentActivity') {
      handleSubAgentActivity(item);
      return;
    }
    if (eventType === 'item.completed' && typeof item.id === 'string') {
      const call = nativeToolCalls.get(item.id);
      if (call?.name === 'apply_patch' && item.type === 'fileChange') {
        call.successConfirmed = item.status === 'completed';
      } else if (call?.name === 'view_image' && item.type === 'imageView') {
        call.successConfirmed = true;
      }
    }
    const normalized = normalizeItem({ item, textByItem, reasoningByItem });
    if (normalized == null) return;
    if (normalized.type === 'dynamic_tool_call') {
      stepTracker.observeEvent({
        event: { type: eventType, item: normalized },
        itemId: normalized.id,
      });
      return;
    }
    if (
      eventType === 'item.started' &&
      normalized.type === 'command_execution' &&
      normalized.id != null
    ) {
      pendingCommandExecutionIds.add(normalized.id);
    }
    emitStreamEvent({ type: eventType, item: normalized });
    if (
      eventType === 'item.completed' &&
      normalized.type === 'command_execution' &&
      normalized.id != null
    ) {
      const wasPending = pendingCommandExecutionIds.delete(normalized.id);
      /*
       * Queue the completion only for a command this turn was still waiting on:
       * a repeated `item/completed`, or one whose `item/started` never arrived,
       * must not trigger an extra follow-up turn.
       */
      if (wasPending && turnIdle) {
        idleCompletions.push({
          kind: 'command_execution',
          itemId: normalized.id,
          command: normalized.command ?? '',
          exitCode: normalized.exit_code,
          status: normalized.status ?? 'completed',
        });
      }
      if (pendingCommandExecutionIds.size === 0) {
        flushPendingTurnCompleted();
        for (const resolve of commandExecutionWaiters) resolve();
        commandExecutionWaiters.clear();
      }
    }
  };

  const emitNativeToolResult = ({
    callId,
    result,
  }: {
    callId: string;
    result: unknown;
  }): void => {
    const call = nativeToolCalls.get(callId);
    if (call == null || call.resultEmitted) return;
    call.resultEmitted = true;
    emitStreamEvent({
      type: 'item.completed',
      item: {
        type: 'native_tool',
        id: callId,
        tool: call.name,
        result,
        ...(!call.successConfirmed ? { isError: true } : {}),
      },
    });
  };

  const handleRawItem = (params: Record<string, unknown>): void => {
    if (!matchesActiveTurn({ params, activeThreadId, activeTurnId })) return;
    const item = asRecord(params.item);
    if (item == null) return;
    const toolCall = normalizeNativeToolCall({ item });
    if (toolCall != null) {
      if (nativeToolCalls.has(toolCall.callId)) return;
      nativeToolCalls.set(toolCall.callId, {
        name: toolCall.name,
        resultEmitted: false,
        successConfirmed: false,
      });
      emitStreamEvent({
        type: 'item.started',
        item: {
          type: 'native_tool',
          id: toolCall.callId,
          tool: toolCall.name,
          input: toolCall.input,
        },
      });
      return;
    }
    if (typeof item.call_id !== 'string') return;
    const call = nativeToolCalls.get(item.call_id);
    if (
      call == null ||
      (call.name === 'apply_patch'
        ? item.type !== 'custom_tool_call_output'
        : item.type !== 'function_call_output') ||
      !Object.prototype.hasOwnProperty.call(item, 'output')
    ) {
      return;
    }
    emitNativeToolResult({
      callId: item.call_id,
      result:
        call.name === 'view_image' &&
        call.successConfirmed &&
        Array.isArray(item.output) &&
        item.output.length === 0
          ? 'Image viewed.'
          : item.output,
    });
  };

  return {
    announceThread,
    beginTurn() {
      activeTurnId = undefined;
      settled = false;
      turnIdle = false;
      pendingTurnCompletedUsage = undefined;
      openedCollabReceivers.clear();
      nativeToolCalls.clear();
      completion = new Promise<AppServerTurnResult>(resolve => {
        resolveCompletion = resolve;
      });
    },
    setTurnId(turnId) {
      activeTurnId = turnId;
    },
    handle(notification) {
      const params = asRecord(notification.params);
      if (notification.method === 'thread/started') {
        const thread = asRecord(params?.thread);
        /*
         * Spawned sub-agents are tracked from the `collabAgentToolCall` whose
         * `receiverThreadIds` name them. Tracking a child thread here instead
         * would open a wait for a thread whose completion signal is not
         * guaranteed to arrive on this thread.
         */
        if (typeof thread?.id === 'string') announceThread(thread.id);
        return;
      }
      if (
        notification.method === 'thread/status/changed' &&
        params != null &&
        typeof params.threadId === 'string' &&
        trackedSubagents.has(params.threadId)
      ) {
        const status = asRecord(params.status);
        const statusType = status?.type;
        const entry = trackedSubagents.get(params.threadId);
        if (statusType === 'active' && entry != null) {
          const wasSettled = entry.settled;
          entry.hasRun = true;
          entry.settled = false;
          entry.status = 'running';
          if (wasSettled) removeQueuedSubagentCompletion(params.threadId);
        } else if (statusType === 'systemError') {
          settleSubagent({ threadId: params.threadId, status: 'failed' });
        } else if (statusType === 'idle' && entry?.hasRun === true) {
          /*
           * A spawned thread is idle until its first turn starts, so an idle
           * report only means "finished" once the thread has been active.
           */
          settleSubagent({ threadId: params.threadId, status: 'completed' });
        }
        return;
      }
      if (notification.method === 'turn/started') {
        const turn = asRecord(params?.turn);
        const turnId = typeof turn?.id === 'string' ? turn.id : undefined;
        if (params?.threadId === activeThreadId) {
          if (turnId != null) activeTurnId = turnId;
          return;
        }
        if (typeof params?.threadId === 'string' && turnId != null) {
          /*
           * A spawned thread may start its turn before the collab tool call
           * that names it lands, so record the running turn for every thread
           * that is not the active one and pick it up from tracking later.
           */
          runningChildTurns.set(params.threadId, turnId);
          finishedChildThreads.delete(params.threadId);
          const subagent = trackedSubagents.get(params.threadId);
          if (subagent != null) {
            subagent.turnId = turnId;
          } else if (knownChildThreads.has(params.threadId)) {
            /*
             * An agent that was handed more work runs again, even when the
             * collab call that queued it reported a final status.
             */
            removeQueuedSubagentCompletion(params.threadId);
            trackedSubagents.set(params.threadId, {
              settled: false,
              status: 'running',
              hasRun: true,
              turnId,
            });
          }
        }
        return;
      }
      if (notification.method === 'item/started' && params != null) {
        handleItem({ eventType: 'item.started', params });
        return;
      }
      if (notification.method === 'item/completed' && params != null) {
        handleItem({ eventType: 'item.completed', params });
        return;
      }
      if (
        notification.method === 'rawResponseItem/completed' &&
        params != null
      ) {
        handleRawItem(params);
        return;
      }
      if (
        notification.method === 'item/agentMessage/delta' &&
        params != null &&
        matchesActiveTurn({ params, activeThreadId, activeTurnId }) &&
        typeof params.itemId === 'string' &&
        typeof params.delta === 'string'
      ) {
        const text = (textByItem.get(params.itemId) ?? '') + params.delta;
        textByItem.set(params.itemId, text);
        emitStreamEvent({
          type: 'item.updated',
          item: { type: 'agent_message', id: params.itemId, text },
        });
        return;
      }
      if (
        notification.method === 'item/reasoning/summaryTextDelta' &&
        params != null &&
        matchesActiveTurn({ params, activeThreadId, activeTurnId }) &&
        typeof params.itemId === 'string' &&
        typeof params.delta === 'string'
      ) {
        const text = (reasoningByItem.get(params.itemId) ?? '') + params.delta;
        reasoningByItem.set(params.itemId, text);
        emitStreamEvent({
          type: 'item.updated',
          item: { type: 'reasoning', id: params.itemId, text },
        });
        return;
      }
      if (
        notification.method === 'thread/tokenUsage/updated' &&
        params != null &&
        matchesActiveTurn({ params, activeThreadId, activeTurnId })
      ) {
        const tokenUsage = asRecord(params.tokenUsage);
        const total = readUsageBreakdown(tokenUsage?.total);
        const last = readUsageBreakdown(tokenUsage?.last);
        if (total != null && last != null) {
          const key = usageKey(total);
          if (key !== lastCumulativeUsageKey) {
            lastCumulativeUsageKey = key;
            accumulatedUsage = addUsage({
              total: accumulatedUsage,
              increment: last,
            });
          }
        }
        return;
      }
      if (notification.method === 'error' && params != null) {
        if (!matchesActiveTurn({ params, activeThreadId, activeTurnId }))
          return;
        const error = asRecord(params.error);
        const message =
          typeof error?.message === 'string'
            ? error.message
            : 'Codex app-server reported an error.';
        if (params.willRetry === true) {
          emitWarning({ message });
        } else {
          emitError({ error: message, message: 'codex turn failed' });
        }
        return;
      }
      if (
        (notification.method === 'warning' ||
          notification.method === 'configWarning' ||
          notification.method === 'deprecationNotice') &&
        typeof params?.message === 'string'
      ) {
        emitWarning({ message: params.message });
        return;
      }
      if (notification.method === 'turn/completed' && params != null) {
        if (!matchesActiveTurn({ params, activeThreadId, activeTurnId })) {
          if (typeof params.threadId === 'string') {
            runningChildTurns.delete(params.threadId);
            finishedChildThreads.add(params.threadId);
            if (trackedSubagents.has(params.threadId)) {
              const turn = asRecord(params.turn);
              settleSubagent({
                threadId: params.threadId,
                status:
                  typeof turn?.status === 'string' ? turn.status : 'completed',
              });
            }
          }
          return;
        }
        if (settled) return;
        settled = true;
        turnIdle = true;
        const turn = asRecord(params.turn);
        const status =
          typeof turn?.status === 'string' ? turn.status : 'failed';
        const turnError = asRecord(turn?.error);
        if (status === 'completed') {
          for (const [callId, call] of nativeToolCalls) {
            if (call.resultEmitted) continue;
            emitNativeToolResult({
              callId,
              result: call.successConfirmed
                ? call.name === 'apply_patch'
                  ? 'Patch applied.'
                  : 'Image viewed.'
                : 'Codex did not report the tool result.',
            });
          }
        }
        const usage = toLegacyUsage(accumulatedUsage);
        if (status === 'completed' && pendingCommandExecutionIds.size > 0) {
          pendingTurnCompletedUsage = usage;
        } else {
          if (status !== 'completed' && pendingCommandExecutionIds.size > 0) {
            pendingCommandExecutionIds.clear();
            for (const resolve of commandExecutionWaiters) resolve();
            commandExecutionWaiters.clear();
          }
          emitStreamEvent({
            type: 'turn.completed',
            usage,
          });
        }
        resolveCompletion({
          status,
          ...(typeof turnError?.message === 'string'
            ? { error: turnError.message }
            : {}),
        });
      }
    },
    waitForCompletion: () => completion,
    waitForCommandExecutions: async ({
      timeoutMs,
    }: { timeoutMs?: number } = {}): Promise<{ timedOut: boolean }> => {
      if (pendingCommandExecutionIds.size === 0) return { timedOut: false };
      const completed = new Promise<void>(resolve => {
        commandExecutionWaiters.add(resolve);
      });
      const timedOut =
        timeoutMs == null
          ? new Promise<boolean>(() => {})
          : new Promise<boolean>(resolve => {
              const timer = setTimeout(() => resolve(true), timeoutMs);
              void completed.then(() => clearTimeout(timer));
            });
      const didTimeOut = await Promise.race([
        completed.then(() => false),
        timedOut,
      ]);
      commandExecutionWaiters.clear();
      if (didTimeOut) {
        /*
         * The app-server reported no running background terminal and no
         * completion arrived for these items, so stop waiting: a missing
         * notification must not hold the host turn open forever.
         */
        pendingCommandExecutionIds.clear();
        flushPendingTurnCompleted();
      }
      return { timedOut: didTimeOut };
    },
    waitForSubagents: () => {
      for (const subagent of trackedSubagents.values()) {
        if (!subagent.settled) {
          return new Promise<void>(resolve => {
            subagentWaiters.add(resolve);
          });
        }
      }
      return Promise.resolve();
    },
    hasUnsettledSubagents: () => {
      for (const subagent of trackedSubagents.values()) {
        if (!subagent.settled) return true;
      }
      return false;
    },
    consumeIdleCompletions: () => {
      const drained = idleCompletions.splice(0);
      for (const [threadId, subagent] of trackedSubagents) {
        if (subagent.settled) trackedSubagents.delete(threadId);
      }
      return drained;
    },
    activeChildTurns: () =>
      [...runningChildTurns].map(([threadId, turnId]) => ({
        threadId,
        turnId,
      })),
  };
}

function normalizeNativeToolCall({
  item,
}: {
  item: Record<string, unknown>;
}): { callId: string; name: NativeToolName; input: string } | undefined {
  if (
    item.namespace != null ||
    typeof item.call_id !== 'string' ||
    item.call_id.length === 0
  ) {
    return undefined;
  }
  if (
    item.type === 'custom_tool_call' &&
    item.name === 'apply_patch' &&
    typeof item.input === 'string'
  ) {
    return {
      callId: item.call_id,
      name: 'apply_patch',
      input: JSON.stringify(item.input),
    };
  }
  if (
    item.type === 'function_call' &&
    item.name === 'view_image' &&
    typeof item.arguments === 'string'
  ) {
    return {
      callId: item.call_id,
      name: 'view_image',
      input: item.arguments,
    };
  }
  return undefined;
}

function normalizeItem({
  item,
  textByItem,
  reasoningByItem,
}: {
  item: Record<string, unknown>;
  textByItem: Map<string, string>;
  reasoningByItem: Map<string, string>;
}): CodexItem | undefined {
  const id = typeof item.id === 'string' ? item.id : undefined;
  if (item.type === 'agentMessage') {
    const text = typeof item.text === 'string' ? item.text : '';
    if (id != null) textByItem.set(id, text);
    return { type: 'agent_message', id, text };
  }
  if (item.type === 'reasoning') {
    const summary = stringArray(item.summary).join('\n\n');
    const content = stringArray(item.content).join('\n\n');
    const text = summary || reasoningByItem.get(id ?? '') || content;
    if (id != null) reasoningByItem.set(id, text);
    return { type: 'reasoning', id, text };
  }
  if (item.type === 'commandExecution') {
    return {
      type: 'command_execution',
      id,
      command: typeof item.command === 'string' ? item.command : '',
      exit_code: typeof item.exitCode === 'number' ? item.exitCode : undefined,
      aggregated_output:
        typeof item.aggregatedOutput === 'string'
          ? item.aggregatedOutput
          : undefined,
      status: normalizeCommandStatus(item.status),
    };
  }
  if (item.type === 'mcpToolCall') {
    const result = asRecord(item.result);
    return {
      type: 'mcp_tool_call',
      id,
      server: typeof item.server === 'string' ? item.server : undefined,
      tool: typeof item.tool === 'string' ? item.tool : undefined,
      arguments: item.arguments,
      status: normalizeMcpStatus(item.status),
      result:
        result == null
          ? item.result
          : {
              content: result.content,
              structured_content: result.structuredContent,
            },
      error: asRecord(item.error),
    };
  }
  if (item.type === 'dynamicToolCall') {
    return { type: 'dynamic_tool_call', id };
  }
  if (item.type === 'webSearch') {
    return {
      type: 'web_search',
      id,
      query: typeof item.query === 'string' ? item.query : undefined,
      action: asRecord(item.action) ?? undefined,
      result: item.results,
    };
  }
  if (item.type === 'fileChange') {
    return {
      type: 'file_change',
      id,
      changes: Array.isArray(item.changes)
        ? item.changes.flatMap(change => {
            const value = asRecord(change);
            const kind = asRecord(value?.kind)?.type;
            return typeof value?.path === 'string' &&
              (kind === 'add' || kind === 'delete' || kind === 'update')
              ? [{ path: value.path, kind }]
              : [];
          })
        : [],
    };
  }
  if (item.type === 'plan') return { type: 'todo_list', id };
  return undefined;
}

function normalizeCommandStatus(
  value: unknown,
): 'in_progress' | 'completed' | 'failed' {
  if (value === 'completed') return 'completed';
  if (value === 'inProgress') return 'in_progress';
  return 'failed';
}

function normalizeMcpStatus(
  value: unknown,
): 'in_progress' | 'completed' | 'failed' | undefined {
  if (value === 'inProgress') return 'in_progress';
  if (value === 'completed' || value === 'failed') return value;
  return undefined;
}

function matchesActiveTurn({
  params,
  activeThreadId,
  activeTurnId,
}: {
  params: Record<string, unknown>;
  activeThreadId: string | undefined;
  activeTurnId: string | undefined;
}): boolean {
  const nestedTurn = asRecord(params.turn);
  const turnId =
    typeof params.turnId === 'string'
      ? params.turnId
      : typeof nestedTurn?.id === 'string'
        ? nestedTurn.id
        : undefined;
  return (
    activeThreadId != null &&
    activeTurnId != null &&
    params.threadId === activeThreadId &&
    turnId === activeTurnId
  );
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value != null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === 'string')
    : [];
}

function emptyUsageBreakdown(): UsageBreakdown {
  return {
    inputTokens: 0,
    cachedInputTokens: 0,
    cacheWriteInputTokens: 0,
    outputTokens: 0,
  };
}

function readUsageBreakdown(value: unknown): UsageBreakdown | undefined {
  const usage = asRecord(value);
  if (usage == null) return undefined;
  return {
    inputTokens: numberOrZero(usage.inputTokens),
    cachedInputTokens: numberOrZero(usage.cachedInputTokens),
    cacheWriteInputTokens: numberOrZero(usage.cacheWriteInputTokens),
    outputTokens: numberOrZero(usage.outputTokens),
  };
}

function addUsage({
  total,
  increment,
}: {
  total: UsageBreakdown;
  increment: UsageBreakdown;
}): UsageBreakdown {
  return {
    inputTokens: total.inputTokens + increment.inputTokens,
    cachedInputTokens: total.cachedInputTokens + increment.cachedInputTokens,
    cacheWriteInputTokens:
      total.cacheWriteInputTokens + increment.cacheWriteInputTokens,
    outputTokens: total.outputTokens + increment.outputTokens,
  };
}

function usageKey(usage: UsageBreakdown): string {
  return [
    usage.inputTokens,
    usage.cachedInputTokens,
    usage.cacheWriteInputTokens,
    usage.outputTokens,
  ].join(':');
}

function toLegacyUsage(usage: UsageBreakdown): Record<string, number> {
  return {
    input_tokens: usage.inputTokens,
    cached_input_tokens: usage.cachedInputTokens,
    cache_write_input_tokens: usage.cacheWriteInputTokens,
    output_tokens: usage.outputTokens,
  };
}

function numberOrZero(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}
