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

    // 3. Re-tasking the previously settled child re-opens waiting until child finishes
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
        output: 'deferred output',
        status: 'completed',
      },
      {
        kind: 'subagent',
        threadId: 'child-1',
        status: 'completed',
        message: undefined,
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

  it('keeps waiting when the agent hands a finished sub-agent another task', async () => {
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
      method: 'turn/completed',
      params: {
        threadId: 'thread-1',
        turnId: 'turn-1',
        turn: { id: 'turn-1', status: 'completed' },
      },
    });

    const completed = {
      type: 'subAgentActivity',
      id: 'subagent-completed-1',
      kind: 'completed',
      agentThreadId: 'child-1',
      agentPath: '/root/child',
    };
    handler.handle({
      method: 'item/completed',
      params: { threadId: 'thread-1', turnId: 'turn-1', item: completed },
    });
    expect(handler.consumeIdleCompletions()).toHaveLength(1);

    handler.handle({
      method: 'item/completed',
      params: {
        threadId: 'thread-1',
        turnId: 'turn-1',
        item: {
          type: 'subAgentActivity',
          id: 'subagent-interacted-1',
          kind: 'interacted',
          agentThreadId: 'child-1',
          agentPath: '/root/child',
        },
      },
    });
    let subagentsSettled = false;
    void handler.waitForSubagents().then(() => {
      subagentsSettled = true;
    });
    await Promise.resolve();
    expect(subagentsSettled).toBe(false);
    expect(handler.consumeIdleCompletions()).toEqual([]);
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
