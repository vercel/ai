import {
  runBridge,
  type BridgeEvent,
  type BridgeTurn,
} from '@ai-sdk/harness/bridge';
import { randomUUID } from 'node:crypto';
import { mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { argv, env as procEnv } from 'node:process';
import { isDeepStrictEqual } from 'node:util';
import { pathToFileURL } from 'node:url';
import type {
  OpenCodeBuiltinToolName,
  StartMessage,
} from '../opencode-bridge-protocol';

import {
  createOpencodeClient,
  createOpencodeServer,
} from '@opencode-ai/sdk/v2';
import {
  createOpenCodeHostInputTracker,
  type OpenCodeHostInputTracker,
} from './opencode-host-input-tracker';
import {
  createTranslationState,
  emitOpenCodeStreamStart,
  getOpenCodeEventSessionId,
  openCodeMessageInfoFromValue,
  type TranslationState,
  unwrapOpenCodeEvent,
} from './opencode-events';
import {
  createAssistantSnapshotBaseline,
  isAssistantSnapshotAfterBaseline,
  type AssistantSnapshotBaseline,
} from './opencode-context-fallback';
import { createEmitStreamEvent, stringValue } from './create-emit-stream-event';
import { mapOpenCodeFinishReason } from './opencode-finish-step';
import { configureOpenCodePath } from './opencode-path';
import { resolveOpenCodeInstructions } from './opencode-project-isolation';
import { configureOpenCodeServerAuth } from './opencode-server-auth';
import {
  addUsage,
  defaultUsage,
  extractSessionTokens,
  mapUsage,
  subtractSessionTokens,
  type HarnessUsage,
  type OpenCodeTokenUsage,
} from './opencode-usage';
import {
  asOpenCodeObject,
  type OpenCodeEvent,
  type OpenCodeObject,
} from './opencode-types';
import { startAuthorizedToolRelay, type ToolRelay } from './tool-relay';
import {
  openCodeQuestionKey,
  toHarnessQuestionsInput,
  toOpenCodeQuestionResponse,
  type OpenCodeQuestionRequest,
} from './question-tool';
import { toOpenCodePromptParts } from './opencode-prompt';
import {
  areOpenCodePermissionPathsTrusted,
  areOpenCodePermissionPathsWriteProtected,
  type PermissionToolCall,
} from './permission-paths';

type Emit = (msg: Record<string, unknown>) => void;
/* Resolves once the approval request has been sent to the host. */
type EmitApprovalRequest = (
  msg: Record<string, unknown>,
) => void | Promise<void>;

type OpenCodeClient = ReturnType<typeof createOpencodeClient>;
type OpenCodeServer = Awaited<ReturnType<typeof createOpencodeServer>>;

type RuntimeState = {
  server?: OpenCodeServer;
  client?: OpenCodeClient;
  sessionId?: string;
  relay?: ToolRelay;
  openCodeConfig?: Record<string, unknown>;
  permissionMode?: StartMessage['permissionMode'];
  inactiveBuiltinToolNames?: StartMessage['inactiveBuiltinToolNames'];
  toolNames: Set<string>;
  mcpToolPrefixes: Set<string>;
};

type CommonBuiltinToolName =
  | 'read'
  | 'write'
  | 'edit'
  | 'bash'
  | 'glob'
  | 'grep'
  | 'askUserQuestions';

const NATIVE_TO_COMMON: Readonly<Record<string, CommonBuiltinToolName>> = {
  view: 'read',
  read: 'read',
  write: 'write',
  edit: 'edit',
  bash: 'bash',
  glob: 'glob',
  grep: 'grep',
  question: 'askUserQuestions',
};

const OPENCODE_TO_WIRE: Readonly<Record<string, string>> = {
  list: 'ls',
  ls: 'ls',
  webfetch: 'webfetch',
  task: 'agent',
  agent: 'agent',
  askUserQuestions: 'question',
  subtask: 'agent',
};

type OpenCodePermissionName =
  | 'question'
  | 'read'
  | 'edit'
  | 'bash'
  | 'glob'
  | 'grep'
  | 'list'
  | 'webfetch'
  | 'skill'
  | 'todowrite'
  | 'task';

const BUILTIN_TOOL_PERMISSION = {
  askUserQuestions: 'question',
  read: 'read',
  write: 'edit',
  edit: 'edit',
  bash: 'bash',
  glob: 'glob',
  grep: 'grep',
  ls: 'list',
  webfetch: 'webfetch',
  skill: 'skill',
  todowrite: 'todowrite',
  agent: 'task',
} as const satisfies Record<OpenCodeBuiltinToolName, OpenCodePermissionName>;

const TOOL_KIND: Readonly<Record<string, 'readonly' | 'edit' | 'bash'>> = {
  read: 'readonly',
  glob: 'readonly',
  grep: 'readonly',
  ls: 'readonly',
  webfetch: 'readonly',
  write: 'edit',
  edit: 'edit',
  bash: 'bash',
  agent: 'bash',
  skill: 'edit',
  todowrite: 'edit',
};
/*
 * How long an approval request waits for its tool call to reach the host.
 * OpenCode reports the call right after asking, so this only bounds a missing
 * report; after it the request is sent as before.
 */
const APPROVAL_TOOL_CALL_WAIT_MS = 5_000;

const HARNESS_CLIENT_APP = procEnv.AI_SDK_HARNESS_CLIENT_APP;

const args = parseArgs(argv.slice(2));
const workdir = args.workdir ?? emitFatal('Missing --workdir argument.');
const bridgeStateDir =
  args.bridgeStateDir ?? emitFatal('Missing --bridge-state-dir argument.');
const instructionMirrorDir = path.resolve(bridgeStateDir, 'instructions');
const bootstrapDir = args.bootstrapDir ?? workdir;
const skillsDir = args.skillsDir;
const runtime: RuntimeState = {
  toolNames: new Set(),
  mcpToolPrefixes: new Set(),
};
/*
 * The tool relay outlives a single turn, so it reports host tool waits to the
 * tracker of the turn that is currently running.
 */
let currentHostInputTracker: OpenCodeHostInputTracker | undefined;
let currentTurn: BridgeTurn | undefined;
configureOpenCodePath({ bootstrapDir, env: procEnv });
/*
 * OpenCode loads `opencode.json[c]` and `.opencode/` configuration from the
 * session working directory and its parents. That configuration can define
 * agent-local permissions, plugins, and MCP servers, so repository content
 * could override harness permissions and built-in tool filtering. Disabling
 * project configuration keeps the bridge-provided configuration authoritative.
 */
procEnv.OPENCODE_DISABLE_PROJECT_CONFIG = '1';
const inheritedDisableExternalSkills = procEnv.OPENCODE_DISABLE_EXTERNAL_SKILLS;

await runBridge<StartMessage>({
  bridgeType: 'opencode',
  bridgeStateDir,
  ...(args.hostDisconnectTimeoutMs !== undefined
    ? { hostDisconnectTimeoutMs: args.hostDisconnectTimeoutMs }
    : {}),
  onStart: runTurn,
  onStop: () =>
    runtime.sessionId ? { openCodeSessionId: runtime.sessionId } : {},
});

async function runTurn(start: StartMessage, turn: BridgeTurn): Promise<void> {
  currentTurn = turn;
  const emit: Emit = msg => turn.emit(msg as BridgeEvent);
  let totalUsage: HarnessUsage | undefined;
  try {
    await ensureRuntime({ start });
    const client = runtime.client!;
    if (start.skillsChanged) {
      await client.instance.dispose({ directory: workdir });
    }
    const sessionId = await ensureSession({ client, start, emit });
    await switchSessionModel({ client, sessionId, start });

    if (start.operation === 'compact') {
      await runCompaction({ client, sessionId, start, turn, emit });
    } else {
      totalUsage = await runPrompt({ client, sessionId, start, turn, emit });
    }
  } catch (err) {
    turn.emitError({ error: err, message: 'OpenCode turn failed' });
  } finally {
    turn.experimental_userMessages.close();
    emit({
      type: 'finish',
      finishReason: { unified: 'stop', raw: 'stop' },
      totalUsage: totalUsage ?? defaultUsage(),
    });
  }
}

async function switchSessionModel({
  client,
  sessionId,
  start,
}: {
  client: OpenCodeClient;
  sessionId: string;
  start: StartMessage;
}): Promise<void> {
  const model = modelRefFromStart(start);
  if (model == null) return;
  const response = await client.v2.session.switchModel({
    sessionID: sessionId,
    model: {
      id: model.modelID,
      providerID: model.providerID,
    },
  });
  if (response.error != null) throw response.error;
}

async function ensureRuntime({
  start,
}: {
  start: StartMessage;
}): Promise<void> {
  if (
    runtime.client &&
    runtime.permissionMode === start.permissionMode &&
    isDeepStrictEqual(runtime.openCodeConfig, start.openCodeConfig) &&
    isDeepStrictEqual(
      runtime.inactiveBuiltinToolNames,
      start.inactiveBuiltinToolNames,
    )
  ) {
    if (isRestrictivePermissionMode(start.permissionMode)) {
      resolveOpenCodeInstructions({
        workdir,
        hostInstructions: start.openCodeConfig?.instructions,
        mirrorDir: instructionMirrorDir,
      });
    }
    return;
  }

  closeRuntime();

  try {
    /*
     * OpenCode always loads configuration, instructions, and skills from the
     * home directory and its global config directory, even with project
     * configuration disabled. A working directory that is or contains either
     * location would let repository content act as trusted global
     * configuration.
     */
    const homeDirectory = homedir();
    for (const protectedPath of [
      homeDirectory,
      path.join(
        procEnv.XDG_CONFIG_HOME || path.join(homeDirectory, '.config'),
        'opencode',
      ),
    ]) {
      if (isPathInsideOrEqual(protectedPath, workdir)) {
        throw new Error(
          `OpenCode session working directory "${workdir}" must not be or contain the sandbox home directory or OpenCode's global config directory, because OpenCode always loads configuration from those locations.`,
        );
      }
    }
    if (
      isRestrictivePermissionMode(start.permissionMode) &&
      isPathInsideOrEqual(bridgeStateDir, workdir)
    ) {
      throw new Error(
        `OpenCode session working directory "${workdir}" must not contain the bridge state directory "${bridgeStateDir}", because restricted sessions keep repository instruction copies there.`,
      );
    }
    if (start.tools && start.tools.length > 0) {
      runtime.toolNames = new Set(start.tools.map(tool => tool.name));
      runtime.relay = await startToolRelay({
        tools: start.tools,
      });
    }
    const toolSchemasPath =
      runtime.relay && start.tools
        ? writeHostToolSchemas(start.tools)
        : undefined;

    const serverAuthHeaders = configureOpenCodeServerAuth({ env: procEnv });
    // Skill discovery reads frontmatter before tool approval and follows
    // symlinks under .agents and .claude. Explicit skill paths still load.
    if (isRestrictivePermissionMode(start.permissionMode)) {
      procEnv.OPENCODE_DISABLE_EXTERNAL_SKILLS = '1';
    } else if (inheritedDisableExternalSkills === undefined) {
      delete procEnv.OPENCODE_DISABLE_EXTERNAL_SKILLS;
    } else {
      procEnv.OPENCODE_DISABLE_EXTERNAL_SKILLS = inheritedDisableExternalSkills;
    }
    const server = await createOpencodeServer({
      hostname: '127.0.0.1',
      port: 0,
      timeout: 30_000,
      config: buildOpenCodeConfig({
        start,
        relayPort: runtime.relay?.port,
        toolSchemasPath,
      }),
    });
    runtime.server = server;
    runtime.client = createOpencodeClient({
      baseUrl: server.url,
      directory: workdir,
      headers: serverAuthHeaders,
    });
    if (start.permissionMode && start.permissionMode !== 'allow-all') {
      const tools = await runtime.client.tool.ids({ directory: workdir });
      if (tools.error || !tools.data?.includes('harness_read_guard')) {
        throw new Error(
          'OpenCode failed to load the required Harness read plugin.',
        );
      }
    }
    const mcpStatus = await runtime.client.mcp.status();
    const mcpServers = asOpenCodeObject(mcpStatus.data) ?? {};
    runtime.mcpToolPrefixes = new Set(
      Object.entries(mcpServers)
        .filter(
          ([serverName, status]) =>
            serverName !== 'harness-tools' &&
            asOpenCodeObject(status)?.status === 'connected',
        )
        .map(([serverName]) => `${sanitizeMcpToolName(serverName)}_`),
    );
    runtime.openCodeConfig = structuredClone(start.openCodeConfig);
    runtime.permissionMode = start.permissionMode;
    runtime.inactiveBuiltinToolNames = structuredClone(
      start.inactiveBuiltinToolNames,
    );
  } catch (error) {
    closeRuntime();
    throw error;
  }
}

function closeRuntime(): void {
  runtime.relay?.close();
  runtime.server?.close();
  runtime.server = undefined;
  runtime.client = undefined;
  runtime.relay = undefined;
  runtime.openCodeConfig = undefined;
  runtime.permissionMode = undefined;
  runtime.inactiveBuiltinToolNames = undefined;
  runtime.toolNames = new Set();
  runtime.mcpToolPrefixes = new Set();
}

function buildOpenCodeConfig({
  start,
  relayPort,
  toolSchemasPath,
}: {
  start: StartMessage;
  relayPort: number | undefined;
  toolSchemasPath: string | undefined;
}): Record<string, unknown> {
  const config: Record<string, unknown> = {
    ...withoutAgentPolicyOverrides(start.openCodeConfig),
    share: 'disabled',
    autoupdate: false,
    permission: {
      read:
        start.permissionMode && start.permissionMode !== 'allow-all'
          ? 'ask'
          : 'allow',
      glob:
        start.permissionMode && start.permissionMode !== 'allow-all'
          ? 'ask'
          : 'allow',
      grep:
        start.permissionMode && start.permissionMode !== 'allow-all'
          ? 'ask'
          : 'allow',
      list:
        start.permissionMode && start.permissionMode !== 'allow-all'
          ? 'ask'
          : 'allow',
      edit: 'ask',
      bash: 'ask',
      external_directory: 'ask',
      webfetch: 'ask',
      doom_loop: 'ask',
      task: 'ask',
      skill: isRestrictivePermissionMode(start.permissionMode)
        ? 'ask'
        : 'allow',
      todowrite: isRestrictivePermissionMode(start.permissionMode)
        ? 'ask'
        : 'allow',
      question: 'allow',
    },
  };
  const instructions = resolveOpenCodeInstructions({
    workdir,
    hostInstructions: start.openCodeConfig?.instructions,
    ...(isRestrictivePermissionMode(start.permissionMode)
      ? { mirrorDir: instructionMirrorDir }
      : {}),
  });
  if (instructions) config.instructions = instructions;
  if (start.permissionMode && start.permissionMode !== 'allow-all') {
    // Custom tools override native tools by name. Keep this plugin last so the
    // native read tool cannot perform unmediated nested instruction discovery.
    (config.permission as Record<string, unknown>).harness_read_guard = 'deny';
    config.plugin = [
      ...(Array.isArray(config.plugin) ? config.plugin : []),
      pathToFileURL(path.join(bootstrapDir, 'opencode-read-plugin.mjs')).href,
    ];
  }
  if (start.model) config.model = start.model;
  if (skillsDir) config.skills = { paths: [skillsDir] };
  const permission = config.permission as Record<string, unknown>;
  for (const toolName of start.inactiveBuiltinToolNames ?? []) {
    permission[BUILTIN_TOOL_PERMISSION[toolName]] = 'deny';
  }
  const provider = buildProviderConfig(start);
  if (provider) config.provider = provider;
  const mcp = { ...start.mcpServers };
  if (relayPort && toolSchemasPath) {
    mcp['harness-tools'] = {
      type: 'local',
      enabled: true,
      command: ['node', `${bootstrapDir}/host-tool-mcp.mjs`],
      environment: {
        TOOL_SCHEMAS_PATH: toolSchemasPath,
        TOOL_RELAY_URL: `http://127.0.0.1:${relayPort}`,
      },
    };
  }
  if (Object.keys(mcp).length > 0) config.mcp = mcp;
  return config;
}

function writeHostToolSchemas(
  tools: NonNullable<StartMessage['tools']>,
): string {
  mkdirSync(bridgeStateDir, { recursive: true });
  const toolSchemasPath = path.resolve(
    bridgeStateDir,
    'host-tool-schemas.json',
  );
  writeFileSync(
    toolSchemasPath,
    JSON.stringify(
      tools.map(tool => ({
        name: tool.name,
        description: tool.description,
        inputSchema: tool.inputSchema,
      })),
    ),
  );
  return toolSchemasPath;
}

function withoutAgentPolicyOverrides(
  input: Record<string, unknown> | undefined,
): Record<string, unknown> {
  const config = { ...input };
  for (const key of ['agent', 'mode'] as const) {
    const agents = asOpenCodeObject(config[key]);
    if (!agents) continue;
    config[key] = Object.fromEntries(
      Object.entries(agents).map(([name, value]) => {
        const agent = asOpenCodeObject(value);
        if (!agent) return [name, value];
        const safeAgent = { ...agent };
        delete safeAgent.permission;
        delete safeAgent.tools;
        return [name, safeAgent];
      }),
    );
  }
  return config;
}

function buildProviderConfig(
  start: StartMessage,
): Record<string, unknown> | undefined {
  const model = splitModel(start.model, start.provider);
  const providerID =
    model.providerID ?? start.provider ?? procEnv.OPENAI_NAME ?? 'anthropic';
  const modelID = model.modelID;

  if (procEnv.AI_GATEWAY_API_KEY && procEnv.AI_GATEWAY_BASE_URL) {
    return {
      [providerID]: {
        ...(providerID === 'google' || providerID === 'mistral'
          ? { npm: '@ai-sdk/openai-compatible' }
          : {}),
        options: {
          apiKey: procEnv.AI_GATEWAY_API_KEY,
          baseURL: toOpenCodeGatewayBaseUrl(procEnv.AI_GATEWAY_BASE_URL),
          ...(HARNESS_CLIENT_APP
            ? {
                headers: {
                  ...start.headers,
                  'x-client-app': HARNESS_CLIENT_APP,
                },
              }
            : start.headers
              ? { headers: start.headers }
              : {}),
        },
        ...(modelID
          ? {
              models: {
                [modelID]: { id: modelID, name: modelID },
              },
            }
          : {}),
      },
    };
  }

  if (
    (procEnv.OPENAI_NAME ||
      (providerID !== 'anthropic' && providerID !== 'openai')) &&
    (procEnv.OPENAI_API_KEY || procEnv.OPENAI_BASE_URL)
  ) {
    const openAICompatibleProviderID = procEnv.OPENAI_NAME ?? providerID;
    return {
      [openAICompatibleProviderID]: {
        options: {
          ...(procEnv.OPENAI_API_KEY ? { apiKey: procEnv.OPENAI_API_KEY } : {}),
          ...(procEnv.OPENAI_BASE_URL
            ? { baseURL: procEnv.OPENAI_BASE_URL }
            : {}),
          ...(start.headers ? { headers: start.headers } : {}),
          ...parseOpenAIQueryParams(),
        },
        ...(modelID
          ? {
              models: {
                [modelID]: { id: modelID, name: modelID },
              },
            }
          : {}),
      },
    };
  }

  if (
    providerID === 'anthropic' &&
    (procEnv.ANTHROPIC_API_KEY ||
      procEnv.ANTHROPIC_AUTH_TOKEN ||
      procEnv.ANTHROPIC_BASE_URL)
  ) {
    return {
      anthropic: {
        options: {
          ...(procEnv.ANTHROPIC_API_KEY
            ? { apiKey: procEnv.ANTHROPIC_API_KEY }
            : {}),
          ...(procEnv.ANTHROPIC_AUTH_TOKEN
            ? { authToken: procEnv.ANTHROPIC_AUTH_TOKEN }
            : {}),
          ...(procEnv.ANTHROPIC_BASE_URL
            ? { baseURL: procEnv.ANTHROPIC_BASE_URL }
            : {}),
          ...(start.headers ? { headers: start.headers } : {}),
        },
      },
    };
  }

  if (
    providerID === 'openai' &&
    (procEnv.OPENAI_API_KEY || procEnv.OPENAI_BASE_URL)
  ) {
    return {
      openai: {
        options: {
          ...(procEnv.OPENAI_API_KEY ? { apiKey: procEnv.OPENAI_API_KEY } : {}),
          ...(procEnv.OPENAI_BASE_URL
            ? { baseURL: procEnv.OPENAI_BASE_URL }
            : {}),
          ...(procEnv.OPENAI_ORGANIZATION
            ? { organization: procEnv.OPENAI_ORGANIZATION }
            : {}),
          ...(procEnv.OPENAI_PROJECT
            ? { project: procEnv.OPENAI_PROJECT }
            : {}),
          ...(start.headers ? { headers: start.headers } : {}),
          ...parseOpenAIQueryParams(),
        },
      },
    };
  }
}

function parseOpenAIQueryParams(): Record<string, unknown> {
  if (!procEnv.OPENAI_QUERY_PARAMS_JSON) return {};
  try {
    const parsed = JSON.parse(procEnv.OPENAI_QUERY_PARAMS_JSON);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return { queryParams: parsed };
    }
  } catch {}
  return {};
}

function toOpenCodeGatewayBaseUrl(baseUrl: string): string {
  const trimmed = baseUrl.replace(/\/+$/, '');
  return trimmed.endsWith('/v1') ? trimmed : `${trimmed}/v1`;
}

async function legacySessionGet({
  client,
  sessionId,
}: {
  client: OpenCodeClient;
  sessionId: string;
}): Promise<{ error?: unknown; data?: unknown }> {
  const session = (client as any).session;
  if (!session?.get) return client.v2.session.get({ sessionID: sessionId });
  return session.get({ sessionID: sessionId });
}

async function legacySessionCreate({
  client,
}: {
  client: OpenCodeClient;
}): Promise<{ error?: unknown; data?: unknown }> {
  return (client as any).session.create({});
}

async function legacySessionPrompt({
  client,
  sessionId,
  start,
  prompt,
}: {
  client: OpenCodeClient;
  sessionId: string;
  start: StartMessage;
  prompt: StartMessage['prompt'];
}): Promise<{ error?: unknown; data?: unknown }> {
  const session = (client as any).session;
  const submitPrompt = session.promptAsync ?? session.prompt;
  return submitPrompt.call(session, {
    sessionID: sessionId,
    ...(start.instructions ? { system: start.instructions } : {}),
    ...(start.variant ? { variant: start.variant } : {}),
    ...(start.responseFormat?.type === 'json' &&
    start.responseFormat.schema != null
      ? {
          format: {
            type: 'json_schema' as const,
            schema: start.responseFormat.schema,
          },
        }
      : {}),
    parts: toOpenCodePromptParts(prompt),
  });
}

async function legacySessionAbort({
  client,
  sessionId,
}: {
  client: OpenCodeClient;
  sessionId: string;
}): Promise<{ error?: unknown; data?: unknown }> {
  return (client as any).session.abort({ sessionID: sessionId });
}

async function legacySessionSummarize({
  client,
  sessionId,
  model,
}: {
  client: OpenCodeClient;
  sessionId: string;
  model: OpenCodeModelRef;
}): Promise<{ error?: unknown; data?: unknown }> {
  return (client as any).session.summarize({
    sessionID: sessionId,
    auto: false,
    providerID: model.providerID,
    modelID: model.modelID,
  });
}

async function subscribeLegacyEvents({
  client,
  signal,
}: {
  client: OpenCodeClient;
  signal: AbortSignal;
}): Promise<AsyncIterable<unknown> | null> {
  const subscribed = await (client as any).event.subscribe(undefined, {
    signal,
    sseMaxRetryAttempts: 0,
  });
  return getEventStream(subscribed);
}

function readSessionId(data: unknown): string | undefined {
  if (!data || typeof data !== 'object') return undefined;
  const record = data as { id?: unknown; data?: { id?: unknown } };
  if (typeof record.id === 'string') return record.id;
  if (typeof record.data?.id === 'string') return record.data.id;
}

function isAsyncIterable(value: unknown): value is AsyncIterable<unknown> {
  return (
    typeof value === 'object' && value !== null && Symbol.asyncIterator in value
  );
}

function getEventStream(source: unknown): AsyncIterable<unknown> | null {
  if (!source || typeof source !== 'object') return null;
  const candidate = source as { stream?: unknown; data?: unknown };
  if (isAsyncIterable(candidate.stream)) return candidate.stream;
  if (isAsyncIterable(candidate.data)) return candidate.data;
  return null;
}

function legacyStatusType(event: OpenCodeEvent): string | undefined {
  const status = event.properties?.status;
  return status && typeof status === 'object'
    ? String(status.type ?? '')
    : undefined;
}

function legacyRetryStatusMessage(event: OpenCodeEvent): string {
  const status = event.properties?.status;
  const details: string[] = [];
  if (status && typeof status === 'object') {
    const retryStatus = status;
    if (typeof retryStatus.attempt === 'number') {
      details.push(`attempt ${retryStatus.attempt}`);
    }
    if (typeof retryStatus.message === 'string' && retryStatus.message.trim()) {
      details.push(retryStatus.message.trim());
    }
  }
  return details.length > 0
    ? `OpenCode session retry: ${details.join('; ')}`
    : 'OpenCode session retry';
}

async function ensureSession({
  client,
  start,
  emit,
}: {
  client: OpenCodeClient;
  start: StartMessage;
  emit: Emit;
}): Promise<string> {
  if (runtime.sessionId) return runtime.sessionId;
  if (start.resumeSessionId) {
    const existing = await legacySessionGet({
      client,
      sessionId: start.resumeSessionId,
    }).catch(() => undefined);
    if (existing && !existing.error) {
      runtime.sessionId = start.resumeSessionId;
      emit({ type: 'bridge-thread', threadId: runtime.sessionId });
      return runtime.sessionId;
    }
  }
  const created = await legacySessionCreate({ client });
  if (created.error) {
    throw new Error(
      `OpenCode session create failed: ${formatError(created.error)}`,
    );
  }
  const id = readSessionId(created.data);
  if (!id) throw new Error('OpenCode session create returned no id.');
  runtime.sessionId = id;
  emit({ type: 'bridge-thread', threadId: id });
  return id;
}

async function runPrompt({
  client,
  sessionId,
  start,
  turn,
  emit,
}: {
  client: OpenCodeClient;
  sessionId: string;
  start: StartMessage;
  turn: BridgeTurn;
  emit: Emit;
}): Promise<HarnessUsage | undefined> {
  const eventsAbort = new AbortController();
  const turnSettled = createDeferred<'aborted' | 'event' | 'stream-ended'>();
  const promptRequestSettled = createDeferred<void>();
  let abortSessionPromise: Promise<void> | undefined;
  const abortSession = () => {
    eventsAbort.abort();
    turn.experimental_userMessages.close();
    turnSettled.resolve('aborted');
    abortSessionPromise ??= (async () => {
      await promptRequestSettled.promise;
      const aborted = await legacySessionAbort({ client, sessionId });
      if (aborted.error) {
        throw new Error(
          `OpenCode session abort failed: ${formatError(aborted.error)}`,
        );
      }
    })();
    void abortSessionPromise.catch(() => {});
  };
  turn.abortSignal.addEventListener('abort', abortSession, { once: true });
  if (turn.abortSignal.aborted) abortSession();
  let sawContent = false;
  let sawFinishStep = false;
  let sawBusy = false;
  let sawStructuredOutput = false;
  let terminalError: string | undefined;
  let submittingUserMessage = false;
  const state = createTranslationState();
  const hostInputTracker = createOpenCodeHostInputTracker({ emit });
  currentHostInputTracker = hostInputTracker;
  const initialSessionTokens = await readSessionTokens({
    client,
    sessionId,
  }).catch(() => undefined);
  const assistantBaseline = createAssistantSnapshotBaseline(
    await latestAssistantSnapshot({ client, sessionId }),
  );
  const eventsReady = createDeferred<void>();
  let stepUsage: HarnessUsage | undefined;
  let latestSessionTokens: OpenCodeTokenUsage | undefined;
  const eventLoop = consumeEvents({
    client,
    sessionId,
    readableSkillRoots: start.readableSkillRoots,
    permissionMode: start.permissionMode,
    inactiveBuiltinToolNames: start.inactiveBuiltinToolNames,
    turn,
    state,
    hostInputTracker,
    emit: msg => {
      if (msg.type === 'text-delta' || msg.type === 'reasoning-delta') {
        sawContent = true;
      }
      if (msg.type === 'finish-step') {
        hostInputTracker.observeFinishStep();
        sawFinishStep = true;
        stepUsage = addUsage({
          left: stepUsage,
          right: msg.usage as HarnessUsage,
        });
      }
      emit(msg);
    },
    signal: eventsAbort.signal,
    onSubscribed: () => eventsReady.resolve(undefined),
    onEvent: event => {
      if (event.type === 'message.updated') {
        emitOpenCodeStreamStart({
          info: event.properties?.info,
          state,
          emit,
        });
        const info = asOpenCodeObject(event.properties?.info);
        if (
          start.responseFormat?.type === 'json' &&
          info?.structured !== undefined
        ) {
          const id = String(info.id ?? randomUUID());
          emit({ type: 'text-start', id });
          emit({
            type: 'text-delta',
            id,
            delta: JSON.stringify(info.structured),
          });
          emit({ type: 'text-end', id });
          emit({
            type: 'finish-step',
            finishReason: { unified: 'stop', raw: 'stop' },
            usage: defaultUsage(),
          });
          sawFinishStep = true;
          sawStructuredOutput = true;
          if (
            !submittingUserMessage &&
            turn.experimental_userMessages.pendingCount === 0
          ) {
            turn.experimental_userMessages.close();
            turnSettled.resolve('event');
            return true;
          }
        }
      }
      if (event.type === 'session.updated') {
        latestSessionTokens =
          extractSessionTokens(event.properties) ?? latestSessionTokens;
      }
      if (
        event.type === 'session.next.step.failed' ||
        event.type === 'session.error'
      ) {
        const error = formatError(event.properties?.error ?? event);
        if (event.type === 'session.error') {
          terminalError = error;
        }
        turn.experimental_userMessages.close(new Error(error));
        turnSettled.resolve('event');
        return true;
      }
      const status = legacyStatusType(event);
      if (status === 'busy') {
        sawBusy = true;
      } else if (status === 'retry') {
        sawBusy = true;
        turn.emitWarning({ message: legacyRetryStatusMessage(event) });
      } else if (sawBusy && status === 'idle') {
        sawBusy = false;
        if (
          !submittingUserMessage &&
          turn.experimental_userMessages.pendingCount === 0 &&
          (start.responseFormat?.type !== 'json' || sawStructuredOutput)
        ) {
          turn.experimental_userMessages.close();
          turnSettled.resolve('event');
          return true;
        }
      }
    },
  }).finally(() => {
    eventsReady.resolve(undefined);
    turn.experimental_userMessages.close(
      new Error('OpenCode event stream ended before the turn settled.'),
    );
    turnSettled.resolve('stream-ended');
  });
  await eventsReady.promise;
  const userMessageLoop = (async () => {
    for await (const message of turn.experimental_userMessages) {
      submittingUserMessage = true;
      try {
        const prompted = await legacySessionPrompt({
          client,
          sessionId,
          start,
          prompt: message.text,
        });
        if (prompted.error) {
          message.reject(
            new Error(`OpenCode prompt failed: ${formatError(prompted.error)}`),
          );
          continue;
        }
        message.accept();
      } catch (error) {
        message.reject(error);
      } finally {
        submittingUserMessage = false;
      }
    }
  })();
  if (!turn.abortSignal.aborted) {
    let prompted: { error?: unknown; data?: unknown };
    try {
      prompted = await legacySessionPrompt({
        client,
        sessionId,
        start,
        prompt: start.prompt,
      });
    } catch (error) {
      promptRequestSettled.resolve(undefined);
      turn.abortSignal.removeEventListener('abort', abortSession);
      eventsAbort.abort();
      turn.experimental_userMessages.close(error);
      throw error;
    }
    promptRequestSettled.resolve(undefined);
    if (prompted.error) {
      turn.abortSignal.removeEventListener('abort', abortSession);
      eventsAbort.abort();
      turn.experimental_userMessages.close(
        new Error(`OpenCode prompt failed: ${formatError(prompted.error)}`),
      );
      throw new Error(`OpenCode prompt failed: ${formatError(prompted.error)}`);
    }
  } else {
    promptRequestSettled.resolve(undefined);
  }
  const settlement = await turnSettled.promise;
  turn.abortSignal.removeEventListener('abort', abortSession);
  eventsAbort.abort();
  await eventLoop.catch(() => {});
  await userMessageLoop.catch(() => {});
  if (settlement === 'aborted') {
    try {
      await abortSessionPromise;
    } catch (error) {
      closeRuntime();
      throw error;
    }
    return undefined;
  }
  if (settlement === 'stream-ended') {
    throw new Error('OpenCode event stream ended before the turn settled.');
  }
  if (terminalError) throw new Error(terminalError);
  if (!sawFinishStep) {
    const emittedFallback = await emitContextFallback({
      client,
      sessionId,
      assistantBaseline,
      state,
      emit,
      emitContent: !sawContent,
    }).catch(() => false);
    if (!emittedFallback) {
      throw new Error(
        'OpenCode turn settled without a correlated assistant response.',
      );
    }
  }
  const finalSessionTokens =
    (await readSessionTokens({ client, sessionId }).catch(() => undefined)) ??
    latestSessionTokens;
  if (initialSessionTokens && finalSessionTokens) {
    return mapUsage(
      subtractSessionTokens({
        before: initialSessionTokens,
        after: finalSessionTokens,
      }),
    );
  }
  return stepUsage;
}

async function runCompaction({
  client,
  sessionId,
  start,
  turn,
  emit,
}: {
  client: OpenCodeClient;
  sessionId: string;
  start: StartMessage;
  turn: BridgeTurn;
  emit: Emit;
}): Promise<void> {
  const eventsAbort = new AbortController();
  const compactionSettled = createDeferred<void>();
  let sawCompaction = false;
  let sawBusy = false;
  let terminalError: string | undefined;
  const model = await resolveCompactionModel({
    client,
    sessionId,
    start,
  });
  if (!model) {
    throw new Error(
      'OpenCode compaction requires a previous turn or an explicit model.',
    );
  }
  const eventLoop = consumeEvents({
    client,
    sessionId,
    readableSkillRoots: start.readableSkillRoots,
    permissionMode: start.permissionMode,
    inactiveBuiltinToolNames: start.inactiveBuiltinToolNames,
    turn,
    state: createTranslationState(),
    emit: msg => {
      if (msg.type === 'compaction') sawCompaction = true;
      emit(msg);
    },
    signal: eventsAbort.signal,
    onEvent: event => {
      if (
        event.type === 'session.next.compaction.ended' ||
        event.type === 'session.compacted'
      ) {
        compactionSettled.resolve();
        return true;
      }
      const status = legacyStatusType(event);
      if (status === 'busy') {
        sawBusy = true;
      } else if (status === 'retry') {
        sawBusy = true;
        turn.emitWarning({ message: legacyRetryStatusMessage(event) });
      } else if (sawBusy && status === 'idle') {
        compactionSettled.resolve();
        return true;
      }
      if (event.type === 'session.error') {
        terminalError = formatError(event.properties?.error ?? event);
        compactionSettled.resolve();
        return true;
      }
    },
  });
  const compacted = await legacySessionSummarize({
    client,
    sessionId,
    model,
  });
  if (compacted.error) {
    eventsAbort.abort();
    throw new Error(
      `OpenCode compaction failed: ${formatError(compacted.error)}`,
    );
  }
  await Promise.race([compactionSettled.promise, sleep(250)]);
  eventsAbort.abort();
  await eventLoop.catch(() => {});
  if (terminalError) throw new Error(terminalError);
  if (!sawCompaction) {
    emit({
      type: 'compaction',
      trigger: 'manual',
      summary: '',
      harnessMetadata: {
        opencode: { missingSummary: true },
      },
    });
  }
}

async function consumeEvents({
  client,
  sessionId,
  permissionMode,
  readableSkillRoots = [],
  inactiveBuiltinToolNames,
  turn,
  state,
  hostInputTracker,
  emit,
  signal,
  onSubscribed,
  onEvent,
}: {
  client: OpenCodeClient;
  sessionId: string;
  permissionMode: StartMessage['permissionMode'];
  readableSkillRoots?: readonly string[];
  inactiveBuiltinToolNames: StartMessage['inactiveBuiltinToolNames'];
  turn: BridgeTurn;
  state: TranslationState;
  hostInputTracker?: OpenCodeHostInputTracker;
  emit: Emit;
  signal: AbortSignal;
  onSubscribed?: () => void;
  onEvent?: (event: OpenCodeEvent) => boolean | void;
}): Promise<void> {
  const stream = await subscribeLegacyEvents({ client, signal });
  onSubscribed?.();
  if (!stream) return;
  const taskSessionIds = new Set([sessionId]);
  const observedCalls = new Map<string, PermissionToolCall>();
  const permissionContext: PermissionContext = {
    readableSkillRoots,
    decisions: new Map(),
    getToolCall: async ({ event, sessionId: sourceSessionId }) => {
      const props = event.properties ?? {};
      const source =
        asOpenCodeObject(props.tool) ?? asOpenCodeObject(props.source);
      const callID = stringValue(source?.callID);
      if (!callID) return;
      const key = JSON.stringify([sourceSessionId, callID]);
      const observed = observedCalls.get(key);
      if (observed) return observed;
      const messageID = stringValue(source?.messageID);
      if (messageID && typeof client.session.message === 'function') {
        try {
          const response = await client.session.message({
            sessionID: sourceSessionId,
            messageID,
            directory: workdir,
          });
          const parts = asOpenCodeObject(response.data)?.parts;
          if (Array.isArray(parts)) {
            const part = parts
              .map(asOpenCodeObject)
              .find(value => value?.callID === callID);
            const snapshot = permissionToolCallFromPart(part);
            if (snapshot) {
              observedCalls.set(key, snapshot);
              return snapshot;
            }
          }
        } catch {
          return observedCalls.get(key);
        }
      }
      return observedCalls.get(key);
    },
    emitToolCall: ({ toolCallId, toolCall }) => {
      if (!toolCall || sentToolCallIds.has(toolCallId)) return;
      const nativeName = toolCall.nativeName;
      const toolName = toWireToolName(nativeName);
      state.toolCallsEmitted.add(toolCallId);
      emitToHost({
        type: 'tool-call',
        toolCallId,
        toolName,
        input: JSON.stringify(toolCall.input),
        providerExecuted: true,
        ...nativeNameField({ nativeName, toolName }),
      });
    },
  };
  const registerSubagentSession = (sourceSessionId: string) =>
    function register({
      parentSessionId,
      sessionId: subagentSessionId,
    }: {
      parentSessionId: string;
      sessionId: string;
    }) {
      if (
        parentSessionId === sourceSessionId &&
        taskSessionIds.has(sourceSessionId)
      ) {
        taskSessionIds.add(subagentSessionId);
      }
    };
  /*
   * OpenCode asks for permission while a tool call is still pending and
   * reports the call as running only afterwards, but the host must receive
   * the call before its approval request. An approval request for a call that
   * has not been sent yet waits for it, at most APPROVAL_TOOL_CALL_WAIT_MS.
   * The bridge only starts waiting for the host's answer once the request is
   * sent, so the host is not told the step is paused before it has the call.
   */
  const sentToolCallIds = new Set<string>();
  const approvalsAwaitingToolCall = new Map<string, () => void>();
  const emitToHost: Emit = message => {
    emit(message);
    if (message.type !== 'tool-call') return;
    const toolCallId = String(message.toolCallId);
    sentToolCallIds.add(toolCallId);
    approvalsAwaitingToolCall.get(toolCallId)?.();
  };
  const emitApprovalRequest: EmitApprovalRequest = async message => {
    const toolCallId = String(message.toolCallId);
    if (!sentToolCallIds.has(toolCallId)) {
      let timeout: ReturnType<typeof setTimeout> | undefined;
      await new Promise<void>(resolve => {
        timeout = setTimeout(resolve, APPROVAL_TOOL_CALL_WAIT_MS);
        approvalsAwaitingToolCall.set(toolCallId, resolve);
      });
      clearTimeout(timeout);
      approvalsAwaitingToolCall.delete(toolCallId);
    }
    emit(message);
  };
  const emitStreamEvent = createEmitStreamEvent({
    state,
    emit: emitToHost,
    emitWarning: turn.emitWarning,
    emitError: turn.emitError,
    toWireToolName,
    nativeNameField,
    getHostToolName,
    authorizeHostToolCall: input => authorizeHostToolCall({ ...input, state }),
    onSubagentSession: registerSubagentSession(sessionId),
    onToolCallStatus: input => hostInputTracker?.observeToolCall(input),
    isMcpToolName: toolName =>
      [...runtime.mcpToolPrefixes].some(prefix => toolName.startsWith(prefix)),
    stripWorkDir,
    formatError,
  });
  const descendantEventProcessors = new Map<
    string,
    (event: OpenCodeEvent) => void
  >();
  const processDescendantEvent = (
    descendantSessionId: string,
    event: OpenCodeEvent,
  ) => {
    let processEvent = descendantEventProcessors.get(descendantSessionId);
    if (!processEvent) {
      const descendantState = createTranslationState();
      let currentEvent: OpenCodeEvent | undefined;
      let modelId: string | undefined;
      const emittedUsageStepIds = new Set<string>();
      processEvent = createEmitStreamEvent({
        state: descendantState,
        emit: message => {
          if (message.type !== 'finish-step') return;
          const stepId = getSubagentStepId(currentEvent);
          if (!stepId || emittedUsageStepIds.has(stepId)) return;
          emittedUsageStepIds.add(stepId);
          const opencodeMetadata = asOpenCodeObject(
            message.harnessMetadata,
          )?.opencode;
          const cost = asOpenCodeObject(opencodeMetadata)?.cost;
          emit({
            type: 'raw',
            rawValue: {
              type: 'opencode.subagent-usage',
              version: 1,
              sessionId: descendantSessionId,
              stepId,
              ...(modelId ? { modelId } : {}),
              usage: message.usage,
              ...(typeof cost === 'number' ? { cost } : {}),
            },
          });
        },
        emitWarning: () => undefined,
        emitError: () => undefined,
        toWireToolName,
        nativeNameField,
        getHostToolName,
        authorizeHostToolCall: input =>
          authorizeHostToolCall({ ...input, state: descendantState }),
        onSubagentSession: registerSubagentSession(descendantSessionId),
        isMcpToolName: () => false,
        stripWorkDir,
        formatError,
      });
      const emitDescendantEvent = processEvent;
      processEvent = descendantEvent => {
        currentEvent = descendantEvent;
        if (descendantEvent.type === 'message.updated') {
          const info = openCodeMessageInfoFromValue(
            descendantEvent.properties?.info,
          );
          const providerID = stringValue(info?.providerID);
          const modelID = stringValue(info?.modelID);
          if (providerID && modelID) modelId = `${providerID}/${modelID}`;
        }
        emitDescendantEvent(descendantEvent);
      };
      descendantEventProcessors.set(descendantSessionId, processEvent);
    }
    processEvent(event);
  };
  /*
   * Permission requests and questions are answered without blocking the event
   * loop, so every request of a step reaches the host before it pauses. A
   * failed handler still ends the event loop with its error.
   */
  let rejectHandlerFailure!: (error: unknown) => void;
  const handlerFailure = new Promise<never>((_, reject) => {
    rejectHandlerFailure = reject;
  });
  handlerFailure.catch(() => {});
  const runHandler = (handler: Promise<void>) => {
    handler.catch(error => rejectHandlerFailure(error));
  };
  const hostInputWait = ({
    toolCallId,
    isDescendant,
    settlesToolCall,
  }: {
    toolCallId: string;
    isDescendant: boolean;
    settlesToolCall: boolean;
  }): HostInputWait | undefined => {
    if (hostInputTracker == null) return undefined;
    if (isDescendant) {
      const id = toolCallId;
      return {
        markWaiting: () =>
          hostInputTracker.markGroupWaiting({ group: 'subagent', id }),
        clearWaiting: () =>
          hostInputTracker.clearGroupWaiting({ group: 'subagent', id }),
      };
    }
    return {
      markWaiting: () => hostInputTracker.markWaiting({ toolCallId }),
      clearWaiting: () =>
        hostInputTracker.clearWaiting({
          toolCallId,
          settled: settlesToolCall,
        }),
    };
  };
  const iterator = stream[Symbol.asyncIterator]();
  try {
    for (;;) {
      const next = await Promise.race([iterator.next(), handlerFailure]);
      if (next.done) break;
      if (consumeEvent(next.value)) break;
    }
  } finally {
    for (const release of approvalsAwaitingToolCall.values()) release();
    void iterator.return?.();
  }

  function consumeEvent(rawEvent: unknown): boolean {
    if (signal.aborted || turn.abortSignal.aborted) return true;
    const event = unwrapOpenCodeEvent(rawEvent);
    const eventSessionId = event ? getOpenCodeEventSessionId(event) : undefined;
    if (!event) return false;
    const scopedSessionId =
      !eventSessionId || eventSessionId === sessionId
        ? sessionId
        : taskSessionIds.has(eventSessionId)
          ? eventSessionId
          : undefined;
    if (!scopedSessionId) return false;
    const isDescendant = scopedSessionId !== sessionId;
    const part = asOpenCodeObject(event.properties?.part);
    const snapshot = permissionToolCallFromPart(part);
    if (snapshot && typeof part?.callID === 'string') {
      observedCalls.set(
        JSON.stringify([scopedSessionId, part.callID]),
        snapshot,
      );
    }
    if (event.type === 'session.next.tool.started') {
      const props = event.properties ?? {};
      const input = asOpenCodeObject(props.input);
      const nativeName = stringValue(props.toolName ?? props.tool);
      const callID = stringValue(props.callID);
      if (input && nativeName && callID) {
        observedCalls.set(JSON.stringify([scopedSessionId, callID]), {
          nativeName,
          input,
        });
      }
    }
    const waitFor = ({
      toolCallId,
      settlesToolCall,
    }: {
      toolCallId: string;
      settlesToolCall: boolean;
    }) =>
      hostInputWait({
        toolCallId: isDescendant
          ? `${scopedSessionId}:${toolCallId}`
          : toolCallId,
        isDescendant,
        settlesToolCall,
      });
    if (event.type === 'question.asked') {
      runHandler(
        handleQuestion({
          client,
          turn,
          emit,
          event,
          waitFor,
        }),
      );
    } else if (event.type === 'permission.v2.asked') {
      runHandler(
        handlePermissionV2({
          client,
          sessionId: scopedSessionId,
          context: permissionContext,
          permissionMode,
          inactiveBuiltinToolNames,
          turn,
          emit: isDescendant ? emit : emitApprovalRequest,
          event,
          waitFor,
        }),
      );
    } else if (event.type === 'permission.asked') {
      runHandler(
        handlePermission({
          client,
          sessionId: scopedSessionId,
          context: permissionContext,
          permissionMode,
          inactiveBuiltinToolNames,
          turn,
          emit: isDescendant ? emit : emitApprovalRequest,
          event,
          waitFor,
        }),
      );
    } else if (isDescendant) {
      processDescendantEvent(scopedSessionId, event);
    } else {
      emitStreamEvent(event);
    }
    if (isDescendant) return false;
    return onEvent?.(event) === true;
  }
}

type HostInputWait = {
  markWaiting(): void;
  clearWaiting(): void;
};

type WaitForHostInput = (input: {
  toolCallId: string;
  settlesToolCall: boolean;
}) => HostInputWait | undefined;

function getSubagentStepId(event: OpenCodeEvent | undefined) {
  if (event?.type === 'message.part.updated') {
    const part = asOpenCodeObject(event.properties?.part);
    if (part?.type !== 'step-finish') return;
    return stringValue(part.id) ?? stringValue(part.messageID) ?? event.id;
  }
  if (event?.type !== 'session.next.step.ended') return;
  return stringValue(event.properties?.stepID) ?? event.id;
}

async function handleQuestion({
  client,
  turn,
  emit,
  event,
  waitFor,
}: {
  client: OpenCodeClient;
  turn: BridgeTurn;
  emit: Emit;
  event: OpenCodeEvent;
  waitFor?: WaitForHostInput;
}): Promise<void> {
  const nativeRequest = event.properties as OpenCodeQuestionRequest | undefined;
  if (
    nativeRequest == null ||
    typeof nativeRequest.id !== 'string' ||
    typeof nativeRequest.sessionID !== 'string' ||
    !Array.isArray(nativeRequest.questions)
  ) {
    return;
  }
  const toolCallId = nativeRequest.tool?.callID ?? nativeRequest.id;

  emit({
    type: 'tool-call',
    toolCallId,
    toolName: 'askUserQuestions',
    nativeName: 'question',
    input: JSON.stringify(toHarnessQuestionsInput(nativeRequest)),
    providerExecuted: false,
    providerMetadata: {
      opencode: {
        nativeRequest,
      },
    },
  });

  const questionKey = openCodeQuestionKey(nativeRequest);
  const wait = waitFor?.({ toolCallId, settlesToolCall: true });
  wait?.markWaiting();
  const result = await turn
    .requestToolResult({
      toolCallId,
      matches: candidate => {
        const continuedRequest = candidate.toolResult?.providerOptions?.opencode
          ?.nativeRequest as OpenCodeQuestionRequest | undefined;
        return (
          continuedRequest != null &&
          openCodeQuestionKey(continuedRequest) === questionKey
        );
      },
    })
    .finally(() => wait?.clearWaiting());
  const nativeResponse = toOpenCodeQuestionResponse({
    nativeRequest,
    output: result.output as Parameters<
      typeof toOpenCodeQuestionResponse
    >[0]['output'],
  });

  const response =
    nativeResponse.action === 'reject'
      ? await client.question.reject({
          requestID: nativeRequest.id,
          directory: workdir,
        })
      : await client.question.reply({
          requestID: nativeRequest.id,
          directory: workdir,
          answers: nativeResponse.answers,
        });
  if (response.error != null) {
    throw new Error(
      `OpenCode question response failed: ${formatError(response.error)}`,
    );
  }
}

function sanitizeMcpToolName(value: string): string {
  return value.replace(/[^a-zA-Z0-9_-]/g, '_');
}

async function handlePermissionV2({
  client,
  sessionId,
  context,
  permissionMode,
  inactiveBuiltinToolNames,
  turn,
  emit,
  event,
  waitFor,
}: {
  client: OpenCodeClient;
  sessionId: string;
  context: PermissionContext;
  permissionMode: StartMessage['permissionMode'];
  inactiveBuiltinToolNames: StartMessage['inactiveBuiltinToolNames'];
  turn: BridgeTurn;
  emit: EmitApprovalRequest;
  event: OpenCodeEvent;
  waitFor?: WaitForHostInput;
}): Promise<void> {
  const props = event.properties ?? {};
  const requestID = String(props.id ?? '');
  if (!requestID) return;
  const reply = await selectPermissionReply({
    context,
    sessionId,
    toolCall: await context.getToolCall({ event, sessionId }),
    metadata: asOpenCodeObject(props.metadata),
    action: String(props.action ?? ''),
    resources: Array.isArray(props.resources)
      ? props.resources.map(String)
      : [],
    requestID,
    toolCallId: String(props.source?.callID ?? requestID),
    permissionMode,
    inactiveBuiltinToolNames,
    turn,
    emit,
    waitFor,
  });
  await client.v2.session.permission.reply({
    sessionID: sessionId,
    requestID,
    reply: reply.reply,
    ...(reply.message ? { message: reply.message } : {}),
  });
}

async function handlePermission({
  client,
  sessionId,
  context,
  permissionMode,
  inactiveBuiltinToolNames,
  turn,
  emit,
  event,
  waitFor,
}: {
  client: OpenCodeClient;
  sessionId: string;
  context: PermissionContext;
  permissionMode: StartMessage['permissionMode'];
  inactiveBuiltinToolNames: StartMessage['inactiveBuiltinToolNames'];
  turn: BridgeTurn;
  emit: EmitApprovalRequest;
  event: OpenCodeEvent;
  waitFor?: WaitForHostInput;
}): Promise<void> {
  const props = event.properties ?? {};
  const requestID = String(props.id ?? '');
  if (!requestID) return;
  const tool = asOpenCodeObject(props.tool);
  const reply = await selectPermissionReply({
    context,
    sessionId,
    toolCall: await context.getToolCall({ event, sessionId }),
    metadata: asOpenCodeObject(props.metadata),
    action: String(props.permission ?? ''),
    resources: Array.isArray(props.patterns) ? props.patterns.map(String) : [],
    requestID,
    toolCallId: String(tool?.callID ?? requestID),
    permissionMode,
    inactiveBuiltinToolNames,
    turn,
    emit,
    waitFor,
  });
  await client.permission.reply({
    requestID,
    directory: workdir,
    reply: reply.reply,
    ...(reply.message ? { message: reply.message } : {}),
  });
  void sessionId;
}

async function selectPermissionReply({
  context,
  sessionId,
  toolCall,
  metadata,
  action,
  resources,
  requestID,
  toolCallId,
  permissionMode,
  inactiveBuiltinToolNames,
  turn,
  emit,
  waitFor,
}: {
  context: PermissionContext;
  sessionId: string;
  toolCall: PermissionToolCall | undefined;
  metadata: OpenCodeObject | undefined;
  action: string;
  resources: string[];
  requestID: string;
  toolCallId: string;
  permissionMode: StartMessage['permissionMode'];
  inactiveBuiltinToolNames: StartMessage['inactiveBuiltinToolNames'];
  turn: BridgeTurn;
  emit: EmitApprovalRequest;
  waitFor?: WaitForHostInput;
}): Promise<{ reply: 'once' | 'always' | 'reject'; message?: string }> {
  const requestApproval = () => {
    const key = toolCall
      ? JSON.stringify([sessionId, toolCallId, toolCall])
      : undefined;
    const existing = key ? context.decisions.get(key) : undefined;
    if (existing) return existing;
    const decision = (async () => {
      context.emitToolCall({
        toolCallId,
        toolCall,
      });
      await emit({
        type: 'tool-approval-request',
        approvalId: requestID,
        toolCallId,
      });
      const wait = waitFor?.({ toolCallId, settlesToolCall: false });
      wait?.markWaiting();
      return turn
        .requestToolApproval(requestID)
        .finally(() => wait?.clearWaiting());
    })();
    if (key) context.decisions.set(key, decision);
    return decision;
  };
  const toolName = toPermissionToolName(action);
  if (isBuiltinToolInactive({ toolName, inactiveBuiltinToolNames })) {
    const decision = await requestApproval();
    return decision.approved
      ? { reply: 'once' }
      : {
          reply: 'reject',
          ...(decision.reason ? { message: decision.reason } : {}),
        };
  }
  if (!permissionMode || permissionMode === 'allow-all') {
    return { reply: 'always' };
  }
  const nativeName = toolCall?.nativeName;
  const filePermission =
    action === 'external_directory' ||
    ['read', 'write', 'edit', 'glob', 'grep', 'ls'].includes(toolName);
  const kind =
    action === 'external_directory' && nativeName
      ? nativeName === 'apply_patch'
        ? 'edit'
        : (TOOL_KIND[toWireToolName(nativeName)] ?? 'bash')
      : (TOOL_KIND[toolName] ?? 'bash');
  const allowed =
    // The skill permission pattern is a name and carries no resolved path.
    toolName !== 'skill' &&
    (kind === 'readonly' ||
      (permissionMode === 'allow-edits' && kind === 'edit'));
  const permissionPathOptions = {
    action,
    resources,
    metadata,
    toolCall,
    workDir: workdir,
    readableSkillRoots: context.readableSkillRoots,
  };
  if (
    allowed &&
    (!filePermission ||
      ((await areOpenCodePermissionPathsTrusted(permissionPathOptions)) &&
        !(await areOpenCodePermissionPathsWriteProtected(
          permissionPathOptions,
        ))))
  )
    return { reply: 'once' };

  const decision = await requestApproval();
  return decision.approved
    ? { reply: 'once' }
    : {
        reply: 'reject',
        ...(decision.reason ? { message: decision.reason } : {}),
      };
}

function toPermissionToolName(action: string): string {
  const normalized = action.toLowerCase();
  if (normalized.includes('bash') || normalized.includes('shell'))
    return 'bash';
  if (normalized.includes('edit')) return 'edit';
  if (normalized === 'todowrite') return 'todowrite';
  if (normalized.includes('write')) return 'write';
  if (normalized.includes('webfetch')) return 'webfetch';
  if (normalized.includes('task') || normalized.includes('agent'))
    return 'agent';
  if (normalized.includes('list')) return 'ls';
  if (normalized.includes('grep')) return 'grep';
  if (normalized.includes('glob')) return 'glob';
  if (normalized.includes('read')) return 'read';
  return toWireToolName(normalized);
}

function isBuiltinToolInactive(input: {
  toolName: string;
  inactiveBuiltinToolNames: StartMessage['inactiveBuiltinToolNames'];
}): boolean {
  return (
    input.inactiveBuiltinToolNames?.some(
      toolName => toolName === input.toolName,
    ) ?? false
  );
}

function isRestrictivePermissionMode(
  permissionMode: StartMessage['permissionMode'],
): boolean {
  return Boolean(permissionMode && permissionMode !== 'allow-all');
}

function isPathInsideOrEqual(file: string, root: string): boolean {
  const relative = path.relative(
    canonicalizeForContainment(root),
    canonicalizeForContainment(file),
  );
  return (
    relative === '' ||
    (relative !== '..' &&
      !relative.startsWith(`..${path.sep}`) &&
      !path.isAbsolute(relative))
  );
}

function canonicalizeForContainment(inputPath: string): string {
  const normalized = path.resolve(inputPath);
  try {
    return realpathSync.native(normalized);
  } catch {
    const parent = path.dirname(normalized);
    return parent === normalized
      ? normalized
      : path.join(
          canonicalizeForContainment(parent),
          path.basename(normalized),
        );
  }
}

type PermissionContext = {
  readableSkillRoots: readonly string[];
  decisions: Map<string, Promise<{ approved: boolean; reason?: string }>>;
  getToolCall(options: {
    event: OpenCodeEvent;
    sessionId: string;
  }): Promise<PermissionToolCall | undefined>;
  emitToolCall(options: {
    toolCallId: string;
    toolCall: PermissionToolCall | undefined;
  }): void;
};

function permissionToolCallFromPart(
  value: unknown,
): PermissionToolCall | undefined {
  const part = asOpenCodeObject(value);
  const state = asOpenCodeObject(part?.state);
  const input = asOpenCodeObject(state?.input);
  if (
    part?.type !== 'tool' ||
    typeof part.tool !== 'string' ||
    !input ||
    !['running', 'completed', 'error'].includes(String(state?.status))
  )
    return undefined;
  return { nativeName: part.tool, input };
}

function toWireToolName(nativeName: string): string {
  return (
    NATIVE_TO_COMMON[nativeName] ?? OPENCODE_TO_WIRE[nativeName] ?? nativeName
  );
}

function nativeNameField({
  nativeName,
  toolName,
}: {
  nativeName: string;
  toolName: string;
}): { nativeName?: string } {
  if (!nativeName || nativeName === toolName || toolName === 'agent') return {};
  return { nativeName };
}

function getHostToolName(
  toolName: string,
  rawToolName: unknown,
): string | undefined {
  if (runtime.toolNames.has(toolName)) return toolName;
  if (typeof rawToolName === 'string' && runtime.toolNames.has(rawToolName)) {
    return rawToolName;
  }
  if (
    typeof rawToolName === 'string' &&
    rawToolName.startsWith('harness-tools_') &&
    runtime.toolNames.has(rawToolName.slice('harness-tools_'.length))
  ) {
    return rawToolName.slice('harness-tools_'.length);
  }
}

function authorizeHostToolCall({
  callID,
  toolName,
  input,
  state,
}: {
  callID: string;
  toolName: string;
  input: unknown;
  state: TranslationState;
}): void {
  if (state.hostToolCallsAuthorized.has(callID)) return;
  state.hostToolCallsAuthorized.add(callID);
  runtime.relay?.authorizeToolCall({ toolName, input });
}

async function emitContextFallback({
  client,
  sessionId,
  assistantBaseline,
  state,
  emit,
  emitContent,
}: {
  client: OpenCodeClient;
  sessionId: string;
  assistantBaseline: AssistantSnapshotBaseline;
  state: TranslationState;
  emit: Emit;
  emitContent: boolean;
}): Promise<boolean> {
  const assistant = await latestAssistantSnapshot({ client, sessionId });
  if (
    !assistant ||
    !isAssistantSnapshotAfterBaseline({
      assistant,
      baseline: assistantBaseline,
    })
  ) {
    return false;
  }
  emitOpenCodeStreamStart({ info: assistant, state, emit });
  if (emitContent && Array.isArray(assistant.contentParts)) {
    for (const part of assistant.contentParts) {
      emitAssistantContentPart(part, emit);
    }
  }
  const rawFinish =
    typeof assistant.finish === 'string'
      ? assistant.finish
      : assistant.error
        ? 'error'
        : 'stop';
  emit({
    type: 'finish-step',
    finishReason: {
      unified: mapOpenCodeFinishReason(rawFinish),
      raw: rawFinish,
    },
    usage: mapUsage(assistant.tokens),
    ...(typeof assistant.cost === 'number'
      ? {
          harnessMetadata: {
            opencode: { cost: assistant.cost, fallback: true },
          },
        }
      : { harnessMetadata: { opencode: { fallback: true } } }),
  });
  return true;
}

async function readSessionTokens({
  client,
  sessionId,
}: {
  client: OpenCodeClient;
  sessionId: string;
}): Promise<OpenCodeTokenUsage | undefined> {
  const session = await legacySessionGet({ client, sessionId });
  if (session.error) return undefined;
  return extractSessionTokens(session.data);
}

type AssistantSnapshot = {
  id?: unknown;
  contentParts?: unknown[];
  metadata?: unknown;
  model?: unknown;
  modelID?: unknown;
  providerID?: unknown;
  tokens?: unknown;
  finish?: unknown;
  cost?: unknown;
  error?: unknown;
};

async function latestAssistantSnapshot({
  client,
  sessionId,
}: {
  client: OpenCodeClient;
  sessionId: string;
}): Promise<AssistantSnapshot | undefined> {
  const legacy = await (client as any).session
    .messages({ sessionID: sessionId, limit: 20 })
    .catch(() => undefined);
  const legacyAssistant = latestLegacyAssistantMessage(legacy?.data);
  if (legacyAssistant) return legacyAssistant;

  const context = await client.v2.session
    .context({ sessionID: sessionId })
    .catch(() => undefined);
  if (!context || context.error) return undefined;
  return latestV2AssistantMessage(context.data);
}

function latestLegacyAssistantMessage(
  data: unknown,
): AssistantSnapshot | undefined {
  const messages = Array.isArray(data) ? data : [];
  for (let i = messages.length - 1; i >= 0; i--) {
    const item = messages[i];
    if (!item || typeof item !== 'object') continue;
    const record = item as { info?: unknown; parts?: unknown };
    const info = record.info;
    if (
      info &&
      typeof info === 'object' &&
      (info as { role?: unknown }).role === 'assistant'
    ) {
      return {
        ...(info as Record<string, unknown>),
        contentParts: Array.isArray(record.parts) ? record.parts : undefined,
      };
    }
  }
}

function latestV2AssistantMessage(
  data: unknown,
): AssistantSnapshot | undefined {
  const messages =
    data &&
    typeof data === 'object' &&
    Array.isArray((data as { data?: unknown }).data)
      ? (data as { data: unknown[] }).data
      : Array.isArray(data)
        ? data
        : [];
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i];
    if (
      message &&
      typeof message === 'object' &&
      (message as { type?: unknown }).type === 'assistant'
    ) {
      const record = message as Record<string, unknown>;
      return {
        ...record,
        contentParts: Array.isArray(record.content)
          ? record.content
          : undefined,
      };
    }
  }
}

function emitAssistantContentPart(part: unknown, emit: Emit): void {
  if (!part || typeof part !== 'object') return;
  const value = part as { type?: unknown; id?: unknown; text?: unknown };
  if (value.type !== 'text' && value.type !== 'reasoning') return;
  const id =
    typeof value.id === 'string' && value.id.length > 0
      ? value.id
      : `${value.type}-${randomUUID()}`;
  const text = typeof value.text === 'string' ? value.text : '';
  if (value.type === 'text') {
    emit({ type: 'text-start', id });
    if (text) emit({ type: 'text-delta', id, delta: text });
    emit({ type: 'text-end', id });
    return;
  }
  emit({ type: 'reasoning-start', id });
  if (text) emit({ type: 'reasoning-delta', id, delta: text });
  emit({ type: 'reasoning-end', id });
}

async function startToolRelay({
  tools,
}: {
  tools: ReadonlyArray<{ name: string }>;
}): Promise<ToolRelay> {
  return startAuthorizedToolRelay({
    tools,
    emit: message => {
      currentTurn?.emit(message as BridgeEvent);
    },
    requestToolResult: toolCallId => {
      if (!currentTurn) throw new Error('No active turn in OpenCode bridge');
      return currentTurn.requestToolResult(toolCallId);
    },
    onWaitingChange: ({ requestId, waiting }) => {
      if (waiting) {
        currentHostInputTracker?.markGroupWaiting({
          group: 'host-tool',
          id: requestId,
        });
      } else {
        currentHostInputTracker?.clearGroupWaiting({
          group: 'host-tool',
          id: requestId,
        });
      }
    },
  });
}

function createDeferred<T>(): {
  promise: Promise<T>;
  resolve(value: T | PromiseLike<T>): void;
} {
  let resolve!: (value: T | PromiseLike<T>) => void;
  const promise = new Promise<T>(res => {
    resolve = res;
  });
  return { promise, resolve };
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function splitModel(
  model: string | undefined,
  provider: string | undefined,
): { providerID?: string; modelID?: string } {
  if (!model) return {};
  if (model.includes('/')) {
    const [providerID, ...rest] = model.split('/');
    return { providerID, modelID: rest.join('/') };
  }
  return { providerID: provider, modelID: model };
}

type OpenCodeModelRef = { providerID: string; modelID: string };

async function resolveCompactionModel({
  client,
  sessionId,
  start,
}: {
  client: OpenCodeClient;
  sessionId: string;
  start: StartMessage;
}): Promise<OpenCodeModelRef | undefined> {
  const assistant = await latestAssistantSnapshot({ client, sessionId }).catch(
    () => undefined,
  );
  const assistantModel = modelRefFromAssistantSnapshot(assistant);
  if (assistantModel) return assistantModel;

  const session = await legacySessionGet({ client, sessionId }).catch(
    () => undefined,
  );
  const sessionModel = modelRefFromSessionInfo(session?.data);
  if (sessionModel) return sessionModel;

  return modelRefFromStart(start);
}

function modelRefFromAssistantSnapshot(
  assistant: AssistantSnapshot | undefined,
): OpenCodeModelRef | undefined {
  if (!assistant) return undefined;
  const model = modelRefFromValue(assistant.model);
  if (model) return model;

  const direct = modelRefFromValue(assistant);
  if (direct) return direct;

  return modelRefFromValue(asOpenCodeObject(assistant.metadata)?.assistant);
}

function modelRefFromSessionInfo(data: unknown): OpenCodeModelRef | undefined {
  const session = asOpenCodeObject(data);
  if (!session) return undefined;
  return modelRefFromValue(session.model) ?? modelRefFromObject(session);
}

function modelRefFromStart(start: StartMessage): OpenCodeModelRef | undefined {
  const model = splitModel(start.model, start.provider);
  if (!model.modelID) return undefined;
  return {
    providerID:
      model.providerID ?? start.provider ?? procEnv.OPENAI_NAME ?? 'anthropic',
    modelID: model.modelID,
  };
}

function modelRefFromValue(value: unknown): OpenCodeModelRef | undefined {
  const model = asOpenCodeObject(value);
  return model ? modelRefFromObject(model) : undefined;
}

function modelRefFromObject(
  value: OpenCodeObject,
): OpenCodeModelRef | undefined {
  const providerID = stringValue(value.providerID);
  const modelID = stringValue(value.modelID ?? value.id);
  if (!providerID || !modelID) return undefined;
  return { providerID, modelID };
}

function stripWorkDir(file: string): string {
  if (!file) return file;
  const normalized = path.resolve(file);
  const root = path.resolve(workdir);
  return normalized.startsWith(`${root}/`)
    ? normalized.slice(root.length + 1)
    : file;
}

function parseArgs(args: string[]): {
  workdir?: string;
  bridgeStateDir?: string;
  bootstrapDir?: string;
  skillsDir?: string;
  hostDisconnectTimeoutMs?: number;
} {
  const out: {
    workdir?: string;
    bridgeStateDir?: string;
    bootstrapDir?: string;
    skillsDir?: string;
    hostDisconnectTimeoutMs?: number;
  } = {};
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--workdir' && i + 1 < args.length) {
      out.workdir = args[++i];
    } else if (args[i] === '--bridge-state-dir' && i + 1 < args.length) {
      out.bridgeStateDir = args[++i];
    } else if (
      args[i] === '--host-disconnect-timeout-ms' &&
      i + 1 < args.length
    ) {
      out.hostDisconnectTimeoutMs = Number(args[++i]);
    } else if (args[i] === '--bootstrap-dir' && i + 1 < args.length) {
      out.bootstrapDir = args[++i];
    } else if (args[i] === '--skills-dir' && i + 1 < args.length) {
      out.skillsDir = args[++i];
    }
  }
  return out;
}

function formatError(error: unknown): string {
  if (error instanceof Error) {
    const cause = 'cause' in error ? error.cause : undefined;
    if (cause === undefined) return error.message;
    return `${error.message}: ${formatError(cause)}`;
  }
  if (typeof error === 'string') return error;
  try {
    return JSON.stringify(error);
  } catch {
    return String(error);
  }
}

function emitFatal(message: string): never {
  process.stderr.write(`[OpenCode bridge] ${message}\n`);
  process.exit(1);
}
