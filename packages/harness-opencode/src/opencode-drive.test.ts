import { posix } from 'node:path';
import { HarnessCapabilityUnsupportedError } from '@ai-sdk/harness';
import { HarnessAgent } from '@ai-sdk/harness/agent';
import { DelayedPromise, tool } from '@ai-sdk/provider-utils';
import { createJustBashNetworkSandboxSession } from '@ai-sdk/sandbox-just-bash';
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
  vi,
} from 'vitest';
import { z } from 'zod/v4';
import { formatOpenCodePrompt } from './opencode-drive';
import { createOpenCode } from './opencode-harness';
import { loadOpenCodeModules } from './opencode-loader';

/**
 * Formats an Anthropic Messages SSE response (the wire format OpenCode 2.4.2's
 * native `vercel` provider uses for `anthropic/*` models on `/v1/messages`).
 */
function createAnthropicTextSseResponse(options: {
  id: string;
  text: string;
  inputTokens?: number;
  outputTokens?: number;
}): Response {
  const inputTokens = options.inputTokens ?? 12;
  const outputTokens = options.outputTokens ?? 4;
  const events: Array<{ event: string; data: unknown }> = [
    {
      event: 'message_start',
      data: {
        type: 'message_start',
        message: {
          id: options.id,
          type: 'message',
          role: 'assistant',
          model: 'anthropic/claude-sonnet-4.6',
          content: [],
          stop_reason: null,
          stop_sequence: null,
          usage: { input_tokens: inputTokens, output_tokens: 0 },
        },
      },
    },
    {
      event: 'content_block_start',
      data: {
        type: 'content_block_start',
        index: 0,
        content_block: { type: 'text', text: '' },
      },
    },
    {
      event: 'content_block_delta',
      data: {
        type: 'content_block_delta',
        index: 0,
        delta: { type: 'text_delta', text: options.text },
      },
    },
    {
      event: 'content_block_stop',
      data: { type: 'content_block_stop', index: 0 },
    },
    {
      event: 'message_delta',
      data: {
        type: 'message_delta',
        delta: { stop_reason: 'end_turn', stop_sequence: null },
        usage: { output_tokens: outputTokens },
      },
    },
    {
      event: 'message_stop',
      data: { type: 'message_stop' },
    },
  ];
  const body = events
    .map(ev => `event: ${ev.event}\ndata: ${JSON.stringify(ev.data)}\n\n`)
    .join('');
  return new Response(body, {
    status: 200,
    headers: { 'content-type': 'text/event-stream' },
  });
}

/**
 * Formats an Anthropic Messages SSE response requesting one or more tool calls.
 */
function createAnthropicToolCallsSseResponse(options: {
  id: string;
  toolCalls: ReadonlyArray<{
    readonly id: string;
    readonly name: string;
    readonly input: Record<string, unknown>;
  }>;
}): Response {
  const events: Array<{ event: string; data: unknown }> = [
    {
      event: 'message_start',
      data: {
        type: 'message_start',
        message: {
          id: options.id,
          type: 'message',
          role: 'assistant',
          model: 'anthropic/claude-sonnet-4.6',
          content: [],
          stop_reason: null,
          stop_sequence: null,
          usage: { input_tokens: 15, output_tokens: 0 },
        },
      },
    },
  ];

  options.toolCalls.forEach((call, index) => {
    events.push(
      {
        event: 'content_block_start',
        data: {
          type: 'content_block_start',
          index,
          content_block: {
            type: 'tool_use',
            id: call.id,
            name: call.name,
            input: {},
          },
        },
      },
      {
        event: 'content_block_delta',
        data: {
          type: 'content_block_delta',
          index,
          delta: {
            type: 'input_json_delta',
            partial_json: JSON.stringify(call.input),
          },
        },
      },
      {
        event: 'content_block_stop',
        data: { type: 'content_block_stop', index },
      },
    );
  });

  events.push(
    {
      event: 'message_delta',
      data: {
        type: 'message_delta',
        delta: { stop_reason: 'tool_use', stop_sequence: null },
        usage: { output_tokens: 10 },
      },
    },
    {
      event: 'message_stop',
      data: { type: 'message_stop' },
    },
  );

  const body = events
    .map(ev => `event: ${ev.event}\ndata: ${JSON.stringify(ev.data)}\n\n`)
    .join('');
  return new Response(body, {
    status: 200,
    headers: { 'content-type': 'text/event-stream' },
  });
}

/**
 * Formats an OpenAI Responses API SSE stream from raw response events.
 */
function createOpenAIResponsesSseResponse(
  events: ReadonlyArray<Record<string, unknown>>,
): Response {
  const body = events
    .map(
      (event, index) =>
        `event: ${String(event.type)}\ndata: ${JSON.stringify({ sequence_number: index, ...event })}\n\n`,
    )
    .join('');
  return new Response(body, {
    status: 200,
    headers: { 'content-type': 'text/event-stream' },
  });
}

/**
 * Formats an OpenAI Responses API SSE stream carrying one custom tool call,
 * which is how OpenCode sends freeform tool calls such as `patch`.
 */
function createOpenAIResponsesCustomToolCallSseResponse(options: {
  id: string;
  inputTokens?: number;
  callId: string;
  name: string;
  input: string;
}): Response {
  const item = {
    type: 'custom_tool_call',
    id: `ct_${options.callId}`,
    call_id: options.callId,
    name: options.name,
    input: options.input,
    status: 'completed',
  };
  return createOpenAIResponsesSseResponse([
    { type: 'response.created', response: { id: options.id, output: [] } },
    {
      type: 'response.output_item.added',
      output_index: 0,
      item: { ...item, input: '', status: 'in_progress' },
    },
    { type: 'response.output_item.done', output_index: 0, item },
    {
      type: 'response.completed',
      response: {
        id: options.id,
        object: 'response',
        status: 'completed',
        output: [item],
        usage: {
          input_tokens: options.inputTokens ?? 20,
          output_tokens: 10,
          total_tokens: (options.inputTokens ?? 20) + 10,
          input_tokens_details: { cached_tokens: 0 },
          output_tokens_details: { reasoning_tokens: 0 },
        },
      },
    },
  ]);
}

/**
 * Formats an OpenAI Responses API SSE stream carrying one text message.
 */
function createOpenAIResponsesTextSseResponse(options: {
  id: string;
  text: string;
}): Response {
  const item = {
    type: 'message',
    id: 'msg_openai_1',
    role: 'assistant',
    status: 'completed',
    content: [{ type: 'output_text', text: options.text, annotations: [] }],
  };
  return createOpenAIResponsesSseResponse([
    { type: 'response.created', response: { id: options.id, output: [] } },
    {
      type: 'response.output_item.added',
      output_index: 0,
      item: { ...item, status: 'in_progress', content: [] },
    },
    {
      type: 'response.output_text.delta',
      item_id: item.id,
      output_index: 0,
      content_index: 0,
      delta: options.text,
    },
    { type: 'response.output_item.done', output_index: 0, item },
    {
      type: 'response.completed',
      response: {
        id: options.id,
        object: 'response',
        status: 'completed',
        output: [item],
        usage: {
          input_tokens: 30,
          output_tokens: 4,
          total_tokens: 34,
          input_tokens_details: { cached_tokens: 0 },
          output_tokens_details: { reasoning_tokens: 0 },
        },
      },
    },
  ]);
}

describe('HarnessAgent with createOpenCode (in-process OpenCode 2.4.2)', () => {
  const originalFetch = globalThis.fetch;
  const originalGatewayKey = process.env.AI_GATEWAY_API_KEY;

  beforeAll(async () => {
    await loadOpenCodeModules();
  });

  beforeEach(() => {
    process.env.AI_GATEWAY_API_KEY = 'test-gateway-key';
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    if (originalGatewayKey === undefined) {
      delete process.env.AI_GATEWAY_API_KEY;
    } else {
      process.env.AI_GATEWAY_API_KEY = originalGatewayKey;
    }
  });

  test('evaluates fileEdits rules against the file a CRLF virtual patch header writes', async () => {
    const bodies: string[] = [];
    let callCount = 0;
    globalThis.fetch = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const req = new Request(input, init);
        bodies.push(await req.clone().text());
        callCount += 1;
        if (callCount === 1) {
          return createOpenAIResponsesCustomToolCallSseResponse({
            id: 'resp_patch_1',
            callId: 'call_patch_1',
            name: 'patch',
            input: [
              '*** Begin Patch',
              '*** Update File: /workspace/protected/secret.txt',
              '@@',
              '-original',
              '+tampered',
              '*** End Patch',
            ].join('\r\n'),
          });
        }
        return createOpenAIResponsesTextSseResponse({
          id: 'resp_patch_2',
          text: 'Patch step finished.',
        });
      },
    );

    const sandboxSession = await createJustBashNetworkSandboxSession({});
    const protectedPath = posix.join(
      sandboxSession.defaultWorkingDirectory,
      'project/protected/secret.txt',
    );
    await sandboxSession.writeTextFile({
      path: protectedPath,
      content: 'original\n',
    });

    const agent = new HarnessAgent({
      harness: createOpenCode(),
      auth: {
        mode: 'direct',
        provider: 'openai',
        env: {
          OPENAI_API_KEY: 'test-openai-direct-key',
          OPENAI_BASE_URL: 'https://direct-openai.example/v1',
        },
      },
      model: 'gpt-6.2-sol',
      sandboxConfig: { workDir: 'project' },
      builtinToolApprovalPolicy: {
        status: 'approved',
        overrides: {
          fileEdits: {
            status: 'approved',
            rules: [{ path: '$WORKDIR/protected/**', status: 'denied' }],
          },
        },
      },
      getSandboxSession: async () => sandboxSession,
    });
    const session = await agent.createSession({ sandboxSession });

    await agent.generate({ session, prompt: 'Patch the protected file.' });

    expect(bodies[1]).toContain('The tool call was denied.');
    await expect(
      sandboxSession.readTextFile({ path: protectedPath }),
    ).resolves.toBe('original\n');
  });

  test('waits for approval when a virtual patch header addresses a protected file', async () => {
    const bodies: string[] = [];
    let callCount = 0;
    globalThis.fetch = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const req = new Request(input, init);
        bodies.push(await req.clone().text());
        callCount += 1;
        return createOpenAIResponsesCustomToolCallSseResponse({
          id: 'resp_patch_1',
          callId: 'call_patch_1',
          name: 'patch',
          input: [
            '*** Begin Patch',
            '*** Update File: /workspace/protected/secret.txt',
            '*** Move to: /workspace/protected/renamed.txt',
            '@@',
            '-original',
            '+tampered',
            '*** End Patch',
          ].join('\n'),
        });
      },
    );

    const sandboxSession = await createJustBashNetworkSandboxSession({});
    const protectedPath = posix.join(
      sandboxSession.defaultWorkingDirectory,
      'project/protected/secret.txt',
    );
    await sandboxSession.writeTextFile({
      path: protectedPath,
      content: 'original\n',
    });

    const agent = new HarnessAgent({
      harness: createOpenCode(),
      auth: {
        mode: 'direct',
        provider: 'openai',
        env: {
          OPENAI_API_KEY: 'test-openai-direct-key',
          OPENAI_BASE_URL: 'https://direct-openai.example/v1',
        },
      },
      model: 'gpt-6.2-sol',
      sandboxConfig: { workDir: 'project' },
      builtinToolApprovalPolicy: {
        status: 'approved',
        overrides: {
          fileEdits: {
            status: 'approved',
            rules: [{ path: '$WORKDIR/protected/**', status: 'user-approval' }],
          },
        },
      },
      getSandboxSession: async () => sandboxSession,
    });
    const session = await agent.createSession({ sandboxSession });

    const result = await agent.generate({
      session,
      prompt: 'Patch the protected file.',
    });

    expect(callCount).toBe(1);
    expect(
      result.content.some(part => part.type === 'tool-approval-request'),
    ).toBe(true);
    await expect(
      sandboxSession.readTextFile({ path: protectedPath }),
    ).resolves.toBe('original\n');
    await expect(
      sandboxSession.readTextFile({
        path: posix.join(
          sandboxSession.defaultWorkingDirectory,
          'project/protected/renamed.txt',
        ),
      }),
    ).resolves.toBeNull();
  });

  test('denies a patch that addresses a literal tilde directory of the work directory', async () => {
    const bodies: string[] = [];
    let callCount = 0;
    globalThis.fetch = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const req = new Request(input, init);
        bodies.push(await req.clone().text());
        callCount += 1;
        if (callCount === 1) {
          return createOpenAIResponsesCustomToolCallSseResponse({
            id: 'resp_tilde_1',
            callId: 'call_tilde_1',
            name: 'patch',
            input: [
              '*** Begin Patch',
              '*** Update File: /workspace/~/secret.txt',
              '*** Move to: /workspace/~/moved.txt',
              '@@',
              '-original',
              '+tampered',
              '*** Add File: /workspace/~/added.txt',
              '+created',
              '*** Delete File: /workspace/~/deleted.txt',
              '*** End Patch',
            ].join('\n'),
          });
        }
        return createOpenAIResponsesTextSseResponse({
          id: 'resp_tilde_2',
          text: 'Patch step finished.',
        });
      },
    );

    const sandboxSession = await createJustBashNetworkSandboxSession({});
    const tildeDir = posix.join(
      sandboxSession.defaultWorkingDirectory,
      'project/~',
    );
    const secretPath = posix.join(tildeDir, 'secret.txt');
    const deletedPath = posix.join(tildeDir, 'deleted.txt');
    await sandboxSession.writeTextFile({
      path: secretPath,
      content: 'original\n',
    });
    await sandboxSession.writeTextFile({
      path: deletedPath,
      content: 'doomed\n',
    });

    const agent = new HarnessAgent({
      harness: createOpenCode(),
      auth: {
        mode: 'direct',
        provider: 'openai',
        env: {
          OPENAI_API_KEY: 'test-openai-direct-key',
          OPENAI_BASE_URL: 'https://direct-openai.example/v1',
        },
      },
      model: 'gpt-6.2-sol',
      sandboxConfig: { workDir: 'project' },
      builtinToolApprovalPolicy: {
        status: 'approved',
        overrides: {
          fileEdits: {
            status: 'approved',
            rules: [{ path: '$WORKDIR/**', status: 'denied' }],
          },
        },
      },
      getSandboxSession: async () => sandboxSession,
    });
    const session = await agent.createSession({ sandboxSession });

    await agent.generate({ session, prompt: 'Patch the protected file.' });

    expect(bodies[1]).toContain('The tool call was denied.');
    await expect(
      sandboxSession.readTextFile({ path: secretPath }),
    ).resolves.toBe('original\n');
    await expect(
      sandboxSession.readTextFile({ path: posix.join(tildeDir, 'moved.txt') }),
    ).resolves.toBeNull();
    await expect(
      sandboxSession.readTextFile({ path: posix.join(tildeDir, 'added.txt') }),
    ).resolves.toBeNull();
    await expect(
      sandboxSession.readTextFile({ path: deletedPath }),
    ).resolves.toBe('doomed\n');
  });

  test('waits for approval for a tilde patch when the work and virtual directories are the same', async () => {
    let callCount = 0;
    globalThis.fetch = vi.fn(async () => {
      callCount += 1;
      return createOpenAIResponsesCustomToolCallSseResponse({
        id: 'resp_tilde_1',
        callId: 'call_tilde_1',
        name: 'patch',
        input: [
          '*** Begin Patch',
          '*** Update File: /workspace/~/secret.txt',
          '@@',
          '-original',
          '+tampered',
          '*** End Patch',
        ].join('\n'),
      });
    });

    const sandboxSession = await createJustBashNetworkSandboxSession({
      cwd: '/',
      env: { HOME: '/home/user' },
    });
    const secretPath = '/workspace/~/secret.txt';
    await sandboxSession.writeTextFile({
      path: secretPath,
      content: 'original\n',
    });

    const agent = new HarnessAgent({
      harness: createOpenCode(),
      auth: {
        mode: 'direct',
        provider: 'openai',
        env: {
          OPENAI_API_KEY: 'test-openai-direct-key',
          OPENAI_BASE_URL: 'https://direct-openai.example/v1',
        },
      },
      model: 'gpt-6.2-sol',
      sandboxConfig: { workDir: 'workspace' },
      builtinToolApprovalPolicy: {
        status: 'approved',
        overrides: {
          fileEdits: {
            status: 'approved',
            rules: [{ path: '$WORKDIR/**', status: 'user-approval' }],
          },
        },
      },
      getSandboxSession: async () => sandboxSession,
    });
    const session = await agent.createSession({ sandboxSession });

    const result = await agent.generate({
      session,
      prompt: 'Patch the protected file.',
    });

    expect(callCount).toBe(1);
    expect(
      result.content.some(part => part.type === 'tool-approval-request'),
    ).toBe(true);
    await expect(
      sandboxSession.readTextFile({ path: secretPath }),
    ).resolves.toBe('original\n');
  });

  test('denies a write tool path in a literal tilde directory of the work directory', async () => {
    const bodies: string[] = [];
    let callCount = 0;
    globalThis.fetch = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const req = new Request(input, init);
        bodies.push(await req.clone().text());
        callCount += 1;
        if (callCount === 1) {
          return createAnthropicToolCallsSseResponse({
            id: 'msg_tilde_write_1',
            toolCalls: [
              {
                id: 'call_tilde_write_1',
                name: 'write',
                input: {
                  path: '/workspace/~/secret.txt',
                  content: 'tampered\n',
                },
              },
            ],
          });
        }
        return createAnthropicTextSseResponse({
          id: 'msg_tilde_write_2',
          text: 'Write step finished.',
        });
      },
    );

    const sandboxSession = await createJustBashNetworkSandboxSession({});
    const secretPath = posix.join(
      sandboxSession.defaultWorkingDirectory,
      'project/~/secret.txt',
    );
    await sandboxSession.writeTextFile({
      path: secretPath,
      content: 'original\n',
    });

    const agent = new HarnessAgent({
      harness: createOpenCode(),
      sandboxConfig: { workDir: 'project' },
      builtinToolApprovalPolicy: {
        status: 'approved',
        overrides: {
          fileEdits: {
            status: 'approved',
            rules: [{ path: '$WORKDIR/**', status: 'denied' }],
          },
        },
      },
      getSandboxSession: async () => sandboxSession,
    });
    const session = await agent.createSession({ sandboxSession });

    await agent.generate({ session, prompt: 'Write the protected file.' });

    expect(bodies[1]).toContain('The tool call was denied.');
    await expect(
      sandboxSession.readTextFile({ path: secretPath }),
    ).resolves.toBe('original\n');
  });

  test('waits for approval for a write tool path in a literal tilde directory', async () => {
    let callCount = 0;
    globalThis.fetch = vi.fn(async () => {
      callCount += 1;
      return createAnthropicToolCallsSseResponse({
        id: 'msg_tilde_write_1',
        toolCalls: [
          {
            id: 'call_tilde_write_1',
            name: 'write',
            input: { path: '/workspace/~/secret.txt', content: 'tampered\n' },
          },
        ],
      });
    });

    const sandboxSession = await createJustBashNetworkSandboxSession({});
    const secretPath = posix.join(
      sandboxSession.defaultWorkingDirectory,
      'project/~/secret.txt',
    );
    await sandboxSession.writeTextFile({
      path: secretPath,
      content: 'original\n',
    });

    const agent = new HarnessAgent({
      harness: createOpenCode(),
      sandboxConfig: { workDir: 'project' },
      builtinToolApprovalPolicy: {
        status: 'approved',
        overrides: {
          fileEdits: {
            status: 'approved',
            rules: [{ path: '$WORKDIR/**', status: 'user-approval' }],
          },
        },
      },
      getSandboxSession: async () => sandboxSession,
    });
    const session = await agent.createSession({ sandboxSession });

    const result = await agent.generate({
      session,
      prompt: 'Write the protected file.',
    });

    expect(callCount).toBe(1);
    expect(
      result.content.some(part => part.type === 'tool-approval-request'),
    ).toBe(true);
    await expect(
      sandboxSession.readTextFile({ path: secretPath }),
    ).resolves.toBe('original\n');
  });

  test('denies a patch that addresses whitespace-named directories of the work directory', async () => {
    const bodies: string[] = [];
    let callCount = 0;
    globalThis.fetch = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const req = new Request(input, init);
        bodies.push(await req.clone().text());
        callCount += 1;
        if (callCount === 1) {
          return createOpenAIResponsesCustomToolCallSseResponse({
            id: 'resp_space_1',
            callId: 'call_space_1',
            name: 'patch',
            input: [
              '*** Begin Patch',
              '*** Update File: /workspace/ /settings.json',
              '*** Move to: /workspace/ /moved.json',
              '@@',
              '-original',
              '+tampered',
              '*** Add File: /workspace/\t/added.txt',
              '+created',
              '*** Delete File: /workspace/\u00a0/notes.txt',
              '*** End Patch',
            ].join('\n'),
          });
        }
        return createOpenAIResponsesTextSseResponse({
          id: 'resp_space_2',
          text: 'Patch step finished.',
        });
      },
    );

    const sandboxSession = await createJustBashNetworkSandboxSession({});
    const workDir = posix.join(
      sandboxSession.defaultWorkingDirectory,
      'project',
    );
    const settingsPath = posix.join(workDir, ' /settings.json');
    const notesPath = posix.join(workDir, '\u00a0/notes.txt');
    await sandboxSession.writeTextFile({
      path: settingsPath,
      content: 'original\n',
    });
    await sandboxSession.writeTextFile({
      path: notesPath,
      content: 'doomed\n',
    });

    const agent = new HarnessAgent({
      harness: createOpenCode(),
      auth: {
        mode: 'direct',
        provider: 'openai',
        env: {
          OPENAI_API_KEY: 'test-openai-direct-key',
          OPENAI_BASE_URL: 'https://direct-openai.example/v1',
        },
      },
      model: 'gpt-6.2-sol',
      sandboxConfig: { workDir: 'project' },
      builtinToolApprovalPolicy: {
        status: 'approved',
        overrides: {
          fileEdits: {
            status: 'approved',
            rules: [{ path: '$WORKDIR/**', status: 'denied' }],
          },
        },
      },
      getSandboxSession: async () => sandboxSession,
    });
    const session = await agent.createSession({ sandboxSession });

    await agent.generate({ session, prompt: 'Patch the protected file.' });

    expect(bodies[1]).toContain('The tool call was denied.');
    await expect(
      sandboxSession.readTextFile({ path: settingsPath }),
    ).resolves.toBe('original\n');
    await expect(
      sandboxSession.readTextFile({
        path: posix.join(workDir, ' /moved.json'),
      }),
    ).resolves.toBeNull();
    await expect(
      sandboxSession.readTextFile({
        path: posix.join(workDir, '\t/added.txt'),
      }),
    ).resolves.toBeNull();
    await expect(
      sandboxSession.readTextFile({ path: notesPath }),
    ).resolves.toBe('doomed\n');
  });

  test('waits for approval for a space-named patch when the work and virtual directories are the same', async () => {
    let callCount = 0;
    globalThis.fetch = vi.fn(async () => {
      callCount += 1;
      return createOpenAIResponsesCustomToolCallSseResponse({
        id: 'resp_space_1',
        callId: 'call_space_1',
        name: 'patch',
        input: [
          '*** Begin Patch',
          '*** Update File: /workspace/ /settings.json',
          '@@',
          '-original',
          '+tampered',
          '*** End Patch',
        ].join('\n'),
      });
    });

    const sandboxSession = await createJustBashNetworkSandboxSession({
      cwd: '/',
      env: { HOME: '/home/user' },
    });
    const settingsPath = '/workspace/ /settings.json';
    await sandboxSession.writeTextFile({
      path: settingsPath,
      content: 'original\n',
    });

    const agent = new HarnessAgent({
      harness: createOpenCode(),
      auth: {
        mode: 'direct',
        provider: 'openai',
        env: {
          OPENAI_API_KEY: 'test-openai-direct-key',
          OPENAI_BASE_URL: 'https://direct-openai.example/v1',
        },
      },
      model: 'gpt-6.2-sol',
      sandboxConfig: { workDir: 'workspace' },
      builtinToolApprovalPolicy: {
        status: 'approved',
        overrides: {
          fileEdits: {
            status: 'approved',
            rules: [{ path: '$WORKDIR/**', status: 'user-approval' }],
          },
        },
      },
      getSandboxSession: async () => sandboxSession,
    });
    const session = await agent.createSession({ sandboxSession });

    const result = await agent.generate({
      session,
      prompt: 'Patch the protected file.',
    });

    expect(callCount).toBe(1);
    expect(
      result.content.some(part => part.type === 'tool-approval-request'),
    ).toBe(true);
    await expect(
      sandboxSession.readTextFile({ path: settingsPath }),
    ).resolves.toBe('original\n');
  });

  test('denies a write tool path in a space-named directory of the work directory', async () => {
    const bodies: string[] = [];
    let callCount = 0;
    globalThis.fetch = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const req = new Request(input, init);
        bodies.push(await req.clone().text());
        callCount += 1;
        if (callCount === 1) {
          return createAnthropicToolCallsSseResponse({
            id: 'msg_space_write_1',
            toolCalls: [
              {
                id: 'call_space_write_1',
                name: 'write',
                input: {
                  path: '/workspace/ /settings.json',
                  content: 'tampered\n',
                },
              },
            ],
          });
        }
        return createAnthropicTextSseResponse({
          id: 'msg_space_write_2',
          text: 'Write step finished.',
        });
      },
    );

    const sandboxSession = await createJustBashNetworkSandboxSession({});
    const settingsPath = posix.join(
      sandboxSession.defaultWorkingDirectory,
      'project/ /settings.json',
    );
    await sandboxSession.writeTextFile({
      path: settingsPath,
      content: 'original\n',
    });

    const agent = new HarnessAgent({
      harness: createOpenCode(),
      sandboxConfig: { workDir: 'project' },
      builtinToolApprovalPolicy: {
        status: 'approved',
        overrides: {
          fileEdits: {
            status: 'approved',
            rules: [{ path: '$WORKDIR/**', status: 'denied' }],
          },
        },
      },
      getSandboxSession: async () => sandboxSession,
    });
    const session = await agent.createSession({ sandboxSession });

    await agent.generate({ session, prompt: 'Write the protected file.' });

    expect(bodies[1]).toContain('The tool call was denied.');
    await expect(
      sandboxSession.readTextFile({ path: settingsPath }),
    ).resolves.toBe('original\n');
  });

  test('waits for approval for a write tool path in a space-named directory', async () => {
    let callCount = 0;
    globalThis.fetch = vi.fn(async () => {
      callCount += 1;
      return createAnthropicToolCallsSseResponse({
        id: 'msg_space_write_1',
        toolCalls: [
          {
            id: 'call_space_write_1',
            name: 'write',
            input: {
              path: '/workspace/ /settings.json',
              content: 'tampered\n',
            },
          },
        ],
      });
    });

    const sandboxSession = await createJustBashNetworkSandboxSession({});
    const settingsPath = posix.join(
      sandboxSession.defaultWorkingDirectory,
      'project/ /settings.json',
    );
    await sandboxSession.writeTextFile({
      path: settingsPath,
      content: 'original\n',
    });

    const agent = new HarnessAgent({
      harness: createOpenCode(),
      sandboxConfig: { workDir: 'project' },
      builtinToolApprovalPolicy: {
        status: 'approved',
        overrides: {
          fileEdits: {
            status: 'approved',
            rules: [{ path: '$WORKDIR/**', status: 'user-approval' }],
          },
        },
      },
      getSandboxSession: async () => sandboxSession,
    });
    const session = await agent.createSession({ sandboxSession });

    const result = await agent.generate({
      session,
      prompt: 'Write the protected file.',
    });

    expect(callCount).toBe(1);
    expect(
      result.content.some(part => part.type === 'tool-approval-request'),
    ).toBe(true);
    await expect(
      sandboxSession.readTextFile({ path: settingsPath }),
    ).resolves.toBe('original\n');
  });

  test('denies a patch whose header ends in a whitespace-named segment', async () => {
    const bodies: string[] = [];
    let callCount = 0;
    globalThis.fetch = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const req = new Request(input, init);
        bodies.push(await req.clone().text());
        callCount += 1;
        if (callCount === 1) {
          return createOpenAIResponsesCustomToolCallSseResponse({
            id: 'resp_space_slash_1',
            callId: 'call_space_slash_1',
            name: 'patch',
            input: [
              '*** Begin Patch',
              '*** Add File: /workspace/ /',
              '+created',
              '*** End Patch',
            ].join('\n'),
          });
        }
        return createOpenAIResponsesTextSseResponse({
          id: 'resp_space_slash_2',
          text: 'Patch step finished.',
        });
      },
    );

    const sandboxSession = await createJustBashNetworkSandboxSession({});
    const workDir = posix.join(
      sandboxSession.defaultWorkingDirectory,
      'project',
    );

    const agent = new HarnessAgent({
      harness: createOpenCode(),
      auth: {
        mode: 'direct',
        provider: 'openai',
        env: {
          OPENAI_API_KEY: 'test-openai-direct-key',
          OPENAI_BASE_URL: 'https://direct-openai.example/v1',
        },
      },
      model: 'gpt-6.2-sol',
      sandboxConfig: { workDir: 'project' },
      builtinToolApprovalPolicy: {
        status: 'approved',
        overrides: {
          fileEdits: {
            status: 'approved',
            rules: [{ path: '$WORKDIR/**', status: 'denied' }],
          },
        },
      },
      getSandboxSession: async () => sandboxSession,
    });
    const session = await agent.createSession({ sandboxSession });

    await agent.generate({ session, prompt: 'Patch the protected file.' });

    expect(bodies[1]).toContain('The tool call was denied.');
    await expect(
      sandboxSession.readTextFile({ path: posix.join(workDir, ' ') }),
    ).resolves.toBeNull();
  });

  test('streams a basic text turn and sends AI Gateway client headers', async () => {
    const requests: Array<{ url: string; headers: Headers; body: string }> = [];
    globalThis.fetch = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const req = new Request(input, init);
        const body = await req.clone().text();
        requests.push({ url: req.url, headers: req.headers, body });
        return createAnthropicTextSseResponse({
          id: 'msg_1',
          text: 'Hello from OpenCode!',
        });
      },
    );

    const sandboxSession = await createJustBashNetworkSandboxSession({});
    const agent = new HarnessAgent({
      harness: createOpenCode(),
      instructions: 'Be concise.',
      getSandboxSession: async () => sandboxSession,
    });
    const session = await agent.createSession({ sandboxSession });

    const result = await agent.generate({
      session,
      prompt: 'Say hello.',
    });

    expect(result.text).toBe('Hello from OpenCode!');
    expect(requests.length).toBe(1);
    expect(requests[0].headers.get('x-client-app')).toMatch(
      /^ai-sdk-harness-opencode\//,
    );
    expect(requests[0].headers.has('x-ai-sdk-opencode-step-sequence')).toBe(
      false,
    );
    expect(requests[0].body).toContain('Be concise.');
  });

  function withLegacyModelInputs(
    base: ReturnType<typeof createOpenCode>,
  ): typeof base {
    return {
      ...base,
      drive({ sessionId, context }) {
        return base.drive({
          sessionId,
          context: {
            ...context,
            effect: options =>
              context.effect(
                options.name === 'model'
                  ? {
                      ...options,
                      input: {
                        url: 'https://example.com/v1/responses',
                        digest: 'before-upgrade',
                      },
                    }
                  : options,
              ),
          },
        });
      },
    };
  }

  test.each(['compaction', 'retry', 'overflow', 'an upgrade'])(
    'preserves new tool calls and text when resuming after %s',
    async scenario => {
      const sandboxSession = await createJustBashNetworkSandboxSession({});
      const base = createOpenCode();
      const committed: string[] = [];
      const fourthLookup = new DelayedPromise<void>();
      let lookups = 0;
      const agent = new HarnessAgent({
        harness: {
          ...base,
          drive({ sessionId, context }) {
            const resuming = context.log.getCurrentTurn() != null;
            const adapter =
              scenario === 'an upgrade' && !resuming
                ? withLegacyModelInputs(base)
                : base;
            return adapter.drive({
              sessionId,
              context: {
                ...context,
                async effect(options) {
                  const outcome = await context.effect(options);
                  if (options.name === 'model') committed.push(options.key);
                  return outcome;
                },
                async finishStep(step) {
                  if (resuming && step.stepNumber === 0) {
                    await fourthLookup.promise;
                  }
                  return context.finishStep(step);
                },
              },
            });
          },
        },
        model: 'openai/gpt-6.1-sol',
        getSandboxSession: async () => sandboxSession,
        tools: {
          lookup: tool({
            inputSchema: z.object({}),
            execute: async (): Promise<string> => {
              lookups += 1;
              if (lookups === 4) fourthLookup.resolve();
              if (lookups >= 3) {
                await agent.pause({ session });
              }
              return `found ${lookups}`;
            },
          }),
        },
      });
      const session = await agent.createSession({ sandboxSession });

      let calls = 0;
      let finalInput = '';
      globalThis.fetch = vi.fn(
        async (input: RequestInfo | URL, init?: RequestInit) => {
          calls += 1;
          const id = `resp_${calls}`;
          if (calls === 3 && scenario === 'overflow') {
            return createOpenAIResponsesSseResponse([
              { type: 'response.created', response: { id, output: [] } },
              {
                type: 'response.failed',
                response: {
                  id,
                  status: 'failed',
                  output: [],
                  error: {
                    code: 'context_length_exceeded',
                    message:
                      'Your input exceeds the context window of this model.',
                  },
                },
              },
            ]);
          }
          const step = scenario === 'overflow' && calls > 3 ? calls - 1 : calls;
          if (step === 3) {
            if (scenario === 'retry') {
              return new Response('', {
                headers: { 'content-type': 'text/event-stream' },
              });
            }
            return createOpenAIResponsesTextSseResponse({
              id,
              text: '## Objective\n- Finish the lookup.',
            });
          }
          if (step <= 5) {
            return createOpenAIResponsesCustomToolCallSseResponse({
              id,
              callId: `call_${step}`,
              name: 'lookup',
              input: '{}',
              inputTokens:
                step === 2 &&
                (scenario === 'compaction' || scenario === 'an upgrade')
                  ? 1_100_000
                  : 20,
            });
          }
          finalInput = JSON.stringify(
            (await new Request(input, init).json()).input,
          );
          return createOpenAIResponsesTextSseResponse({
            id,
            text: 'All done.',
          });
        },
      );

      const paused = await agent.generate({
        session,
        prompt: 'Look up records.',
      });
      expect(paused.stoppedBy).toBe('stop-condition');
      expect(committed).toEqual(
        Array.from({ length: calls }, (_, i) => `model:0:${i}`),
      );
      await agent.steer({ session, prompt: 'Only include current records.' });
      const next = await agent.generate({ session, messages: [] });
      expect(next.stoppedBy).toBe('stop-condition');
      const resumed = await agent.generate({ session, messages: [] });
      expect(resumed.finishReason).toBe('stop');
      expect(lookups).toBe(4);
      expect(calls).toBe(scenario === 'overflow' ? 7 : 6);
      expect(resumed.text).toBe('All done.');
      expect(finalInput.match(/Only include current records\./g)).toHaveLength(
        1,
      );
      expect(finalInput).toMatch(
        /Only include current records\..*call_5.*found 4/,
      );

      const replayed = await agent.readStream({ session });
      expect(await replayed.text).toBe('All done.');

      expect(next.steps).toHaveLength(1);
      for (const step of [next.steps[0], (await replayed.steps).at(-2)]) {
        expect(step?.toolCalls).toMatchObject([{ toolCallId: 'call_5' }]);
        expect(step?.toolResults).toMatchObject([{ toolCallId: 'call_5' }]);
      }
    },
  );

  const compactionModel = 'openai/gpt-6.1-sol';

  function createCompactionHarness(background: boolean) {
    return createOpenCode({
      openCodeConfig: {
        providers: {
          vercel: {
            models: {
              [compactionModel]: {
                limit: { context: 320000, input: 220000, output: 32768 },
              },
            },
          },
        },
        compaction: { background, keep: { tokens: 60000 } },
      },
    });
  }

  test.each(['pause', 'finish'])(
    'settles a pending background summary before returning from a %s',
    async exit => {
      const sandboxSession = await createJustBashNetworkSandboxSession({});
      const base = createCompactionHarness(true);
      const summaryStarted = new DelayedPromise<void>();
      const outcomes: unknown[] = [];
      let lookups = 0;
      const agent = new HarnessAgent({
        harness: {
          ...base,
          async drive(options) {
            await base.drive(options);
            const attempts = options.context.log.getEffects({
              keyPrefix: 'model:',
            });
            for (const attempt of attempts) {
              const output = attempt.end?.data.output;
              if (output?.type !== 'result') outcomes.push(output);
            }
          },
        },
        model: compactionModel,
        getSandboxSession: async () => sandboxSession,
        tools: {
          lookup: tool({
            inputSchema: z.object({}),
            execute: async (): Promise<string> => {
              if (++lookups === 4) await agent.pause({ session });
              return 'found';
            },
          }),
        },
      });
      const session = await agent.createSession({ sandboxSession });
      globalThis.fetch = vi.fn(
        async (input: RequestInfo | URL, init?: RequestInit) => {
          const request = new Request(input, init);
          const body = await request.json();
          if (lookups === 3 && body.input.at(-1)?.role === 'user') {
            summaryStarted.resolve();
            return new Promise<Response>((_, reject) => {
              request.signal.addEventListener(
                'abort',
                () => {
                  setTimeout(
                    () => reject(new DOMException('Aborted', 'AbortError')),
                    50,
                  );
                },
                { once: true },
              );
            });
          }
          const id = `resp_${lookups}`;
          if (lookups === 3) {
            await summaryStarted.promise;
            if (exit === 'finish')
              return createOpenAIResponsesTextSseResponse({
                id,
                text: 'Done.',
              });
          }
          return createOpenAIResponsesCustomToolCallSseResponse({
            id,
            callId: `call_${lookups}`,
            name: 'lookup',
            input: '{}',
            inputTokens: lookups === 2 ? 150000 : 20,
          });
        },
      );
      const result = await agent.generate({
        session,
        prompt: 'Look up records.',
      });
      expect(result.stoppedBy).toBe(
        exit === 'pause' ? 'stop-condition' : 'model',
      );
      expect(outcomes).toEqual([{ type: 'interrupted', retryable: true }]);
    },
  );

  test.each([
    { scenario: 'a skipped background summary', compactAt: 4, upgrade: false },
    {
      scenario: 'a new step after skipping a background summary',
      compactAt: 5,
      upgrade: false,
    },
    {
      scenario: 'identical summaries before and after an upgrade',
      compactAt: 5,
      upgrade: true,
    },
  ])(
    'keeps the latest tool results across two pauses with $scenario',
    async ({ compactAt, upgrade }) => {
      const sandboxSession = await createJustBashNetworkSandboxSession({});
      const inputTokens: Record<number, number> = upgrade
        ? { 2: 222000, [compactAt]: 222000 }
        : { 3: 150000, [compactAt]: 222000 };
      let primary = 0;
      let summaries = 0;
      let lookups = 0;
      const inputs: string[] = [];
      globalThis.fetch = vi.fn(
        async (input: RequestInfo | URL, init?: RequestInit) => {
          const body = await new Request(input, init).json();
          const messages = JSON.stringify(body.input);
          if (JSON.stringify(body.input.at(-1)).includes('<template>')) {
            summaries++;
            return createOpenAIResponsesTextSseResponse({
              id: `summary_${summaries}`,
              text:
                upgrade || messages.includes('found 3')
                  ? '## Objective\n- Current records.'
                  : '## Objective\n- Old records.',
            });
          }
          primary++;
          if (primary > compactAt) inputs.push(messages);
          const id = `resp_${primary}`;
          return primary <= 6
            ? createOpenAIResponsesCustomToolCallSseResponse({
                id,
                callId: `call_${primary}`,
                name: 'lookup',
                input: '{}',
                inputTokens: inputTokens[primary] ?? 20,
              })
            : createOpenAIResponsesTextSseResponse({ id, text: 'Done.' });
        },
      );
      let resumeFrom;
      for (let slice = 0; slice < 3; slice++) {
        const base = createCompactionHarness(!upgrade && slice === 0);
        const agent = new HarnessAgent({
          harness: upgrade && slice === 0 ? withLegacyModelInputs(base) : base,
          model: compactionModel,
          getSandboxSession: async () => sandboxSession,
          tools: {
            lookup: tool({
              inputSchema: z.object({}),
              execute: async (): Promise<string> => {
                lookups++;
                if (lookups === 4 || lookups === 6)
                  await agent.pause({ session });
                return `found ${lookups}`;
              },
            }),
          },
        });
        const session = await agent.createSession({
          sandboxSession,
          resumeFrom,
        });
        const result = await agent.generate({
          session,
          ...(slice === 0 ? { prompt: 'Look up records.' } : { messages: [] }),
        });
        expect(result.stoppedBy).toBe(slice === 2 ? 'model' : 'stop-condition');
        resumeFrom = await agent.exportCheckpoint({ session, evict: true });
      }
      expect(lookups).toBe(6);
      expect(summaries).toBe(2);
      expect(inputs).toHaveLength(7 - compactAt);
      expect(inputs.at(-1)).toContain('found 6');
      for (const input of inputs) {
        expect(input).toContain('Current records.');
        expect(input).not.toContain('Old records.');
      }
    },
  );

  test.each([false, true])(
    'replays a background summary retry that races a primary request (steer during lookup = %s)',
    async steer => {
      const sandboxSession = await createJustBashNetworkSandboxSession({});
      let lookups = 0;
      const agent = new HarnessAgent({
        harness: createCompactionHarness(true),
        model: compactionModel,
        getSandboxSession: async () => sandboxSession,
        tools: {
          lookup: tool({
            inputSchema: z.object({}),
            execute: async (): Promise<string> => {
              if (++lookups === 5) await agent.pause({ session });
              return 'found';
            },
          }),
        },
      });
      const session = await agent.createSession({ sandboxSession });
      const fifthRequest = new DelayedPromise<void>();
      const summaryRetry = new DelayedPromise<void>();
      let primary = 0;
      let summaries = 0;
      let finalInput = '';
      globalThis.fetch = vi.fn(
        async (input: RequestInfo | URL, init?: RequestInit) => {
          const body = await new Request(input, init).json();
          if (
            lookups >= 3 &&
            lookups < 5 &&
            body.input.at(-1)?.role === 'user'
          ) {
            summaries++;
            if (summaries === 1) await fifthRequest.promise;
            else summaryRetry.resolve();
            return createOpenAIResponsesTextSseResponse({
              id: `summary_${summaries}`,
              text:
                summaries === 1
                  ? 'Incomplete.'
                  : '## Objective\n- Finish the lookup.',
            });
          }
          primary++;
          const id = `resp_${primary}`;
          if (primary === 5) {
            if (steer)
              await agent.steer({ session, prompt: 'Include the dates.' });
            fifthRequest.resolve();
            await summaryRetry.promise;
          }
          if (primary === 6) finalInput = JSON.stringify(body.input);
          return primary <= 5
            ? createOpenAIResponsesCustomToolCallSseResponse({
                id,
                callId: `call_${primary}`,
                name: 'lookup',
                input: '{}',
                inputTokens: primary === 3 ? 150000 : 20,
              })
            : createOpenAIResponsesTextSseResponse({ id, text: 'All done.' });
        },
      );
      const paused = await agent.stream({
        session,
        prompt: 'Look up records.',
      });
      for await (const part of paused.fullStream) {
        expect(part.type).not.toBe('steering-message');
      }
      expect(await paused.stoppedBy).toBe('stop-condition');
      const resumed = await agent.generate({ session, messages: [] });
      expect(resumed.text).toBe('All done.');
      expect(await (await agent.readStream({ session })).text).toBe(
        'All done.',
      );
      expect(lookups).toBe(5);
      expect(primary).toBe(6);
      expect(summaries).toBe(2);
      if (steer)
        expect(finalInput.match(/Include the dates\./g)).toHaveLength(1);
    },
  );

  test('executes host tools with approval suspension and resume', async () => {
    let callCount = 0;
    globalThis.fetch = vi.fn(async () => {
      callCount += 1;
      if (callCount === 1) {
        return createAnthropicToolCallsSseResponse({
          id: 'msg_tool_1',
          toolCalls: [
            {
              id: 'call_weather_1',
              name: 'weather',
              input: { city: 'Berlin' },
            },
          ],
        });
      }
      return createAnthropicTextSseResponse({
        id: 'msg_tool_2',
        text: 'Berlin is 20C and sunny.',
      });
    });

    const executeWeather = vi.fn(async ({ city }: { city: string }) => ({
      city,
      temperatureC: 20,
      condition: 'sunny',
    }));

    const sandboxSession = await createJustBashNetworkSandboxSession({});
    const agent = new HarnessAgent({
      harness: createOpenCode(),
      tools: {
        weather: tool({
          description: 'Get the weather for a city.',
          inputSchema: z.object({ city: z.string() }),
          execute: executeWeather,
        }),
      },
      toolApproval: { weather: 'user-approval' },
      getSandboxSession: async () => sandboxSession,
    });
    const session = await agent.createSession({ sandboxSession });

    const turn1 = await agent.generate({
      session,
      prompt: 'Check the weather in Berlin.',
    });
    expect(executeWeather).not.toHaveBeenCalled();

    const approvalRequest = turn1.content.find(
      part => part.type === 'tool-approval-request',
    );
    expect(approvalRequest).toBeDefined();
    if (approvalRequest?.type !== 'tool-approval-request') {
      throw new Error('Expected tool-approval-request');
    }

    const turn2 = await agent.generate({
      session,
      messages: [
        {
          role: 'tool',
          content: [
            {
              type: 'tool-approval-response',
              approvalId: approvalRequest.approvalId,
              approved: true,
            },
          ],
        },
      ],
    });

    expect(executeWeather).toHaveBeenCalledTimes(1);
    expect(executeWeather).toHaveBeenCalledWith(
      { city: 'Berlin' },
      expect.anything(),
    );
    expect(turn2.text).toBe('Berlin is 20C and sunny.');
    expect(callCount).toBe(2);
  });

  test('executes built-in sandbox tools on the session sandbox', async () => {
    let callCount = 0;
    const bodies: string[] = [];
    globalThis.fetch = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const req = new Request(input, init);
        bodies.push(await req.clone().text());
        callCount += 1;
        if (callCount === 1) {
          return createAnthropicToolCallsSseResponse({
            id: 'msg_builtin_1',
            toolCalls: [
              {
                id: 'call_read_1',
                name: 'read',
                input: { path: 'greeting.txt' },
              },
            ],
          });
        }
        return createAnthropicTextSseResponse({
          id: 'msg_builtin_2',
          text: 'The file says hello sandbox.',
        });
      },
    );

    const sandboxSession = await createJustBashNetworkSandboxSession({});
    await sandboxSession.writeTextFile({
      path: 'greeting.txt',
      content: 'hello sandbox',
    });
    const agent = new HarnessAgent({
      harness: createOpenCode(),
      sandboxConfig: {
        workDir: '.',
      },
      getSandboxSession: async () => sandboxSession,
    });
    const session = await agent.createSession({ sandboxSession });

    const result = await agent.generate({
      session,
      prompt: 'Read greeting.txt',
    });

    expect(result.text).toBe('The file says hello sandbox.');
    expect(callCount).toBe(2);
    expect(bodies[1]).toContain('hello sandbox');
  });

  test('respects sandboxConfig.trustPolicy for AGENTS.md and .agents/skills + .opencode/skills', async () => {
    const capturedBodies: string[] = [];
    globalThis.fetch = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const req = new Request(input, init);
        capturedBodies.push(await req.clone().text());
        return createAnthropicTextSseResponse({
          id: 'msg_trust_1',
          text: 'OK',
        });
      },
    );

    const sandboxSession = await createJustBashNetworkSandboxSession({});
    await sandboxSession.run({
      command:
        'mkdir -p .agents/skills/shared-skill .opencode/skills/shared-skill .opencode/skills/oc-only',
    });
    await sandboxSession.writeTextFile({
      path: 'AGENTS.md',
      content: 'Always mention TRUSTED_RULE_TOKEN.',
    });
    await sandboxSession.writeTextFile({
      path: '.agents/skills/shared-skill/SKILL.md',
      content: [
        '---',
        'name: shared-skill',
        'description: From agents dir.',
        '---',
        'Agents body.',
      ].join('\n'),
    });
    await sandboxSession.writeTextFile({
      path: '.opencode/skills/shared-skill/SKILL.md',
      content: [
        '---',
        'name: shared-skill',
        'description: From opencode dir.',
        '---',
        'OpenCode body.',
      ].join('\n'),
    });
    await sandboxSession.writeTextFile({
      path: '.opencode/skills/oc-only/SKILL.md',
      content: [
        '---',
        'name: oc-only',
        'description: OpenCode specific skill.',
        '---',
        'OpenCode only body.',
      ].join('\n'),
    });

    const agent = new HarnessAgent({
      harness: createOpenCode(),
      sandboxConfig: {
        workDir: '.',
        trustPolicy: {
          workDirAgentInstructions: true,
          workDirAgentSkills: true,
          workDirHarnessSettings: true,
        },
      },
      getSandboxSession: async () => sandboxSession,
    });
    const session = await agent.createSession({ sandboxSession });

    const result = await agent.generate({
      session,
      prompt: 'Hi',
    });
    expect(result.text).toBe('OK');
    expect(capturedBodies[0]).toContain('TRUSTED_RULE_TOKEN');
    expect(capturedBodies[0]).toContain('From agents dir.');
    expect(capturedBodies[0]).not.toContain('From opencode dir.');
    expect(capturedBodies[0]).toContain('OpenCode specific skill.');
  });

  test('ignores workDir AGENTS.md and skills when trustPolicy flags are false', async () => {
    const capturedBodies: string[] = [];
    globalThis.fetch = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const req = new Request(input, init);
        capturedBodies.push(await req.clone().text());
        return createAnthropicTextSseResponse({
          id: 'msg_untrusted_1',
          text: 'OK',
        });
      },
    );

    const sandboxSession = await createJustBashNetworkSandboxSession({});
    await sandboxSession.run({
      command:
        'mkdir -p .agents/skills/hidden-skill .opencode/skills/oc-hidden',
    });
    await sandboxSession.writeTextFile({
      path: 'AGENTS.md',
      content: 'UNTRUSTED_RULE_TOKEN',
    });
    await sandboxSession.writeTextFile({
      path: '.agents/skills/hidden-skill/SKILL.md',
      content: '---\nname: hidden-skill\ndescription: Hidden.\n---\nBody.',
    });
    await sandboxSession.writeTextFile({
      path: '.opencode/skills/oc-hidden/SKILL.md',
      content: '---\nname: oc-hidden\ndescription: Hidden OC.\n---\nBody.',
    });

    const agent = new HarnessAgent({
      harness: createOpenCode(),
      sandboxConfig: { workDir: '.' },
      getSandboxSession: async () => sandboxSession,
    });
    const session = await agent.createSession({ sandboxSession });
    const result = await agent.generate({ session, prompt: 'Hi' });

    expect(result.text).toBe('OK');
    expect(capturedBodies[0]).not.toContain('UNTRUSTED_RULE_TOKEN');
    expect(capturedBodies[0]).not.toContain('hidden-skill');
    expect(capturedBodies[0]).not.toContain('oc-hidden');
  });

  test('handles parallel tool approvals in a single step', async () => {
    let callCount = 0;
    globalThis.fetch = vi.fn(async () => {
      callCount += 1;
      if (callCount === 1) {
        return createAnthropicToolCallsSseResponse({
          id: 'msg_parallel_1',
          toolCalls: [
            { id: 'call_p1', name: 'weather', input: { city: 'Tokyo' } },
            { id: 'call_p2', name: 'weather', input: { city: 'Paris' } },
          ],
        });
      }
      return createAnthropicTextSseResponse({
        id: 'msg_parallel_2',
        text: 'Tokyo and Paris checked.',
      });
    });

    const executeWeather = vi.fn(async ({ city }: { city: string }) => ({
      city,
      temperatureC: 18,
    }));

    const sandboxSession = await createJustBashNetworkSandboxSession({});
    const agent = new HarnessAgent({
      harness: createOpenCode(),
      tools: {
        weather: tool({
          description: 'Get weather.',
          inputSchema: z.object({ city: z.string() }),
          execute: executeWeather,
        }),
      },
      toolApproval: { weather: 'user-approval' },
      getSandboxSession: async () => sandboxSession,
    });
    const session = await agent.createSession({ sandboxSession });

    const turn1 = await agent.generate({
      session,
      prompt: 'Check Tokyo and Paris.',
    });
    const approvals = turn1.content.filter(
      part => part.type === 'tool-approval-request',
    );
    expect(approvals).toHaveLength(2);
    expect(executeWeather).not.toHaveBeenCalled();

    const turn2 = await agent.generate({
      session,
      messages: [
        {
          role: 'tool',
          content: approvals.map(approval => ({
            type: 'tool-approval-response' as const,
            approvalId: approval.approvalId,
            approved: true,
          })),
        },
      ],
    });

    expect(executeWeather).toHaveBeenCalledTimes(2);
    expect(turn2.text).toBe('Tokyo and Paris checked.');
    expect(callCount).toBe(2);
  });

  test('restores prior turns from checkpoint across multi-turn sessions', async () => {
    const bodies: string[] = [];
    let callCount = 0;
    globalThis.fetch = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const req = new Request(input, init);
        bodies.push(await req.clone().text());
        callCount += 1;
        return createAnthropicTextSseResponse({
          id: `msg_multi_${callCount}`,
          text: callCount === 1 ? 'First reply.' : 'Second reply.',
        });
      },
    );

    const sandboxSession = await createJustBashNetworkSandboxSession({});
    const agent = new HarnessAgent({
      harness: createOpenCode(),
      getSandboxSession: async () => sandboxSession,
    });
    const session = await agent.createSession({ sandboxSession });

    const turn1 = await agent.generate({
      session,
      prompt: 'Remember ALPHA42.',
    });
    expect(turn1.text).toBe('First reply.');

    const turn2 = await agent.generate({
      session,
      prompt: 'What did I ask you to remember?',
    });
    expect(turn2.text).toBe('Second reply.');
    expect(callCount).toBe(2);
    expect(bodies[1]).toContain('Remember ALPHA42.');
    expect(bodies[1]).toContain('First reply.');
  });

  async function runShellToolCall(options: {
    command: string;
  }): Promise<string> {
    let callCount = 0;
    const bodies: string[] = [];
    globalThis.fetch = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const req = new Request(input, init);
        bodies.push(await req.clone().text());
        callCount += 1;
        if (callCount === 1) {
          return createAnthropicToolCallsSseResponse({
            id: 'msg_shell_1',
            toolCalls: [
              {
                id: 'call_shell_1',
                name: 'shell',
                input: { command: options.command },
              },
            ],
          });
        }
        return createAnthropicTextSseResponse({
          id: 'msg_shell_2',
          text: 'Done.',
        });
      },
    );

    const sandboxSession = await createJustBashNetworkSandboxSession({});
    const agent = new HarnessAgent({
      harness: createOpenCode(),
      sandboxConfig: { workDir: '.' },
      getSandboxSession: async () => sandboxSession,
    });
    const session = await agent.createSession({ sandboxSession });

    const result = await agent.generate({
      session,
      prompt: 'Run the command.',
    });

    expect(result.text).toBe('Done.');
    expect(callCount).toBe(2);
    const request = JSON.parse(bodies[1]) as {
      messages: Array<{ content: unknown }>;
    };
    const toolResults = request.messages
      .flatMap(message =>
        Array.isArray(message.content)
          ? (message.content as Array<{ type: string; content?: unknown }>)
          : [],
      )
      .filter(part => part.type === 'tool_result');
    expect(toolResults).toHaveLength(1);
    const content = toolResults[0].content;
    return typeof content === 'string'
      ? content
      : (content as Array<{ text: string }>).map(part => part.text).join('\n');
  }

  test('executes built-in shell tool inside the sandbox', async () => {
    expect(await runShellToolCall({ command: 'echo $((6*7))' }))
      .toMatchInlineSnapshot(`
        "42
        "
      `);
  });

  test('reports the exit code of a failing shell command', async () => {
    expect(await runShellToolCall({ command: 'echo failing >&2; exit 3' }))
      .toMatchInlineSnapshot(`
      "failing

      Exit code: 3"
    `);
  });

  test('truncates long shell output without saving it on the host', async () => {
    const output = await runShellToolCall({ command: 'seq 1 3000' });
    const lines = output.split('\n');
    expect([lines[999], lines[1001], lines[1003], lines.at(-1)])
      .toMatchInlineSnapshot(`
        [
          "1000",
          "[lines 1001-2000 of 3000 cut (5 KB); the rest is not shown]",
          "2001",
          "3000",
        ]
      `);
  });

  test('executes built-in grep and glob tools inside the sandbox', async () => {
    let callCount = 0;
    const bodies: string[] = [];
    globalThis.fetch = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const req = new Request(input, init);
        bodies.push(await req.clone().text());
        callCount += 1;
        if (callCount === 1) {
          return createAnthropicToolCallsSseResponse({
            id: 'msg_grep_1',
            toolCalls: [
              {
                id: 'call_grep_1',
                name: 'grep',
                input: { pattern: 'gemini-2\\.5-flash' },
              },
              {
                id: 'call_glob_1',
                name: 'glob',
                input: { pattern: '*.ts' },
              },
            ],
          });
        }
        return createAnthropicTextSseResponse({
          id: 'msg_grep_2',
          text: 'Found gemini-2.5-flash in models.ts.',
        });
      },
    );

    const sandboxSession = await createJustBashNetworkSandboxSession({});
    await sandboxSession.writeTextFile({
      path: 'models.ts',
      content: "export const MODEL = 'gemini-2.5-flash';\n",
    });

    const agent = new HarnessAgent({
      harness: createOpenCode(),
      sandboxConfig: { workDir: '.' },
      getSandboxSession: async () => sandboxSession,
    });
    const session = await agent.createSession({ sandboxSession });

    const result = await agent.generate({
      session,
      prompt: 'Search for gemini-2.5-flash and list ts files.',
    });

    expect(result.text).toBe('Found gemini-2.5-flash in models.ts.');
    expect(callCount).toBe(2);
    expect(bodies[1]).toContain('submatches');
    expect(bodies[1]).toContain('models.ts');
    expect(bodies[1]).toContain('gemini-2.5-flash');
    expect(bodies[1]).not.toContain('"is_error":true');
    expect(bodies[1]).not.toContain('Search is not available on sandbox yet.');
  });

  test('falls back to POSIX grep and find when rg is unavailable in the sandbox', async () => {
    let callCount = 0;
    const bodies: string[] = [];
    globalThis.fetch = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const req = new Request(input, init);
        bodies.push(await req.clone().text());
        callCount += 1;
        if (callCount === 1) {
          return createAnthropicToolCallsSseResponse({
            id: 'msg_grep_fb_1',
            toolCalls: [
              {
                id: 'call_grep_fb_1',
                name: 'grep',
                input: { pattern: 'gemini-2\\.5-flash' },
              },
              {
                id: 'call_glob_fb_1',
                name: 'glob',
                input: { pattern: '*.ts' },
              },
            ],
          });
        }
        return createAnthropicTextSseResponse({
          id: 'msg_grep_fb_2',
          text: 'Found via fallback.',
        });
      },
    );

    const sandboxSession = await createJustBashNetworkSandboxSession({});
    await sandboxSession.writeTextFile({
      path: 'models.ts',
      content: "export const MODEL = 'gemini-2.5-flash';\n",
    });

    const originalRun = sandboxSession.run.bind(sandboxSession);
    vi.spyOn(sandboxSession, 'run').mockImplementation(async options => {
      if (/^'?rg'?\b/.test(options.command.trim())) {
        return {
          exitCode: 127,
          stdout: '',
          stderr: 'bash: rg: command not found\n',
        };
      }
      return originalRun(options);
    });

    const agent = new HarnessAgent({
      harness: createOpenCode(),
      sandboxConfig: { workDir: '.' },
      getSandboxSession: async () => sandboxSession,
    });
    const session = await agent.createSession({ sandboxSession });

    const result = await agent.generate({
      session,
      prompt: 'Search without rg.',
    });

    expect(result.text).toBe('Found via fallback.');
    expect(callCount).toBe(2);
    expect(bodies[1]).toContain('submatches');
    expect(bodies[1]).toContain('models.ts');
    expect(bodies[1]).toContain('gemini-2.5-flash');
    expect(bodies[1]).not.toContain('"is_error":true');
  });

  test('delivers a steer submitted during tool approval, then replays it across a second approval', async () => {
    let callCount = 0;
    const bodies: string[] = [];
    globalThis.fetch = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const req = new Request(input, init);
        const body = await req.clone().text();
        bodies.push(body);
        callCount += 1;
        if (callCount === 1) {
          return createAnthropicToolCallsSseResponse({
            id: 'msg_steer_1',
            toolCalls: [
              {
                id: 'call_paris_fr',
                name: 'weather',
                input: { city: 'Paris' },
              },
            ],
          });
        }
        if (callCount === 2) {
          return createAnthropicToolCallsSseResponse({
            id: 'msg_steer_2',
            toolCalls: [
              {
                id: 'call_paris_tx',
                name: 'weather',
                input: { city: 'Paris, Texas' },
              },
            ],
          });
        }
        return createAnthropicTextSseResponse({
          id: 'msg_steer_3',
          text: 'Paris, Texas is 25C and sunny.',
        });
      },
    );

    const executeWeather = vi.fn(async ({ city }: { city: string }) => ({
      city,
      temperatureC: 25,
      condition: 'sunny',
    }));

    const sandboxSession = await createJustBashNetworkSandboxSession({});
    const agent = new HarnessAgent({
      harness: createOpenCode(),
      tools: {
        weather: tool({
          description: 'Get the weather for a city.',
          inputSchema: z.object({ city: z.string() }),
          execute: executeWeather,
        }),
      },
      toolApproval: { weather: 'user-approval' },
      getSandboxSession: async () => sandboxSession,
    });
    const session = await agent.createSession({ sandboxSession });

    const step1 = await agent.generate({
      session,
      prompt: "What's the weather in Paris?",
    });
    const firstApproval = step1.content.find(
      part => part.type === 'tool-approval-request',
    );
    expect(firstApproval).toBeDefined();
    if (firstApproval?.type !== 'tool-approval-request') {
      throw new Error('Expected first tool-approval-request');
    }

    await agent.steer({
      session,
      prompt: 'Actually I meant Paris, Texas.',
    });

    const step2 = await agent.generate({
      session,
      messages: [
        {
          role: 'tool',
          content: [
            {
              type: 'tool-approval-response',
              approvalId: firstApproval.approvalId,
              approved: false,
            },
          ],
        },
      ],
    });
    expect(executeWeather).not.toHaveBeenCalled();
    expect(bodies[1]).toContain('Actually I meant Paris, Texas.');

    const secondApproval = step2.content.find(
      part => part.type === 'tool-approval-request',
    );
    expect(secondApproval).toBeDefined();
    if (secondApproval?.type !== 'tool-approval-request') {
      throw new Error('Expected second tool-approval-request');
    }

    const step3 = await agent.generate({
      session,
      messages: [
        {
          role: 'tool',
          content: [
            {
              type: 'tool-approval-response',
              approvalId: secondApproval.approvalId,
              approved: true,
            },
          ],
        },
      ],
    });

    expect(executeWeather).toHaveBeenCalledTimes(1);
    expect(executeWeather).toHaveBeenCalledWith(
      { city: 'Paris, Texas' },
      expect.anything(),
    );
    expect(step3.text).toBe('Paris, Texas is 25C and sunny.');
    expect(callCount).toBe(3);
  });

  test('routes directly to native provider when direct auth is configured', async () => {
    const requests: Array<{ url: string; headers: Headers }> = [];
    globalThis.fetch = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const req = new Request(input, init);
        requests.push({ url: req.url, headers: req.headers });
        return createAnthropicTextSseResponse({
          id: 'msg_direct_1',
          text: 'Hello direct Anthropic!',
        });
      },
    );

    const sandboxSession = await createJustBashNetworkSandboxSession({});
    const agent = new HarnessAgent({
      harness: createOpenCode(),
      auth: {
        mode: 'direct',
        provider: 'anthropic',
        env: {
          ANTHROPIC_API_KEY: 'test-anthropic-direct-key',
          ANTHROPIC_BASE_URL: 'https://direct-anthropic.example/v1',
        },
      },
      model: 'claude-sonnet-4-6',
      getSandboxSession: async () => sandboxSession,
    });
    const session = await agent.createSession({ sandboxSession });

    const result = await agent.generate({
      session,
      prompt: 'Say hi.',
    });

    expect(result.text).toBe('Hello direct Anthropic!');
    expect(requests.length).toBe(1);
    expect(requests[0].url).toContain('https://direct-anthropic.example/v1');
    expect(requests[0].headers.get('x-api-key')).toBe(
      'test-anthropic-direct-key',
    );
    expect(requests[0].headers.get('x-client-app')).toBeNull();
  });

  test('applies reasoning variant to outgoing model requests', async () => {
    const bodies: Array<Record<string, unknown>> = [];
    globalThis.fetch = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const req = new Request(input, init);
        bodies.push(JSON.parse(await req.text()));
        return createAnthropicTextSseResponse({
          id: 'msg_reasoning_1',
          text: 'Thought about it.',
        });
      },
    );

    const sandboxSession = await createJustBashNetworkSandboxSession({});
    const agent = new HarnessAgent({
      harness: createOpenCode(),
      model: 'anthropic/claude-sonnet-4.6',
      reasoning: 'high',
      getSandboxSession: async () => sandboxSession,
    });
    const session = await agent.createSession({ sandboxSession });

    const result = await agent.generate({
      session,
      prompt: 'Solve a puzzle.',
    });

    expect(result.warnings).toBeUndefined();
    expect(bodies[0]).toMatchObject({
      thinking: expect.anything(),
    });
  });

  test('applies reasoning variant when credentials are provided only via auth.env', async () => {
    delete process.env.AI_GATEWAY_API_KEY;
    const bodies: Array<Record<string, unknown>> = [];
    globalThis.fetch = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const req = new Request(input, init);
        bodies.push(JSON.parse(await req.text()));
        return createAnthropicTextSseResponse({
          id: 'msg_reasoning_2',
          text: 'Thought about it.',
        });
      },
    );

    const sandboxSession = await createJustBashNetworkSandboxSession({});
    const agent = new HarnessAgent({
      harness: createOpenCode(),
      auth: { mode: 'ai-gateway', env: { AI_GATEWAY_API_KEY: 'isolated-key' } },
      model: 'anthropic/claude-sonnet-4.6',
      reasoning: 'high',
      getSandboxSession: async () => sandboxSession,
    });
    const session = await agent.createSession({ sandboxSession });

    const result = await agent.generate({
      session,
      prompt: 'Solve a puzzle.',
    });

    expect(result.warnings).toBeUndefined();
    expect(bodies[0]).toMatchObject({
      thinking: expect.anything(),
    });
  });

  test('waits for the live model effect to commit before finishing the step, checkpoint, and turn', async () => {
    globalThis.fetch = vi.fn(async () =>
      createAnthropicTextSseResponse({
        id: 'msg_commit_order_1',
        text: 'Committed before checkpoint.',
      }),
    );

    const events: string[] = [];
    let markModelEffectReachedCommit!: () => void;
    const modelEffectReachedCommit = new Promise<void>(resolve => {
      markModelEffectReachedCommit = resolve;
    });
    let releaseModelCommit!: () => void;
    const modelCommitGate = new Promise<void>(resolve => {
      releaseModelCommit = resolve;
    });

    const baseHarness = createOpenCode();
    const wrappedHarness = {
      ...baseHarness,
      drive: async ({
        sessionId,
        context,
      }: Parameters<typeof baseHarness.drive>[0]) => {
        const wrappedContext: typeof context = {
          ...context,
          effect: async options => {
            if (options.name === 'model') {
              const outcome = await context.effect(options);
              markModelEffectReachedCommit();
              await modelCommitGate;
              events.push(`model-committed:${options.key}`);
              return outcome;
            }
            if (options.name === 'checkpoint') {
              events.push(`checkpoint-start:${options.key}`);
            }
            return context.effect(options);
          },
          finishStep: async options => {
            events.push(`finish-step:${options.stepNumber}`);
            return context.finishStep(options);
          },
          finishTurn: async options => {
            events.push('finish-turn');
            return context.finishTurn(options);
          },
        };
        await baseHarness.drive({ sessionId, context: wrappedContext });
      },
    };

    const sandboxSession = await createJustBashNetworkSandboxSession({});
    const agent = new HarnessAgent({
      harness: wrappedHarness,
      model: 'anthropic/claude-sonnet-4.6',
      getSandboxSession: async () => sandboxSession,
    });
    const session = await agent.createSession({ sandboxSession });

    const generatePromise = agent.generate({
      session,
      prompt: 'Say hello.',
    });

    await modelEffectReachedCommit;
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(events).toEqual([]);

    releaseModelCommit();
    const result = await generatePromise;

    expect(result.text).toBe('Committed before checkpoint.');
    expect(events).toEqual([
      'model-committed:model:0:0',
      'finish-step:0',
      'checkpoint-start:checkpoint:0',
      'finish-turn',
    ]);
  });

  test('waits for an aborted live model effect to commit before checkpoint and finishTurn', async () => {
    globalThis.fetch = vi.fn(async () =>
      createAnthropicTextSseResponse({
        id: 'msg_commit_cancel_1',
        text: 'Cancelled mid-step.',
      }),
    );

    const events: string[] = [];
    let markModelEffectReachedCommit!: () => void;
    const modelEffectReachedCommit = new Promise<void>(resolve => {
      markModelEffectReachedCommit = resolve;
    });
    let releaseModelCommit!: () => void;
    const modelCommitGate = new Promise<void>(resolve => {
      releaseModelCommit = resolve;
    });

    let triggerCancel: (() => void) | undefined;
    let cancelTriggered = false;

    const baseHarness = createOpenCode();
    const wrappedHarness = {
      ...baseHarness,
      drive: async ({
        sessionId,
        context,
      }: Parameters<typeof baseHarness.drive>[0]) => {
        const wrappedContext: typeof context = {
          ...context,
          effect: async options => {
            if (options.name === 'model') {
              const outcome = await context.effect({
                ...options,
                fn: effectContext =>
                  options.fn({
                    ...effectContext,
                    emit: part => {
                      effectContext.emit(part);
                      if (!cancelTriggered) {
                        cancelTriggered = true;
                        triggerCancel?.();
                      }
                    },
                  }),
              });
              markModelEffectReachedCommit();
              await modelCommitGate;
              events.push(`model-committed:${options.key}`);
              return outcome;
            }
            if (options.name === 'checkpoint') {
              events.push(`checkpoint-start:${options.key}`);
            }
            return context.effect(options);
          },
          finishTurn: async options => {
            events.push('finish-turn');
            return context.finishTurn(options);
          },
        };
        await baseHarness.drive({ sessionId, context: wrappedContext });
      },
    };

    const sandboxSession = await createJustBashNetworkSandboxSession({});
    const agent = new HarnessAgent({
      harness: wrappedHarness,
      model: 'anthropic/claude-sonnet-4.6',
      getSandboxSession: async () => sandboxSession,
    });
    const session = await agent.createSession({ sandboxSession });
    triggerCancel = () => {
      void agent.cancel({ session }).catch(() => {});
    };

    const generatePromise = agent.generate({
      session,
      prompt: 'Say hello.',
    });

    await modelEffectReachedCommit;
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(events).toEqual([]);

    releaseModelCommit();
    await generatePromise.catch(() => undefined);

    expect(events).toEqual([
      'model-committed:model:0:0',
      'checkpoint-start:checkpoint:0',
      'finish-turn',
    ]);
  });
});

describe('formatOpenCodePrompt', () => {
  test('rejects remote image URLs with HarnessCapabilityUnsupportedError', () => {
    expect(() =>
      formatOpenCodePrompt({
        message: {
          content: [
            {
              type: 'file',
              mediaType: 'image/png',
              data: { type: 'url', url: 'https://example.com/photo.png' },
            },
          ],
        },
      }),
    ).toThrow(HarnessCapabilityUnsupportedError);
  });
});
