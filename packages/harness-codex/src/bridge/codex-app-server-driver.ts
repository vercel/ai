import {
  convertHarnessToolModelOutput,
  type BridgeTurn,
} from '@ai-sdk/harness/bridge';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import type { StartMessage } from '../codex-bridge-protocol';
import { resolveCodexBuiltinToolPolicy } from './codex-tool-filtering';
import {
  CodexAppServerClient,
  type CodexAppServerRequest,
} from './codex-app-server-client';
import {
  createAppServerEventHandler,
  type AppServerBackgroundCompletion,
  type AppServerTurnResult,
} from './create-app-server-event-handler';
import type { CodexStepTracker } from './codex-step-tracker';
import type { CodexEvent } from './create-emit-stream-event';
import { isDeepStrictEqual } from 'node:util';
import {
  assertTrustedApplyPatchHook,
  createTrustedApplyPatchHook,
  toTomlInline,
} from './codex-tool-filtering-hook';

type Emit = (message: Record<string, unknown>) => void;

const CODEX_CLI_PATH = fileURLToPath(
  new URL('./node_modules/@openai/codex/bin/codex.js', import.meta.url),
);
const BACKGROUND_TERMINAL_POLL_INTERVAL_MS = 1_000;

type RunTurnOptions = {
  start: StartMessage;
  turn: BridgeTurn;
  emit: Emit;
  workdir: string;
  threadId: string | undefined;
  codexModel: string | undefined;
  codexConfig: Record<string, unknown>;
  stepTracker: CodexStepTracker;
  emitStreamEvent: (event: CodexEvent) => void;
};

type ActiveTurn = {
  threadId: string | undefined;
  turnId: string | undefined;
  handler: ReturnType<typeof createAppServerEventHandler>;
  dynamicTools: ReturnType<typeof createDynamicTools>;
  options: RunTurnOptions;
  fail(error: unknown): void;
};

export function createCodexAppServerRuntime(): {
  runTurn(options: RunTurnOptions): Promise<void>;
  close(): Promise<void>;
} {
  let client: CodexAppServerClient | undefined;
  let loadedThreadId: string | undefined;
  /*
   * The model Codex reported in the `thread/start` / `thread/resume` response
   * for the loaded thread, keyed by the model the bridge requested. Turns on an
   * already-loaded thread skip those requests, so the reported model is reused
   * while the requested model is unchanged.
   */
  let loadedThreadModel:
    | { requestedModel: string | undefined; modelId: string | undefined }
    | undefined;
  let loadedConfig: Record<string, unknown> | undefined;
  let activeTurn: ActiveTurn | undefined;

  const close = async (): Promise<void> => {
    const previous = client;
    client = undefined;
    loadedThreadId = undefined;
    loadedThreadModel = undefined;
    loadedConfig = undefined;
    await previous?.close();
  };

  const runTurn = async (options: RunTurnOptions): Promise<void> => {
    const { start, turn, emit, workdir, threadId, codexModel } = options;
    const { codexConfig, providerCliOverrides } = splitModelProviderConfig(
      options.codexConfig,
    );
    if (activeTurn != null) throw new Error('A Codex turn is already active.');
    const toolPolicy = resolveCodexBuiltinToolPolicy({
      builtinToolFiltering: start.builtinToolFiltering,
      webSearch: start.webSearch,
    });
    const trustedHook = toolPolicy.denyApplyPatchWithHook
      ? createTrustedApplyPatchHook({ codexConfig })
      : undefined;
    const nextConfig = {
      ...(trustedHook?.threadConfig ?? codexConfig),
      web_search: toolPolicy.webSearchMode,
      ...(toolPolicy.disabled.bash || toolPolicy.disabled.view_image
        ? {
            features: {
              ...asRecord(codexConfig.features),
              ...(toolPolicy.disabled.bash ? { shell_tool: false } : {}),
              ...(toolPolicy.disabled.view_image ? { view_image: false } : {}),
            },
          }
        : {}),
    };
    const cliOverrides = [
      ...providerCliOverrides,
      ...(trustedHook?.cliOverrides ?? []),
    ];
    const processConfig = {
      thread: nextConfig,
      cliOverrides,
    };
    if (client != null && !isDeepStrictEqual(loadedConfig, processConfig)) {
      await close();
    }
    const handler = createAppServerEventHandler({
      stepTracker: options.stepTracker,
      emitStreamEvent: options.emitStreamEvent,
      emitWarning: turn.emitWarning,
      emitError: turn.emitError,
    });
    const dynamicTools = createDynamicTools(start.tools ?? []);
    let rejectProtocolFailure: (error: unknown) => void = () => {};
    const protocolFailure = new Promise<never>((_, reject) => {
      rejectProtocolFailure = reject;
    });
    const currentTurn: ActiveTurn = {
      threadId,
      turnId: undefined,
      handler,
      dynamicTools,
      options,
      fail: rejectProtocolFailure,
    };
    activeTurn = currentTurn;
    let initialized = false;
    if (client == null) {
      const created = new CodexAppServerClient({
        executable: process.execPath,
        args: createCodexAppServerArgs({ cliOverrides }),
        cwd: workdir,
        env: process.env,
        onNotification: notification => {
          if (client !== created || activeTurn == null) return;
          const params = asRecord(notification.params);
          if (
            notification.method === 'turn/started' &&
            params?.threadId === activeTurn.threadId &&
            activeTurn.turnId == null
          ) {
            const turnId = asRecord(params?.turn)?.id;
            if (typeof turnId === 'string') activeTurn.turnId = turnId;
          }
          activeTurn.handler.handle(notification);
        },
        onRequest: request => {
          const active = activeTurn;
          const params = asRecord(request.params);
          if (
            client !== created ||
            active == null ||
            params?.threadId !== active.threadId ||
            params?.turnId !== active.turnId ||
            active.turnId == null
          ) {
            return Promise.reject(
              new Error(
                'Codex app-server requested a tool for an inactive turn.',
              ),
            );
          }
          return handleAppServerRequest({
            request,
            dynamicTools: active.dynamicTools,
            emit: active.options.emit,
            requestToolResult: active.options.turn.requestToolResult,
            stepTracker: active.options.stepTracker,
          }).catch(error => {
            active.fail(error);
            throw error;
          });
        },
        onStderr: text => {
          const message = text.trim();
          if (message.length > 0) {
            activeTurn?.options.turn.bridgeLog({
              level: 'debug',
              subsystem: 'codex.app-server.stderr',
              message,
            });
          }
        },
      });
      client = created;
      loadedConfig = processConfig;
      initialized = true;
    }
    const runningClient = client;
    const clientFailure = runningClient.waitUntilFailure();
    const exitFailure = runningClient
      .waitUntilExit()
      .then(({ code, signal }) => {
        throw new Error(
          `Codex app-server exited before the turn completed (code ${code ?? 'null'}, signal ${signal ?? 'null'}).`,
        );
      });
    let removeAbortListener = () => {};
    const abortFailure = new Promise<never>((_, reject) => {
      const onAbort = () => {
        if (currentTurn.threadId != null && currentTurn.turnId != null) {
          void runningClient
            .request({
              method: 'turn/interrupt',
              params: {
                threadId: currentTurn.threadId,
                turnId: currentTurn.turnId,
              },
            })
            .catch(() => {});
        }
        reject(
          turn.abortSignal.reason ?? new DOMException('Aborted', 'AbortError'),
        );
      };
      if (turn.abortSignal.aborted) onAbort();
      else {
        turn.abortSignal.addEventListener('abort', onAbort, { once: true });
        removeAbortListener = () =>
          turn.abortSignal.removeEventListener('abort', onAbort);
      }
    });
    const raceWithProcess = <T>({ operation }: { operation: Promise<T> }) =>
      Promise.race([
        operation,
        abortFailure,
        protocolFailure,
        clientFailure,
        exitFailure,
      ]);
    const waitForBackgroundTerminals = async (): Promise<void> => {
      while (true) {
        const response = await raceWithProcess({
          operation: runningClient.request({
            method: 'thread/backgroundTerminals/list',
            params: { threadId: currentTurn.threadId!, limit: 1 },
          }),
        });
        const terminals = asRecord(response)?.data;
        if (!Array.isArray(terminals)) {
          throw new Error(
            'Codex app-server thread/backgroundTerminals/list returned an invalid response.',
          );
        }
        if (terminals.length === 0) return;
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          await raceWithProcess({
            operation: new Promise<void>(resolve => {
              timer = setTimeout(resolve, BACKGROUND_TERMINAL_POLL_INTERVAL_MS);
            }),
          });
        } finally {
          clearTimeout(timer);
        }
      }
    };
    let stopSteering = () => {};
    const steeringStopped = new Promise<void>(resolve => {
      stopSteering = resolve;
    });
    const userMessageLoop = async () => {
      for await (const message of turn.experimental_userMessages) {
        try {
          const response = await Promise.race([
            raceWithProcess({
              operation: runningClient.request({
                method: 'turn/steer',
                params: {
                  threadId: currentTurn.threadId!,
                  expectedTurnId: currentTurn.turnId!,
                  clientUserMessageId: message.messageId,
                  input: [
                    { type: 'text', text: message.text, text_elements: [] },
                  ],
                },
              }),
            }),
            steeringStopped.then(() => {
              throw new Error(
                'The Codex turn ended before accepting the user message.',
              );
            }),
          ]);
          if (asRecord(response)?.turnId !== currentTurn.turnId) {
            throw new Error(
              'Codex app-server turn/steer returned an unexpected turn ID.',
            );
          }
          message.accept();
        } catch (error) {
          message.reject(error);
        }
      }
    };
    let keepClient = false;
    try {
      if (initialized) {
        await raceWithProcess({
          operation: runningClient.initialize({
            clientName: 'ai-sdk-harness-codex',
            clientVersion: '1',
          }),
        });
      }
      if (start.restartThread && loadedThreadId != null) {
        await raceWithProcess({
          operation: runningClient.request({
            method: 'thread/unsubscribe',
            params: { threadId: loadedThreadId },
          }),
        });
        loadedThreadId = undefined;
        loadedThreadModel = undefined;
      }
      if (trustedHook != null) {
        const hooks = await raceWithProcess({
          operation: runningClient.request({
            method: 'hooks/list',
            params: {},
          }),
        });
        assertTrustedApplyPatchHook({ response: hooks, hook: trustedHook });
      }
      const threadMethod = threadId == null ? 'thread/start' : 'thread/resume';
      if (loadedThreadId !== threadId || threadId == null) {
        const threadResponse = await raceWithProcess({
          operation: runningClient.request({
            method: threadMethod,
            params:
              threadId == null
                ? {
                    ...createThreadParams({
                      start,
                      workdir,
                      codexModel,
                      codexConfig: nextConfig,
                    }),
                    dynamicTools: dynamicTools.specs,
                    experimentalRawEvents: true,
                  }
                : {
                    threadId,
                    ...createThreadParams({
                      start,
                      workdir,
                      codexModel,
                      codexConfig: nextConfig,
                    }),
                    excludeTurns: true,
                  },
          }),
        });
        assertCodexThreadPermissions({
          response: threadResponse,
          method: threadMethod,
        });
        currentTurn.threadId = readNestedString({
          value: threadResponse,
          path: ['thread', 'id'],
          method: threadMethod,
        });
        loadedThreadId = currentTurn.threadId;
        loadedThreadModel = {
          requestedModel: codexModel,
          modelId: readOptionalString(asRecord(threadResponse)?.model),
        };
      }
      handler.announceThread(currentTurn.threadId!);
      const threadModel = loadedThreadModel;
      const streamStartModelId =
        threadModel != null &&
        threadModel.requestedModel === codexModel &&
        threadModel.modelId != null
          ? threadModel.modelId
          : codexModel;
      emit({
        type: 'stream-start',
        ...(streamStartModelId ? { modelId: streamStartModelId } : {}),
      });
      void userMessageLoop();
      let nextPrompt: string | undefined;
      while (true) {
        if (nextPrompt != null) {
          handler.beginTurn();
        }
        currentTurn.turnId = undefined;
        const turnResponse = await raceWithProcess({
          operation: runningClient.request({
            method: 'turn/start',
            params: createTurnParams({
              threadId: currentTurn.threadId!,
              start,
              codexModel,
              disableEnvironments: toolPolicy.disableEnvironments,
              ...(nextPrompt == null ? {} : { promptOverride: nextPrompt }),
            }),
          }),
        });
        currentTurn.turnId = readNestedString({
          value: turnResponse,
          path: ['turn', 'id'],
          method: 'turn/start',
        });
        handler.setTurnId(currentTurn.turnId);
        const result = await raceWithProcess({
          operation: handler.waitForCompletion(),
        });
        if (result.status !== 'completed') {
          keepClient = true;
          assertSuccessfulTurn(result);
        }
        /*
         * Codex reports turn completion while background terminals or spawned
         * sub-agents started by the turn may still be running. Keep the host
         * turn open until running work completes; if any completions landed
         * while Codex was idle, send one follow-up `turn/start` on the same
         * thread so the agent can report the final outcome.
         */
        await Promise.all([
          waitForBackgroundTerminals(),
          raceWithProcess({ operation: handler.waitForCommandExecutions() }),
          raceWithProcess({ operation: handler.waitForSubagents() }),
        ]);
        const completions = handler.consumeIdleCompletions();
        if (completions.length === 0) break;
        nextPrompt = formatBackgroundCompletionsPrompt({ completions });
      }
      keepClient = true;
    } catch (error) {
      if (turn.abortSignal.aborted && currentTurn.turnId != null) {
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          keepClient = await Promise.race([
            handler.waitForCompletion().then(() => true),
            new Promise<boolean>(resolve => {
              timer = setTimeout(() => resolve(false), 5_000);
            }),
            clientFailure.then(
              () => false,
              () => false,
            ),
          ]);
        } finally {
          clearTimeout(timer);
        }
      }
      throw error;
    } finally {
      turn.experimental_userMessages.close();
      stopSteering();
      removeAbortListener();
      if (activeTurn === currentTurn) activeTurn = undefined;
      if (!keepClient) await close();
    }
  };

  return { runTurn, close };
}

export function createCodexAppServerArgs({
  cliOverrides = [],
}: {
  cliOverrides?: string[];
} = {}): string[] {
  return [
    CODEX_CLI_PATH,
    '--config',
    'sandbox_mode="danger-full-access"',
    '--config',
    'approval_policy="never"',
    ...cliOverrides.flatMap(override => ['--config', override]),
    'app-server',
    '--stdio',
  ];
}

/*
 * Codex app-server admits turn input only when a thread's provider matches
 * the provider resolved from process-level configuration, which ignores
 * per-thread config overrides. Provider selection and definitions therefore
 * go on the app-server command line so threads and process agree.
 */
export function splitModelProviderConfig(
  codexConfig: Record<string, unknown>,
): {
  codexConfig: Record<string, unknown>;
  providerCliOverrides: string[];
} {
  const {
    model_provider: modelProvider,
    model_providers: modelProviders,
    ...threadConfig
  } = codexConfig;
  return {
    codexConfig: threadConfig,
    providerCliOverrides: [
      ...(modelProvider === undefined
        ? []
        : [`model_provider=${toTomlInline(modelProvider)}`]),
      ...(modelProviders === undefined
        ? []
        : [`model_providers=${toTomlInline(modelProviders)}`]),
    ],
  };
}

export function createThreadParams({
  start,
  workdir,
  codexModel,
  codexConfig,
}: {
  start: StartMessage;
  workdir: string;
  codexModel: string | undefined;
  codexConfig: Record<string, unknown>;
}): Record<string, unknown> {
  /*
   * Codex app-server does not expose an option to skip reading project
   * configuration. Project configuration is trust-gated, but the full-access
   * permissions below can grant project trust automatically. Repository hooks
   * still require separate per-hook trust before execution, so this is an
   * accepted limitation rather than complete project configuration isolation.
   */
  return {
    ...(codexModel == null ? {} : { model: codexModel }),
    cwd: workdir,
    approvalPolicy: 'never',
    sandbox: 'danger-full-access',
    config: {
      ...codexConfig,
      web_search:
        codexConfig.web_search ?? (start.webSearch ? 'live' : 'disabled'),
    },
  };
}

export function createTurnParams({
  threadId,
  start,
  codexModel,
  disableEnvironments = false,
  promptOverride,
}: {
  threadId: string;
  start: StartMessage;
  codexModel: string | undefined;
  disableEnvironments?: boolean;
  promptOverride?: string;
}): Record<string, unknown> {
  return {
    threadId,
    ...(disableEnvironments ? { environments: [] } : {}),
    input:
      promptOverride != null
        ? [{ type: 'text', text: promptOverride, text_elements: [] }]
        : typeof start.prompt === 'string'
          ? [{ type: 'text', text: start.prompt, text_elements: [] }]
          : start.prompt.map(part =>
              part.type === 'text'
                ? { type: 'text', text: part.text, text_elements: [] }
                : {
                    type: 'image',
                    url: `data:${part.mediaType};base64,${part.data}`,
                  },
            ),
    approvalPolicy: 'never',
    sandboxPolicy: {
      type: 'externalSandbox',
      networkAccess: 'enabled',
    },
    ...(codexModel == null ? {} : { model: codexModel }),
    ...(start.reasoningEffort == null ? {} : { effort: start.reasoningEffort }),
    ...(start.responseFormat?.type === 'json' &&
    start.responseFormat.schema != null
      ? { outputSchema: start.responseFormat.schema }
      : {}),
  };
}

export function assertCodexThreadPermissions({
  response,
  method,
}: {
  response: unknown;
  method: string;
}): void {
  const value = asRecord(response);
  const sandbox = asRecord(value?.sandbox);
  if (
    value?.approvalPolicy !== 'never' ||
    sandbox?.type !== 'dangerFullAccess'
  ) {
    throw new Error(
      `Codex app-server ${method} did not disable approvals and its platform sandbox.`,
    );
  }
}

/**
 * Codex only accepts deferred dynamic tools inside a namespace, so deferred
 * tools are grouped under this one.
 */
const DEFERRED_TOOLS_NAMESPACE = 'host_tools';

export function createDynamicTools(
  tools: ReadonlyArray<{
    name: string;
    description?: string;
    inputSchema?: unknown;
    deferLoading?: boolean;
  }>,
): {
  specs: Array<Record<string, unknown>>;
  originalNameByAlias: ReadonlyMap<string, string>;
} {
  const validOriginalNames = new Set(
    tools.map(tool => tool.name).filter(isValidDynamicToolName),
  );
  const usedAliases = new Set<string>();
  const originalNameByAlias = new Map<string, string>();
  const specs: Array<Record<string, unknown>> = [];
  const deferredSpecs: Array<Record<string, unknown>> = [];
  tools.forEach((tool, index) => {
    let alias = tool.name;
    if (!isValidDynamicToolName(alias) || usedAliases.has(alias)) {
      const digest = createHash('sha256')
        .update(tool.name)
        .digest('hex')
        .slice(0, 16);
      const base = `ai_sdk_tool_${digest}`;
      alias = base;
      let suffix = index;
      while (usedAliases.has(alias) || validOriginalNames.has(alias)) {
        alias = `${base}_${suffix++}`;
      }
    }
    usedAliases.add(alias);
    originalNameByAlias.set(alias, tool.name);
    const spec = {
      type: 'function',
      name: alias,
      description: tool.description ?? '',
      inputSchema: tool.inputSchema ?? {},
    };
    if (tool.deferLoading === true) {
      deferredSpecs.push({ ...spec, deferLoading: true });
    } else {
      specs.push(spec);
    }
  });
  if (deferredSpecs.length > 0) {
    specs.push({
      type: 'namespace',
      name: DEFERRED_TOOLS_NAMESPACE,
      description: 'Host tools, loaded on demand through tool search.',
      tools: deferredSpecs,
    });
  }
  return { specs, originalNameByAlias };
}

function isValidDynamicToolName(name: string): boolean {
  return (
    name.length > 0 &&
    name.length <= 128 &&
    /^[a-zA-Z0-9_-]+$/.test(name) &&
    name !== 'mcp' &&
    !name.startsWith('mcp__')
  );
}

export async function handleAppServerRequest({
  request,
  dynamicTools,
  emit,
  requestToolResult,
  stepTracker,
}: {
  request: CodexAppServerRequest;
  dynamicTools: ReturnType<typeof createDynamicTools>;
  emit: Emit;
  requestToolResult: BridgeTurn['requestToolResult'];
  stepTracker: CodexStepTracker;
}): Promise<unknown> {
  if (request.method !== 'item/tool/call') {
    throw new Error(
      `Codex app-server requested unsupported method '${request.method}'.`,
    );
  }
  const params = asRecord(request.params);
  if (
    params == null ||
    typeof params.callId !== 'string' ||
    typeof params.tool !== 'string'
  ) {
    throw new Error('Codex app-server sent an invalid dynamic tool request.');
  }
  const originalToolName = dynamicTools.originalNameByAlias.get(params.tool);
  if (originalToolName == null) {
    throw new Error(
      `Codex app-server requested unknown dynamic tool '${params.tool}'.`,
    );
  }
  emit({
    type: 'tool-call',
    toolCallId: params.callId,
    toolName: originalToolName,
    input: JSON.stringify(params.arguments ?? {}),
    providerExecuted: false,
  });
  const callId = params.callId;
  stepTracker.awaitHostInput({ itemId: callId });
  const result = await requestToolResult(callId).finally(() =>
    stepTracker.resolveHostInput({ itemId: callId }),
  );
  emit({
    type: 'tool-result',
    toolCallId: params.callId,
    toolName: originalToolName,
    result: result.output ?? null,
    isError: result.isError === true,
  });
  if (result.toolResult != null) {
    const converted = convertHarnessToolModelOutput({
      output: result.toolResult.output,
    });
    return {
      contentItems: converted.content.map(part =>
        part.type === 'text'
          ? { type: 'inputText', text: part.text }
          : {
              type: 'inputImage',
              imageUrl: `data:${part.mediaType};base64,${part.data}`,
            },
      ),
      success: result.isError !== true && !converted.isError,
    };
  }
  return {
    contentItems: [
      { type: 'inputText', text: serializeToolOutput(result.output) },
    ],
    success: result.isError !== true,
  };
}

function serializeToolOutput(output: unknown): string {
  if (typeof output === 'string') return output;
  try {
    return JSON.stringify(output) ?? String(output);
  } catch {
    return String(output);
  }
}

function readNestedString({
  value,
  path,
  method,
}: {
  value: unknown;
  path: string[];
  method: string;
}): string {
  let current: unknown = value;
  for (const segment of path) current = asRecord(current)?.[segment];
  if (typeof current !== 'string' || current.length === 0) {
    throw new Error(`Codex app-server ${method} returned an invalid response.`);
  }
  return current;
}

function assertSuccessfulTurn(result: AppServerTurnResult): void {
  if (result.status === 'completed') return;
  if (result.status === 'interrupted') {
    throw new DOMException('Codex turn was interrupted.', 'AbortError');
  }
  throw new Error(
    result.error ?? `Codex turn ended with status '${result.status}'.`,
  );
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value != null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function readOptionalString(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

const BACKGROUND_OUTPUT_TAIL_LINES = 20;
const BACKGROUND_OUTPUT_TAIL_CHARS = 2_000;

function formatOutputTail(output: string): string {
  const trimmed = output.trim();
  if (trimmed.length === 0) return '';
  const tailLines = trimmed
    .split('\n')
    .slice(-BACKGROUND_OUTPUT_TAIL_LINES)
    .join('\n');
  return tailLines.length > BACKGROUND_OUTPUT_TAIL_CHARS
    ? tailLines.slice(-BACKGROUND_OUTPUT_TAIL_CHARS)
    : tailLines;
}

function formatBackgroundCompletionsPrompt({
  completions,
}: {
  completions: ReadonlyArray<AppServerBackgroundCompletion>;
}): string {
  const sections = completions.map(completion => {
    if (completion.kind === 'command_execution') {
      const exitLabel =
        completion.exitCode == null ? 'unknown' : String(completion.exitCode);
      const commandLabel =
        completion.command.length > 0 ? ` \`${completion.command}\`` : '';
      const tail = formatOutputTail(completion.output);
      return [
        `- Background terminal ${completion.itemId}${commandLabel} finished (status: ${completion.status}, exitCode: ${exitLabel}).`,
        ...(tail.length > 0 ? [`Output tail:\n${tail}`] : []),
      ].join('\n');
    }
    const resultText =
      completion.message != null && completion.message.trim().length > 0
        ? formatOutputTail(completion.message)
        : '';
    return [
      `- Sub-agent ${completion.threadId} finished (status: ${completion.status}).`,
      ...(resultText.length > 0 ? [`Result:\n${resultText}`] : []),
    ].join('\n');
  });

  return [
    'Background work started during this turn has finished while the thread was idle. Review the results and provide a concise response:',
    ...sections,
  ].join('\n\n');
}
