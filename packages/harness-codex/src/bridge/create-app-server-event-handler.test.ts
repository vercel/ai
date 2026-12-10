import { describe, expect, it, vi } from 'vitest';
import { createCodexStepTracker, defaultUsage } from './codex-step-tracker';
import { createAppServerEventHandler } from './create-app-server-event-handler';
import { createEmitStreamEvent } from './create-emit-stream-event';

describe('createAppServerEventHandler', () => {
  it('preserves MCP completion status through app-server normalization', () => {
    const emitted: Array<Record<string, unknown>> = [];
    const stepTracker = createCodexStepTracker({
      send: event => emitted.push(event),
    });
    const handler = createAppServerEventHandler({
      stepTracker,
      emitStreamEvent: createEmitStreamEvent({
        send: event => emitted.push(event),
        stepTracker,
        setTurnUsage: () => {},
        setThreadId: () => {},
        emitWarning: vi.fn(),
        emitError: vi.fn(),
      }),
      emitWarning: vi.fn(),
      emitError: vi.fn(),
    });
    handler.announceThread('thread-1');
    handler.setTurnId('turn-1');

    const items = [
      {
        type: 'mcpToolCall',
        id: 'failed',
        server: 'fixture',
        tool: 'fail',
        arguments: { exact: true },
        status: 'inProgress',
      },
      {
        type: 'mcpToolCall',
        id: 'success',
        server: 'fixture',
        tool: 'ok',
        arguments: {},
        status: 'inProgress',
      },
      {
        type: 'mcpToolCall',
        id: 'empty-failure',
        server: 'fixture',
        tool: 'fail',
        arguments: {},
        status: 'inProgress',
      },
    ];
    const handleItem = (
      method: 'item/started' | 'item/completed',
      item: Record<string, unknown>,
    ) =>
      handler.handle({
        method,
        params: {
          threadId: 'thread-1',
          turnId: 'turn-1',
          item,
        },
      });

    for (const item of items) handleItem('item/started', item);
    handleItem('item/completed', {
      ...items[1],
      status: 'completed',
      result: { structuredContent: { ok: true } },
    });
    handleItem('item/completed', {
      ...items[0],
      status: 'failed',
      error: { message: 'native failure' },
    });
    handleItem('item/completed', {
      ...items[2],
      status: 'failed',
    });

    expect(
      emitted
        .filter(event => event.type === 'tool-call')
        .map(event => event.toolCallId),
    ).toEqual(['failed', 'success', 'empty-failure']);
    expect(emitted.filter(event => event.type === 'tool-result')).toEqual([
      {
        type: 'tool-result',
        toolCallId: 'success',
        toolName: 'mcp__fixture__ok',
        result: { ok: true },
        dynamic: true,
      },
      {
        type: 'tool-result',
        toolCallId: 'failed',
        toolName: 'mcp__fixture__fail',
        result: { error: 'native failure' },
        isError: true,
        dynamic: true,
      },
      {
        type: 'tool-result',
        toolCallId: 'empty-failure',
        toolName: 'mcp__fixture__fail',
        result: null,
        isError: true,
        dynamic: true,
      },
    ]);
  });

  it('maps streamed items and accumulates every distinct model request usage', async () => {
    const emitted: Array<Record<string, unknown>> = [];
    let turnUsage: Record<string, unknown> = defaultUsage();
    const stepTracker = createCodexStepTracker({
      send: event => emitted.push(event),
    });
    const handler = createAppServerEventHandler({
      stepTracker,
      emitStreamEvent: createEmitStreamEvent({
        send: event => emitted.push(event),
        stepTracker,
        setTurnUsage: usage => (turnUsage = usage),
        setThreadId: () => {},
        emitWarning: vi.fn(),
        emitError: vi.fn(),
      }),
      emitWarning: vi.fn(),
      emitError: vi.fn(),
    });
    handler.announceThread('thread-1');
    handler.setTurnId('turn-1');

    handler.handle({
      method: 'item/started',
      params: {
        threadId: 'thread-1',
        turnId: 'turn-1',
        item: { type: 'agentMessage', id: 'message-1', text: '' },
      },
    });
    handler.handle({
      method: 'item/agentMessage/delta',
      params: {
        threadId: 'thread-1',
        turnId: 'turn-1',
        itemId: 'message-1',
        delta: 'Hello',
      },
    });
    handler.handle({
      method: 'item/completed',
      params: {
        threadId: 'thread-1',
        turnId: 'turn-1',
        item: { type: 'agentMessage', id: 'message-1', text: 'Hello' },
      },
    });
    handler.handle({
      method: 'item/started',
      params: {
        threadId: 'thread-1',
        turnId: 'turn-1',
        item: {
          type: 'dynamicToolCall',
          id: 'tool-item-1',
          tool: 'weather',
        },
      },
    });
    handler.handle({
      method: 'item/completed',
      params: {
        threadId: 'thread-1',
        turnId: 'turn-1',
        item: {
          type: 'dynamicToolCall',
          id: 'tool-item-1',
          tool: 'weather',
        },
      },
    });

    const usage = ({
      total,
      last,
    }: {
      total: Record<string, number>;
      last: Record<string, number>;
    }) => ({
      method: 'thread/tokenUsage/updated',
      params: {
        threadId: 'thread-1',
        turnId: 'turn-1',
        tokenUsage: { total, last, modelContextWindow: 100_000 },
      },
    });
    handler.handle(
      usage({
        total: usageBreakdown({ input: 10, cached: 2, output: 3 }),
        last: usageBreakdown({ input: 10, cached: 2, output: 3 }),
      }),
    );
    handler.handle(
      usage({
        total: usageBreakdown({ input: 10, cached: 2, output: 3 }),
        last: usageBreakdown({ input: 10, cached: 2, output: 3 }),
      }),
    );
    handler.handle(
      usage({
        total: usageBreakdown({ input: 17, cached: 3, output: 8 }),
        last: usageBreakdown({ input: 7, cached: 1, output: 5 }),
      }),
    );
    handler.handle({
      method: 'turn/completed',
      params: {
        threadId: 'thread-1',
        turn: { id: 'turn-1', status: 'completed', error: null },
        turnId: 'turn-1',
      },
    });

    expect(await handler.waitForCompletion()).toMatchInlineSnapshot(`
      {
        "status": "completed",
      }
    `);
    expect(turnUsage).toMatchInlineSnapshot(`
      {
        "inputTokens": {
          "cacheRead": 3,
          "cacheWrite": 0,
          "noCache": 14,
          "total": 17,
        },
        "outputTokens": {
          "text": 8,
          "total": 8,
        },
      }
    `);
    expect(emitted).toMatchInlineSnapshot(`
      [
        {
          "threadId": "thread-1",
          "type": "bridge-thread",
        },
        {
          "id": "message-1",
          "type": "text-start",
        },
        {
          "delta": "Hello",
          "id": "message-1",
          "type": "text-delta",
        },
        {
          "id": "message-1",
          "type": "text-end",
        },
        {
          "finishReason": {
            "raw": "stop",
            "unified": "stop",
          },
          "harnessMetadata": {
            "codex": {
              "inferredStep": true,
            },
          },
          "type": "finish-step",
          "usage": {
            "inputTokens": {
              "cacheRead": 0,
              "cacheWrite": 0,
              "noCache": 0,
              "total": 0,
            },
            "outputTokens": {
              "text": 0,
              "total": 0,
            },
          },
        },
      ]
    `);
  });

  it('emits a native patch call with the real result before finishing the step', () => {
    const { emitted, raw, item, complete } = createNativeToolHarness();
    const patch =
      '*** Begin Patch\n*** Update File: notes.md\n@@\n-old\n+new\n*** End Patch';

    raw({
      type: 'custom_tool_call',
      id: 'response-item-1',
      call_id: 'patch-1',
      name: 'apply_patch',
      input: patch,
    });
    item({
      type: 'fileChange',
      id: 'patch-1',
      status: 'completed',
      changes: [{ path: 'notes.md', kind: { type: 'update' } }],
    });
    expect(emitted.map(event => event.type)).toEqual([
      'bridge-thread',
      'tool-call',
      'file-change',
    ]);

    raw({
      type: 'custom_tool_call_output',
      call_id: 'patch-1',
      output: 'Success. Updated notes.md',
    });
    complete();

    expect(emitted.slice(1, 4)).toEqual([
      {
        type: 'tool-call',
        toolCallId: 'patch-1',
        toolName: 'apply_patch',
        input: JSON.stringify(patch),
        providerExecuted: true,
      },
      { type: 'file-change', event: 'modify', path: 'notes.md' },
      {
        type: 'tool-result',
        toolCallId: 'patch-1',
        toolName: 'apply_patch',
        result: 'Success. Updated notes.md',
      },
    ]);
    expect(emitted[4]?.type).toBe('finish-step');
  });

  it('does not fabricate native tool calls or results from typed-only events', () => {
    const { emitted, item, complete } = createNativeToolHarness();

    item({
      type: 'fileChange',
      id: 'patch-1',
      status: 'completed',
      changes: [{ path: 'notes.md', kind: { type: 'update' } }],
    });
    item({ type: 'imageView', id: 'image-1', path: 'image.png' });
    complete();

    expect(emitted.filter(event => event.type === 'tool-call')).toEqual([]);
    expect(emitted.filter(event => event.type === 'tool-result')).toEqual([]);
    expect(emitted.some(event => event.type === 'file-change')).toBe(true);
  });

  it('passes through real image content and identifies native image errors', () => {
    const { emitted, raw, item, complete } = createNativeToolHarness();
    const args = JSON.stringify({ path: 'image.png', detail: 'high' });
    const image = [
      {
        type: 'input_image',
        image_url: 'data:image/png;base64,aGVsbG8=',
        detail: 'high',
      },
    ];

    raw({
      type: 'function_call',
      call_id: 'image-1',
      name: 'view_image',
      arguments: args,
    });
    item({ type: 'imageView', id: 'image-1', path: 'image.png' });
    raw({
      type: 'function_call_output',
      call_id: 'image-1',
      output: image,
    });
    raw({
      type: 'function_call',
      call_id: 'image-2',
      name: 'view_image',
      arguments: JSON.stringify({ path: 'missing.png' }),
    });
    raw({
      type: 'function_call_output',
      call_id: 'image-2',
      output: 'unable to locate image at missing.png',
    });
    complete();

    expect(emitted.filter(event => event.type === 'tool-call')).toEqual([
      {
        type: 'tool-call',
        toolCallId: 'image-1',
        toolName: 'view_image',
        input: args,
        providerExecuted: true,
      },
      {
        type: 'tool-call',
        toolCallId: 'image-2',
        toolName: 'view_image',
        input: JSON.stringify({ path: 'missing.png' }),
        providerExecuted: true,
      },
    ]);
    expect(emitted.filter(event => event.type === 'tool-result')).toEqual([
      {
        type: 'tool-result',
        toolCallId: 'image-1',
        toolName: 'view_image',
        result: image,
      },
      {
        type: 'tool-result',
        toolCallId: 'image-2',
        toolName: 'view_image',
        result: 'unable to locate image at missing.png',
        isError: true,
      },
    ]);
  });

  it('uses acknowledgements only for confirmed success with missing media or results', () => {
    const { emitted, raw, item, complete } = createNativeToolHarness();

    raw({
      type: 'function_call',
      call_id: 'image-redacted',
      name: 'view_image',
      arguments: JSON.stringify({ path: 'image.png' }),
    });
    item({ type: 'imageView', id: 'image-redacted', path: 'image.png' });
    raw({
      type: 'function_call_output',
      call_id: 'image-redacted',
      output: [],
    });
    raw({
      type: 'custom_tool_call',
      call_id: 'patch-no-result',
      name: 'apply_patch',
      input: '*** Begin Patch\n*** Delete File: notes.md\n*** End Patch',
    });
    item({
      type: 'fileChange',
      id: 'patch-no-result',
      status: 'completed',
      changes: [],
    });
    raw({
      type: 'custom_tool_call',
      call_id: 'patch-no-status',
      name: 'apply_patch',
      input: 'invalid patch',
    });
    complete();

    expect(emitted.filter(event => event.type === 'tool-result')).toEqual([
      {
        type: 'tool-result',
        toolCallId: 'image-redacted',
        toolName: 'view_image',
        result: 'Image viewed.',
      },
      {
        type: 'tool-result',
        toolCallId: 'patch-no-result',
        toolName: 'apply_patch',
        result: 'Patch applied.',
      },
      {
        type: 'tool-result',
        toolCallId: 'patch-no-status',
        toolName: 'apply_patch',
        result: 'Codex did not report the tool result.',
        isError: true,
      },
    ]);
    expect(emitted.at(-1)?.type).toBe('finish-step');
  });

  it('surfaces patch failures using the real output', () => {
    const { emitted, raw, item, complete } = createNativeToolHarness();
    raw({
      type: 'custom_tool_call',
      call_id: 'patch-failed',
      name: 'apply_patch',
      input: '*** Begin Patch\n*** Delete File: missing.md\n*** End Patch',
    });
    item({
      type: 'fileChange',
      id: 'patch-failed',
      status: 'failed',
      changes: [],
    });
    raw({
      type: 'custom_tool_call_output',
      call_id: 'patch-failed',
      output: 'Failed to delete missing.md',
    });
    complete();

    expect(emitted.filter(event => event.type === 'tool-result')).toEqual([
      {
        type: 'tool-result',
        toolCallId: 'patch-failed',
        toolName: 'apply_patch',
        result: 'Failed to delete missing.md',
        isError: true,
      },
    ]);
  });

  it('ignores unrelated and stale items, and deduplicates native calls and results', () => {
    const { emitted, raw, item, complete } = createNativeToolHarness();
    const call = {
      type: 'function_call',
      call_id: 'image-1',
      name: 'view_image',
      arguments: JSON.stringify({ path: 'image.png' }),
    };
    raw({ ...call, threadId: 'different-thread' });
    raw({ ...call, turnId: 'different-turn' });
    raw({ ...call, namespace: 'external' });
    raw({ ...call, name: 'other_tool' });
    raw(call);
    raw(call);
    item({ type: 'imageView', id: 'image-1', path: 'image.png' });
    raw({ type: 'function_call_output', call_id: 'unknown', output: [] });
    raw({ type: 'custom_tool_call_output', call_id: 'image-1', output: [] });
    const output = {
      type: 'function_call_output',
      call_id: 'image-1',
      output: [],
    };
    raw(output);
    raw(output);
    complete();

    expect(emitted.filter(event => event.type === 'tool-call')).toHaveLength(1);
    expect(emitted.filter(event => event.type === 'tool-result')).toEqual([
      {
        type: 'tool-result',
        toolCallId: 'image-1',
        toolName: 'view_image',
        result: 'Image viewed.',
      },
    ]);
  });

  it('does not queue idle completions for commands or awaited sub-agents finished before turn/completed', async () => {
    const emitted: string[] = [];
    const stepTracker = createCodexStepTracker({
      send: event => emitted.push(event.type),
    });
    const handler = createAppServerEventHandler({
      stepTracker,
      emitStreamEvent: event => emitted.push(event.type),
      emitWarning: vi.fn(),
      emitError: vi.fn(),
    });
    handler.announceThread('thread-1');
    handler.setTurnId('turn-1');

    handler.handle({
      method: 'item/started',
      params: {
        threadId: 'thread-1',
        turnId: 'turn-1',
        item: {
          type: 'commandExecution',
          id: 'cmd-1',
          command: 'echo hi',
          status: 'inProgress',
        },
      },
    });
    handler.handle({
      method: 'item/completed',
      params: {
        threadId: 'thread-1',
        turnId: 'turn-1',
        item: {
          type: 'commandExecution',
          id: 'cmd-1',
          command: 'echo hi',
          exitCode: 0,
          aggregatedOutput: 'hi',
          status: 'completed',
        },
      },
    });
    handler.handle({
      method: 'item/completed',
      params: {
        threadId: 'thread-1',
        turnId: 'turn-1',
        item: {
          type: 'collabAgentToolCall',
          id: 'collab-1',
          tool: 'spawnAgent',
          senderThreadId: 'thread-1',
          receiverThreadIds: ['child-1'],
          status: 'completed',
          agentsStates: { 'child-1': { status: 'running', message: null } },
        },
      },
    });
    handler.handle({
      method: 'item/completed',
      params: {
        threadId: 'thread-1',
        turnId: 'turn-1',
        item: {
          type: 'collabAgentToolCall',
          id: 'collab-2',
          tool: 'wait',
          senderThreadId: 'thread-1',
          receiverThreadIds: ['child-1'],
          status: 'completed',
          agentsStates: {
            'child-1': { status: 'completed', message: 'done' },
          },
        },
      },
    });
    handler.handle({
      method: 'turn/completed',
      params: {
        threadId: 'thread-1',
        turnId: 'turn-1',
        turn: { id: 'turn-1', status: 'completed' },
      },
    });

    await handler.waitForCommandExecutions();
    await handler.waitForSubagents();
    expect(handler.consumeIdleCompletions()).toEqual([]);
  });

  it('settles failed sendInput receivers, re-tracks re-tasked children, ignores pre-idle subagents, and delays finish-step until pending commands finish', async () => {
    const emitted: Array<Record<string, unknown>> = [];
    const stepTracker = createCodexStepTracker({
      send: event => emitted.push(event),
    });
    const handler = createAppServerEventHandler({
      stepTracker,
      emitStreamEvent: createEmitStreamEvent({
        send: event => emitted.push(event),
        stepTracker,
        setTurnUsage: () => {},
        setThreadId: () => {},
        emitWarning: vi.fn(),
        emitError: vi.fn(),
      }),
      emitWarning: vi.fn(),
      emitError: vi.fn(),
    });
    handler.announceThread('thread-1');
    handler.setTurnId('turn-1');

    // 1. Failed sendInput to a missing agent after item/started added it
    handler.handle({
      method: 'item/started',
      params: {
        threadId: 'thread-1',
        turnId: 'turn-1',
        item: {
          type: 'collabAgentToolCall',
          id: 'collab-missing',
          tool: 'sendInput',
          senderThreadId: 'thread-1',
          receiverThreadIds: ['missing-agent'],
          status: 'inProgress',
          agentsStates: {
            'missing-agent': { status: 'running', message: null },
          },
        },
      },
    });
    handler.handle({
      method: 'item/completed',
      params: {
        threadId: 'thread-1',
        turnId: 'turn-1',
        item: {
          type: 'collabAgentToolCall',
          id: 'collab-missing',
          tool: 'sendInput',
          senderThreadId: 'thread-1',
          receiverThreadIds: ['missing-agent'],
          status: 'failed',
          agentsStates: {
            'missing-agent': { status: 'notFound', message: null },
          },
        },
      },
    });
    await handler.waitForSubagents();

    // 2. Un-awaited child that finishes BEFORE root turn/completed does not enqueue idle completion
    handler.handle({
      method: 'item/completed',
      params: {
        threadId: 'thread-1',
        turnId: 'turn-1',
        item: {
          type: 'collabAgentToolCall',
          id: 'collab-early',
          tool: 'spawnAgent',
          senderThreadId: 'thread-1',
          receiverThreadIds: ['child-1'],
          status: 'completed',
          agentsStates: { 'child-1': { status: 'running', message: null } },
        },
      },
    });
    handler.handle({
      method: 'turn/completed',
      params: {
        threadId: 'child-1',
        turn: { id: 'child-turn-1', status: 'completed' },
      },
    });
    await handler.waitForSubagents();
    expect(handler.consumeIdleCompletions()).toEqual([]);

    // 3. Re-tasking the previously settled child waits again once it runs
    handler.handle({
      method: 'item/started',
      params: {
        threadId: 'thread-1',
        turnId: 'turn-1',
        item: {
          type: 'collabAgentToolCall',
          id: 'collab-retask',
          tool: 'sendInput',
          senderThreadId: 'thread-1',
          receiverThreadIds: ['child-1'],
          status: 'inProgress',
          agentsStates: { 'child-1': { status: 'running', message: null } },
        },
      },
    });
    /*
     * The call alone does not start a turn, so the host turn is not held open
     * until the child thread reports that it runs again.
     */
    expect(await handler.waitForSubagents()).toBeUndefined();
    handler.handle({
      method: 'turn/started',
      params: { threadId: 'child-1', turn: { id: 'child-turn-2' } },
    });
    let subagentsResolved = false;
    const waitPromise = handler.waitForSubagents().then(() => {
      subagentsResolved = true;
    });
    await Promise.resolve();
    expect(subagentsResolved).toBe(false);

    // 4. Pending command keeps finish-step open across turn/completed until tool-result arrives
    handler.handle({
      method: 'item/completed',
      params: {
        threadId: 'thread-1',
        turnId: 'turn-1',
        item: { type: 'agentMessage', id: 'msg-1', text: 'Running' },
      },
    });
    handler.handle({
      method: 'item/started',
      params: {
        threadId: 'thread-1',
        turnId: 'turn-1',
        item: {
          type: 'commandExecution',
          id: 'cmd-pending',
          command: 'echo deferred',
          status: 'inProgress',
        },
      },
    });
    handler.handle({
      method: 'turn/completed',
      params: {
        threadId: 'thread-1',
        turnId: 'turn-1',
        turn: { id: 'turn-1', status: 'completed' },
      },
    });
    expect(emitted.some(event => event.type === 'finish-step')).toBe(false);

    handler.handle({
      method: 'item/completed',
      params: {
        threadId: 'thread-1',
        turnId: 'turn-1',
        item: {
          type: 'commandExecution',
          id: 'cmd-pending',
          command: 'echo deferred',
          exitCode: 0,
          aggregatedOutput: 'deferred output',
          status: 'completed',
        },
      },
    });
    expect(emitted.filter(event => event.type === 'finish-step')).toHaveLength(
      1,
    );
    const toolResultIndex = emitted.findIndex(
      event =>
        event.type === 'tool-result' && event.toolCallId === 'cmd-pending',
    );
    const finishStepIndex = emitted.findIndex(
      event => event.type === 'finish-step',
    );
    expect(toolResultIndex).toBeGreaterThan(-1);
    expect(finishStepIndex).toBeGreaterThan(toolResultIndex);

    // Child finishes after root turn/completed -> queued once as idle completion
    handler.handle({
      method: 'turn/completed',
      params: {
        threadId: 'child-1',
        turn: { id: 'child-turn-2', status: 'completed' },
      },
    });
    await waitPromise;
    expect(handler.consumeIdleCompletions()).toEqual([
      {
        kind: 'command_execution',
        itemId: 'cmd-pending',
        command: 'echo deferred',
        exitCode: 0,
        status: 'completed',
      },
      {
        kind: 'subagent',
        threadId: 'child-1',
        status: 'completed',
      },
    ]);
  });

  it('waits for a spawned sub-agent until its subAgentActivity arrives', async () => {
    const emitted: Array<Record<string, unknown>> = [];
    const stepTracker = createCodexStepTracker({
      send: event => emitted.push(event),
    });
    const handler = createAppServerEventHandler({
      stepTracker,
      emitStreamEvent: createEmitStreamEvent({
        send: event => emitted.push(event),
        stepTracker,
        setTurnUsage: () => {},
        setThreadId: () => {},
        emitWarning: vi.fn(),
        emitError: vi.fn(),
      }),
      emitWarning: vi.fn(),
      emitError: vi.fn(),
    });
    handler.announceThread('thread-1');
    handler.setTurnId('turn-1');

    handler.handle({
      method: 'item/started',
      params: {
        threadId: 'thread-1',
        turnId: 'turn-1',
        item: {
          type: 'collabAgentToolCall',
          id: 'collab-1',
          tool: 'spawnAgent',
          senderThreadId: 'thread-1',
          receiverThreadIds: ['child-1'],
          status: 'inProgress',
          agentsStates: { 'child-1': { status: 'running', message: null } },
        },
      },
    });
    handler.handle({
      method: 'turn/completed',
      params: {
        threadId: 'thread-1',
        turnId: 'turn-1',
        turn: { id: 'turn-1', status: 'completed' },
      },
    });

    let subagentsSettled = false;
    const waiting = handler.waitForSubagents().then(() => {
      subagentsSettled = true;
    });
    await Promise.resolve();
    expect(subagentsSettled).toBe(false);

    const activity = {
      type: 'subAgentActivity',
      id: 'subagent-completed-child-turn-1',
      kind: 'completed',
      agentThreadId: 'child-1',
      agentPath: '/root/child',
    };
    handler.handle({
      method: 'item/started',
      params: { threadId: 'thread-1', turnId: 'turn-1', item: activity },
    });
    handler.handle({
      method: 'item/completed',
      params: { threadId: 'thread-1', turnId: 'turn-1', item: activity },
    });

    await waiting;
    expect(subagentsSettled).toBe(true);
    expect(handler.consumeIdleCompletions()).toEqual([
      { kind: 'subagent', threadId: 'child-1', status: 'completed' },
    ]);
    /* The activity item is bookkeeping, not a stream part of its own. */
    expect(
      emitted.some(
        event =>
          event.type === 'item.completed' &&
          (event.item as { type?: string } | undefined)?.type ===
            'subAgentActivity',
      ),
    ).toBe(false);
  });

  it('does not count a sub-agent as finished on an idle thread status before it ran', async () => {
    const handler = createAppServerEventHandler({
      stepTracker: createCodexStepTracker({ send: () => {} }),
      emitStreamEvent: () => {},
      emitWarning: vi.fn(),
      emitError: vi.fn(),
    });
    handler.announceThread('thread-1');
    handler.setTurnId('turn-1');
    handler.handle({
      method: 'item/started',
      params: {
        threadId: 'thread-1',
        turnId: 'turn-1',
        item: {
          type: 'collabAgentToolCall',
          id: 'collab-1',
          tool: 'spawnAgent',
          senderThreadId: 'thread-1',
          receiverThreadIds: ['child-1'],
          status: 'inProgress',
          agentsStates: { 'child-1': { status: 'running', message: null } },
        },
      },
    });

    let subagentsSettled = false;
    void handler.waitForSubagents().then(() => {
      subagentsSettled = true;
    });

    /* A freshly spawned thread is idle until its first turn starts. */
    handler.handle({
      method: 'thread/status/changed',
      params: { threadId: 'child-1', status: { type: 'idle' } },
    });
    handler.handle({
      method: 'turn/completed',
      params: {
        threadId: 'thread-1',
        turnId: 'turn-1',
        turn: { id: 'turn-1', status: 'completed' },
      },
    });
    await Promise.resolve();
    expect(subagentsSettled).toBe(false);
    expect(handler.consumeIdleCompletions()).toEqual([]);

    /* Once the child ran and went idle, the turn may finish. */
    handler.handle({
      method: 'thread/status/changed',
      params: { threadId: 'child-1', status: { type: 'active' } },
    });
    handler.handle({
      method: 'thread/status/changed',
      params: { threadId: 'child-1', status: { type: 'idle' } },
    });
    await Promise.resolve();
    expect(subagentsSettled).toBe(true);
  });

  it('tracks a spawn reported only through its started activity', async () => {
    const handler = createAppServerEventHandler({
      stepTracker: createCodexStepTracker({ send: () => {} }),
      emitStreamEvent: () => {},
      emitWarning: vi.fn(),
      emitError: vi.fn(),
    });
    handler.announceThread('thread-1');
    handler.setTurnId('turn-1');

    /*
     * MultiAgentV2 reports a spawn as a `started` activity instead of a
     * `collabAgentToolCall` receiver, so the wait has to start there.
     */
    handler.handle({
      method: 'item/completed',
      params: {
        threadId: 'thread-1',
        turnId: 'turn-1',
        item: {
          type: 'subAgentActivity',
          id: 'subagent-started-1',
          kind: 'started',
          agentThreadId: 'child-1',
          agentPath: '/root/child',
        },
      },
    });
    let subagentsSettled = false;
    const waiting = handler.waitForSubagents().then(() => {
      subagentsSettled = true;
    });
    await Promise.resolve();
    expect(subagentsSettled).toBe(false);

    /* It counts as active, so an idle thread status can end the wait. */
    handler.handle({
      method: 'thread/status/changed',
      params: { threadId: 'child-1', status: { type: 'idle' } },
    });
    await waiting;
    expect(subagentsSettled).toBe(true);
    expect(handler.consumeIdleCompletions()).toEqual([]);
  });

  it('ignores non-terminal subAgentActivity kinds instead of waiting on them', async () => {
    const handler = createAppServerEventHandler({
      stepTracker: createCodexStepTracker({ send: () => {} }),
      emitStreamEvent: () => {},
      emitWarning: vi.fn(),
      emitError: vi.fn(),
    });
    handler.announceThread('thread-1');
    handler.setTurnId('turn-1');

    /*
     * `interacted` and an unknown future kind carry no turn this handler can
     * follow to its end, so they must not open a wait that nothing can end.
     */
    for (const kind of ['interacted', 'futureKind']) {
      handler.handle({
        method: 'item/completed',
        params: {
          threadId: 'thread-1',
          turnId: 'turn-1',
          item: {
            type: 'subAgentActivity',
            id: `subagent-${kind}-1`,
            kind,
            agentThreadId: 'child-1',
            agentPath: '/root/child',
          },
        },
      });
    }
    let subagentsSettled = false;
    void handler.waitForSubagents().then(() => {
      subagentsSettled = true;
    });
    await Promise.resolve();
    expect(subagentsSettled).toBe(true);

    handler.handle({
      method: 'turn/completed',
      params: {
        threadId: 'thread-1',
        turnId: 'turn-1',
        turn: { id: 'turn-1', status: 'completed' },
      },
    });
    expect(handler.consumeIdleCompletions()).toEqual([]);
  });
  it('does not track a child thread that only reports thread/started', async () => {
    const handler = createAppServerEventHandler({
      stepTracker: createCodexStepTracker({ send: () => {} }),
      emitStreamEvent: () => {},
      emitWarning: vi.fn(),
      emitError: vi.fn(),
    });
    handler.announceThread('thread-1');
    handler.setTurnId('turn-1');

    /*
     * Sub-agents are tracked from the collab tool call that spawned them. A
     * child `thread/started` alone must not open a wait, because nothing
     * guarantees that thread's completion is reported on this thread.
     */
    handler.handle({
      method: 'thread/started',
      params: { thread: { id: 'child-1', parentThreadId: 'thread-1' } },
    });
    let subagentsSettled = false;
    void handler.waitForSubagents().then(() => {
      subagentsSettled = true;
    });
    await Promise.resolve();
    expect(subagentsSettled).toBe(true);
    expect(handler.activeChildTurns()).toEqual([]);
  });

  it('queues a command completion only when the turn was waiting for it', async () => {
    const handler = createAppServerEventHandler({
      stepTracker: createCodexStepTracker({ send: () => {} }),
      emitStreamEvent: () => {},
      emitWarning: vi.fn(),
      emitError: vi.fn(),
    });
    handler.announceThread('thread-1');
    handler.setTurnId('turn-1');
    handler.handle({
      method: 'item/started',
      params: {
        threadId: 'thread-1',
        turnId: 'turn-1',
        item: {
          type: 'commandExecution',
          id: 'cmd-1',
          command: 'npm test',
          status: 'inProgress',
        },
      },
    });
    const completedItem = {
      type: 'commandExecution',
      id: 'cmd-1',
      command: 'npm test',
      exitCode: 0,
      aggregatedOutput: 'ok',
      status: 'completed',
    };
    handler.handle({
      method: 'item/completed',
      params: { threadId: 'thread-1', turnId: 'turn-1', item: completedItem },
    });
    handler.handle({
      method: 'turn/completed',
      params: {
        threadId: 'thread-1',
        turnId: 'turn-1',
        turn: { id: 'turn-1', status: 'completed' },
      },
    });
    expect(handler.consumeIdleCompletions()).toEqual([]);

    /* A repeated completion, or one whose item/started never arrived, is ignored. */
    handler.handle({
      method: 'item/completed',
      params: { threadId: 'thread-1', turnId: 'turn-1', item: completedItem },
    });
    handler.handle({
      method: 'item/completed',
      params: {
        threadId: 'thread-1',
        turnId: 'turn-1',
        item: { ...completedItem, id: 'cmd-unseen' },
      },
    });
    expect(handler.consumeIdleCompletions()).toEqual([]);
  });

  it('exposes the running turn of a spawned sub-agent for interrupts', async () => {
    const handler = createAppServerEventHandler({
      stepTracker: createCodexStepTracker({ send: () => {} }),
      emitStreamEvent: () => {},
      emitWarning: vi.fn(),
      emitError: vi.fn(),
    });
    handler.announceThread('thread-1');
    handler.setTurnId('turn-1');
    handler.handle({
      method: 'item/started',
      params: {
        threadId: 'thread-1',
        turnId: 'turn-1',
        item: {
          type: 'collabAgentToolCall',
          id: 'collab-1',
          tool: 'spawnAgent',
          senderThreadId: 'thread-1',
          receiverThreadIds: ['child-1'],
          status: 'inProgress',
          agentsStates: { 'child-1': { status: 'running', message: null } },
        },
      },
    });
    handler.handle({
      method: 'turn/started',
      params: { threadId: 'child-1', turn: { id: 'child-turn-1' } },
    });
    expect(handler.activeChildTurns()).toEqual([
      { threadId: 'child-1', turnId: 'child-turn-1' },
    ]);

    const activity = {
      type: 'subAgentActivity',
      id: 'subagent-completed-child-turn-1',
      kind: 'completed',
      agentThreadId: 'child-1',
      agentPath: '/root/child',
    };
    handler.handle({
      method: 'item/completed',
      params: { threadId: 'thread-1', turnId: 'turn-1', item: activity },
    });
    expect(handler.activeChildTurns()).toEqual([]);
  });
  it('records a spawned thread turn that starts before the collab call names it', async () => {
    const handler = createAppServerEventHandler({
      stepTracker: createCodexStepTracker({ send: () => {} }),
      emitStreamEvent: () => {},
      emitWarning: vi.fn(),
      emitError: vi.fn(),
    });
    handler.announceThread('thread-1');
    handler.setTurnId('turn-1');

    /*
     * Codex creates the child thread and starts its first turn before the
     * spawn call identifies the new thread id, so the running turn is recorded
     * for every non-parent thread and must survive the later tracking.
     */
    handler.handle({
      method: 'turn/started',
      params: { threadId: 'child-1', turn: { id: 'child-turn-1' } },
    });
    handler.handle({
      method: 'item/completed',
      params: {
        threadId: 'thread-1',
        turnId: 'turn-1',
        item: {
          type: 'collabAgentToolCall',
          id: 'collab-1',
          tool: 'spawnAgent',
          senderThreadId: 'thread-1',
          receiverThreadIds: ['child-1'],
          status: 'completed',
          agentsStates: { 'child-1': { status: 'running', message: null } },
        },
      },
    });

    expect(handler.activeChildTurns()).toEqual([
      { threadId: 'child-1', turnId: 'child-turn-1' },
    ]);
  });

  it('stops waiting for a command completion when none arrives in time', async () => {
    vi.useFakeTimers();
    try {
      const emitted: Array<Record<string, unknown>> = [];
      const handler = createAppServerEventHandler({
        stepTracker: createCodexStepTracker({ send: () => {} }),
        emitStreamEvent: event => emitted.push(event),
        emitWarning: vi.fn(),
        emitError: vi.fn(),
      });
      handler.announceThread('thread-1');
      handler.setTurnId('turn-1');
      handler.handle({
        method: 'item/started',
        params: {
          threadId: 'thread-1',
          turnId: 'turn-1',
          item: {
            type: 'commandExecution',
            id: 'cmd-1',
            command: 'npm test',
            status: 'inProgress',
          },
        },
      });
      handler.handle({
        method: 'turn/completed',
        params: {
          threadId: 'thread-1',
          turnId: 'turn-1',
          turn: { id: 'turn-1', status: 'completed' },
        },
      });

      /* The step stays open until the command's completion arrives. */
      expect(emitted.some(event => event.type === 'turn.completed')).toBe(
        false,
      );

      let result: { timedOut: boolean } | undefined;
      void handler
        .waitForCommandExecutions({ timeoutMs: 1_000 })
        .then(value => (result = value));
      await vi.advanceTimersByTimeAsync(1_000);
      expect(result).toEqual({ timedOut: true });
      /* The deferred turn completion is flushed so the step can close. */
      expect(
        emitted.filter(event => event.type === 'turn.completed'),
      ).toHaveLength(1);
      expect(await handler.waitForCommandExecutions()).toEqual({
        timedOut: false,
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not track a spawned sub-agent that finished before the spawn call reported', async () => {
    const handler = createAppServerEventHandler({
      stepTracker: createCodexStepTracker({ send: () => {} }),
      emitStreamEvent: () => {},
      emitWarning: vi.fn(),
      emitError: vi.fn(),
    });
    handler.announceThread('thread-1');
    handler.setTurnId('turn-1');

    /*
     * The child can run and finish before the spawn call that names it lands.
     * Its completion already passed, so tracking it afterwards would wait for a
     * signal that never comes.
     */
    handler.handle({
      method: 'turn/started',
      params: { threadId: 'child-1', turn: { id: 'child-turn-1' } },
    });
    handler.handle({
      method: 'turn/completed',
      params: {
        threadId: 'child-1',
        turn: { id: 'child-turn-1', status: 'completed' },
      },
    });
    handler.handle({
      method: 'item/completed',
      params: {
        threadId: 'thread-1',
        turnId: 'turn-1',
        item: {
          type: 'collabAgentToolCall',
          id: 'collab-1',
          tool: 'spawnAgent',
          senderThreadId: 'thread-1',
          receiverThreadIds: ['child-1'],
          status: 'completed',
          agentsStates: { 'child-1': { status: 'running', message: null } },
        },
      },
    });

    let subagentsSettled = false;
    void handler.waitForSubagents().then(() => {
      subagentsSettled = true;
    });
    await Promise.resolve();
    expect(subagentsSettled).toBe(true);
    expect(handler.activeChildTurns()).toEqual([]);
  });

  it('does not wait on a re-task that only queues work for a finished sub-agent', async () => {
    const handler = createAppServerEventHandler({
      stepTracker: createCodexStepTracker({ send: () => {} }),
      emitStreamEvent: () => {},
      emitWarning: vi.fn(),
      emitError: vi.fn(),
    });
    handler.announceThread('thread-1');
    handler.setTurnId('turn-1');
    handler.handle({
      method: 'item/completed',
      params: {
        threadId: 'thread-1',
        turnId: 'turn-1',
        item: {
          type: 'collabAgentToolCall',
          id: 'collab-1',
          tool: 'spawnAgent',
          senderThreadId: 'thread-1',
          receiverThreadIds: ['child-1'],
          status: 'completed',
          agentsStates: { 'child-1': { status: 'running', message: null } },
        },
      },
    });
    handler.handle({
      method: 'turn/started',
      params: { threadId: 'child-1', turn: { id: 'child-turn-1' } },
    });
    handler.handle({
      method: 'turn/completed',
      params: {
        threadId: 'child-1',
        turn: { id: 'child-turn-1', status: 'completed' },
      },
    });
    expect(handler.consumeIdleCompletions()).toHaveLength(0);

    /*
     * A message that is only queued for the finished agent starts no turn; the
     * call reports the agent's final status, so nothing new can be awaited.
     */
    handler.handle({
      method: 'item/completed',
      params: {
        threadId: 'thread-1',
        turnId: 'turn-1',
        item: {
          type: 'collabAgentToolCall',
          id: 'collab-2',
          tool: 'sendInput',
          senderThreadId: 'thread-1',
          receiverThreadIds: ['child-1'],
          status: 'completed',
          agentsStates: { 'child-1': { status: 'completed', message: null } },
        },
      },
    });

    let subagentsSettled = false;
    void handler.waitForSubagents().then(() => {
      subagentsSettled = true;
    });
    await Promise.resolve();
    expect(subagentsSettled).toBe(true);
    expect(handler.activeChildTurns()).toEqual([]);
  });

  it('waits again when a re-tasked sub-agent starts a turn', async () => {
    const handler = createAppServerEventHandler({
      stepTracker: createCodexStepTracker({ send: () => {} }),
      emitStreamEvent: () => {},
      emitWarning: vi.fn(),
      emitError: vi.fn(),
    });
    handler.announceThread('thread-1');
    handler.setTurnId('turn-1');
    handler.handle({
      method: 'item/completed',
      params: {
        threadId: 'thread-1',
        turnId: 'turn-1',
        item: {
          type: 'collabAgentToolCall',
          id: 'collab-1',
          tool: 'spawnAgent',
          senderThreadId: 'thread-1',
          receiverThreadIds: ['child-1'],
          status: 'completed',
          agentsStates: { 'child-1': { status: 'running', message: null } },
        },
      },
    });
    /* The child finished before the message reached it. */
    handler.handle({
      method: 'turn/completed',
      params: {
        threadId: 'child-1',
        turn: { id: 'child-turn-1', status: 'completed' },
      },
    });
    handler.handle({
      method: 'item/completed',
      params: {
        threadId: 'thread-1',
        turnId: 'turn-1',
        item: {
          type: 'collabAgentToolCall',
          id: 'collab-2',
          tool: 'sendInput',
          senderThreadId: 'thread-1',
          receiverThreadIds: ['child-1'],
          status: 'completed',
          agentsStates: { 'child-1': { status: 'completed', message: null } },
        },
      },
    });
    handler.handle({
      method: 'turn/completed',
      params: {
        threadId: 'thread-1',
        turnId: 'turn-1',
        turn: { id: 'turn-1', status: 'completed' },
      },
    });
    expect(handler.consumeIdleCompletions()).toEqual([]);

    /* The queued task starts a turn, so the agent has work again. */
    handler.handle({
      method: 'turn/started',
      params: { threadId: 'child-1', turn: { id: 'child-turn-2' } },
    });
    let subagentsSettled = false;
    void handler.waitForSubagents().then(() => {
      subagentsSettled = true;
    });
    await Promise.resolve();
    expect(subagentsSettled).toBe(false);

    handler.handle({
      method: 'turn/completed',
      params: {
        threadId: 'child-1',
        turn: { id: 'child-turn-2', status: 'completed' },
      },
    });
    await Promise.resolve();
    expect(subagentsSettled).toBe(true);
    expect(handler.consumeIdleCompletions()).toEqual([
      { kind: 'subagent', threadId: 'child-1', status: 'completed' },
    ]);
  });

  it('does not open a wait for a resume that starts no turn', async () => {
    const handler = createAppServerEventHandler({
      stepTracker: createCodexStepTracker({ send: () => {} }),
      emitStreamEvent: () => {},
      emitWarning: vi.fn(),
      emitError: vi.fn(),
    });
    handler.announceThread('thread-1');
    handler.setTurnId('turn-1');

    /*
     * Resuming an agent only reopens it for later calls; it starts no turn, so
     * waiting for a completion would hold the host turn open forever.
     */
    handler.handle({
      method: 'item/completed',
      params: {
        threadId: 'thread-1',
        turnId: 'turn-1',
        item: {
          type: 'collabAgentToolCall',
          id: 'collab-1',
          tool: 'resumeAgent',
          senderThreadId: 'thread-1',
          receiverThreadIds: ['child-1'],
          status: 'completed',
          agentsStates: {
            'child-1': { status: 'pendingInit', message: null },
          },
        },
      },
    });

    let subagentsSettled = false;
    void handler.waitForSubagents().then(() => {
      subagentsSettled = true;
    });
    await Promise.resolve();
    expect(subagentsSettled).toBe(true);
    expect(handler.activeChildTurns()).toEqual([]);
  });

  it('accumulates usage across the Codex turns of one host turn', async () => {
    const emitted: Array<Record<string, unknown>> = [];
    const handler = createAppServerEventHandler({
      stepTracker: createCodexStepTracker({ send: () => {} }),
      emitStreamEvent: event => emitted.push(event),
      emitWarning: vi.fn(),
      emitError: vi.fn(),
    });
    handler.announceThread('thread-1');

    const sendTurn = (turnId: string, input: number, output: number) => {
      handler.handle({
        method: 'thread/tokenUsage/updated',
        params: {
          threadId: 'thread-1',
          turnId,
          tokenUsage: {
            total: {
              inputTokens: input,
              cachedInputTokens: 0,
              cacheWriteInputTokens: 0,
              outputTokens: output,
            },
            last: {
              inputTokens: input,
              cachedInputTokens: 0,
              cacheWriteInputTokens: 0,
              outputTokens: output,
            },
          },
        },
      });
      handler.handle({
        method: 'turn/completed',
        params: {
          threadId: 'thread-1',
          turnId,
          turn: { id: turnId, status: 'completed' },
        },
      });
    };

    handler.setTurnId('turn-1');
    sendTurn('turn-1', 10, 3);
    handler.beginTurn();
    handler.setTurnId('turn-2');
    sendTurn('turn-2', 7, 5);

    const turnCompleted = emitted.filter(
      event => event.type === 'turn.completed',
    );
    expect(turnCompleted).toEqual([
      { type: 'turn.completed', usage: expect.anything() },
      {
        type: 'turn.completed',
        usage: {
          input_tokens: 17,
          cached_input_tokens: 0,
          cache_write_input_tokens: 0,
          output_tokens: 8,
        },
      },
    ]);
  });
});

function createNativeToolHarness() {
  const emitted: Array<Record<string, unknown>> = [];
  const stepTracker = createCodexStepTracker({
    send: event => emitted.push(event),
  });
  const handler = createAppServerEventHandler({
    stepTracker,
    emitStreamEvent: createEmitStreamEvent({
      send: event => emitted.push(event),
      stepTracker,
      setTurnUsage: () => {},
      setThreadId: () => {},
      emitWarning: vi.fn(),
      emitError: vi.fn(),
    }),
    emitWarning: vi.fn(),
    emitError: vi.fn(),
  });
  handler.announceThread('thread-1');
  handler.setTurnId('turn-1');
  return {
    emitted,
    raw: ({
      threadId = 'thread-1',
      turnId = 'turn-1',
      ...rawItem
    }: Record<string, unknown>) =>
      handler.handle({
        method: 'rawResponseItem/completed',
        params: { threadId, turnId, item: rawItem },
      }),
    item: (typedItem: Record<string, unknown>) =>
      handler.handle({
        method: 'item/completed',
        params: { threadId: 'thread-1', turnId: 'turn-1', item: typedItem },
      }),
    complete: () =>
      handler.handle({
        method: 'turn/completed',
        params: {
          threadId: 'thread-1',
          turnId: 'turn-1',
          turn: { id: 'turn-1', status: 'completed' },
        },
      }),
  };
}

function usageBreakdown({
  input,
  cached,
  output,
}: {
  input: number;
  cached: number;
  output: number;
}): Record<string, number> {
  return {
    totalTokens: input + output,
    inputTokens: input,
    cachedInputTokens: cached,
    cacheWriteInputTokens: 0,
    outputTokens: output,
    reasoningOutputTokens: 0,
  };
}
