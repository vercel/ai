import type {
  HarnessV2CallWarning,
  HarnessV2ProviderOptions,
  HarnessV2Reasoning,
  HarnessV2Skill,
  HarnessV2ToolSpec,
} from '@ai-sdk/harness';
import {
  isCustomReasoningV2,
  mapReasoningToHarnessEffortV2,
  type HarnessReasoningLevelV2,
} from '@ai-sdk/harness/utils';
import type { JSONValue } from '@ai-sdk/provider';
import { isRecord } from '@ai-sdk/provider-utils';
import type { OpenCode } from '@opencode/client';
import type { Plugin } from '@opencode/plugin/effect/plugin';
import {
  OPENCODE_BUILTIN_TOOL_NAMES,
  OPENCODE_PERMISSION_OF,
  type OpenCodeBuiltinToolName,
} from './opencode-builtin-tools';
import {
  fromOpenCodeNativeBuiltinToolName,
  toOpenCodeNativeBuiltinToolName,
} from './opencode-question-tool';
import { loadOpenCodeModules } from './opencode-loader';
import type {
  OpenCodeCheckpointValue,
  OpenCodeInstructionBlob,
  OpenCodeSerializedEvent,
} from './opencode-log-state';
import type { OpenCodeMcpTool } from './opencode-mcp';
import {
  adaptWorkspaceBuiltinTool,
  createOpenCodeSandboxEnvironment,
  type OpenCodeSandboxAccessor,
  pinnedOpenCodeReadPathStorage,
  SAVED_OUTPUT_PATTERN,
  SAVED_OUTPUT_REPLACEMENT,
  wrapRipgrepWithSandboxFallback,
} from './opencode-sandbox';
import { executeOpenCodeShellTool } from './opencode-shell-tool';

/**
 * Plugin operations given to OpenCode's `ConfigPluginSource`: disables all
 * host provider and websearch plugins (which probe host credentials and CLIs)
 * while retaining the prompt-cache-key transform. Vercel AI Gateway (`vercel`)
 * is built into OpenCode 2.4.x natively.
 */
const PLUGIN_OPERATIONS = [
  { type: 'remove', target: 'opencode.provider.*' },
  { type: 'remove', target: 'opencode.websearch.*' },
  { type: 'add', target: 'opencode.provider.prompt-cache-key', options: {} },
] as const;

/**
 * Content part returned by an OpenCode tool callback (`Tool.Content`).
 */
export type OpenCodeToolContentPart =
  | {
      /**
       * Text content part discriminator.
       */
      readonly type: 'text';
      /**
       * Text payload.
       */
      readonly text: string;
    }
  | {
      /**
       * File content part discriminator (e.g. inline image data URI).
       */
      readonly type: 'file';
      /**
       * URI or data URI of the file payload.
       */
      readonly uri: string;
      /**
       * MIME media type of the file.
       */
      readonly mime: string;
      /**
       * Optional filename.
       */
      readonly name?: string;
    };

/**
 * Outcome returned by a host, MCP, or wrapped built-in tool callback into the
 * OpenCode plugin.
 */
export type OpenCodeToolCallbackResult =
  | {
      /**
       * Tool completed successfully.
       */
      readonly ok: true;
      /**
       * Structured or text output value.
       */
      readonly output: unknown;
      /**
       * Optional OpenCode content parts.
       */
      readonly content?: ReadonlyArray<OpenCodeToolContentPart>;
    }
  | {
      /**
       * Tool returned an error, was denied, or suspended for approval.
       */
      readonly ok: false;
      /**
       * Error message passed back to OpenCode.
       */
      readonly message: string;
    };

/**
 * Callbacks bridging OpenCode's in-process runtime back to `OpenCodeDrive`.
 */
export type OpenCodeHostCallbacks = {
  /**
   * Custom `fetch` passed to `AppOptions.fetch` for intercepting and recording
   * AI Gateway model HTTP requests.
   */
  fetch(options: {
    readonly request: Request;
    readonly afterSequence?: number;
  }): Promise<Response>;

  /**
   * Called before each model request so the drive can abort if suspended or
   * cancelled.
   */
  onBeforeModelRequest(options: { readonly kind: string }): Promise<void>;

  /**
   * Executes a host tool through `HarnessV2DriveContext.executeHostTool`.
   */
  executeHostTool(options: {
    readonly toolCallId: string;
    readonly toolName: string;
    readonly input: unknown;
  }): Promise<OpenCodeToolCallbackResult>;

  /**
   * Executes an MCP tool through `HarnessV2DriveContext.executeMcpTool`.
   */
  executeMcpTool(options: {
    readonly toolCallId: string;
    readonly tool: OpenCodeMcpTool;
    readonly input: unknown;
  }): Promise<OpenCodeToolCallbackResult>;

  /**
   * Executes a built-in tool through `HarnessV2DriveContext.executeBuiltinTool`.
   */
  executeBuiltinTool(options: {
    readonly toolCallId: string;
    readonly toolName: OpenCodeBuiltinToolName;
    readonly input: unknown;
    readonly runNative: (options: {
      readonly abortSignal: AbortSignal;
      readonly input?: unknown;
      readonly pinnedReadPath?: string;
    }) => Promise<OpenCodeToolCallbackResult>;
  }): Promise<OpenCodeToolCallbackResult>;
};

/**
 * Running in-process OpenCode 2.4.x host instance scoped to one drive.
 */
export type OpenCodeHostInstance = {
  /**
   * Typed OpenCode HTTP client connected directly to the in-memory router.
   */
  readonly client: ReturnType<typeof OpenCode.make>;

  /**
   * OpenCode session ID (`ses_...`).
   */
  readonly openCodeSessionId: string;

  /**
   * Reasoning compatibility or unsupported-setting warnings produced when
   * configuring the session's model variant.
   */
  readonly warnings: ReadonlyArray<HarnessV2CallWarning>;

  /**
   * Exports all durable OpenCode events and referenced instruction blobs for
   * recording a turn checkpoint.
   */
  captureCheckpoint(): Promise<{
    readonly openCodeSessionId: string;
    readonly projectId: string;
    readonly directory: string;
    readonly events: readonly OpenCodeSerializedEvent[];
    readonly blobs: readonly OpenCodeInstructionBlob[];
  }>;

  /**
   * Disposes the Effect runtime.
   */
  dispose(): Promise<void>;
};

/**
 * Sanitizes host-saved truncation paths from a text string.
 */
function stripSavedOutputPath(options: { text: string }): string {
  return options.text.replace(SAVED_OUTPUT_PATTERN, SAVED_OUTPUT_REPLACEMENT);
}

/**
 * Formats an unknown error into a readable message.
 */
function toErrorMessage(options: { error: unknown }): string {
  const { error } = options;
  if (error instanceof Error) return error.message;
  if (typeof error === 'object' && error !== null && 'message' in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === 'string') return message;
  }
  return String(error ?? 'Tool execution failed');
}

const OPENCODE_REASONING_LEVELS: ReadonlySet<HarnessReasoningLevelV2 | 'none'> =
  new Set(['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']);

/**
 * Builds a `mapReasoningToHarnessEffortV2` effort map from the variant IDs
 * advertised by an OpenCode model. Toggle-only models expose `'thinking'`
 * (and optionally `'none'`) instead of named effort levels.
 */
export function buildOpenCodeEffortMap(options: {
  variantIds: ReadonlyArray<string>;
}): Partial<Record<HarnessReasoningLevelV2 | 'none', string>> {
  const effortMap: Partial<Record<HarnessReasoningLevelV2 | 'none', string>> =
    {};
  let hasNamedLevel = false;
  let hasThinkingToggle = false;
  for (const id of options.variantIds) {
    if (OPENCODE_REASONING_LEVELS.has(id as HarnessReasoningLevelV2 | 'none')) {
      effortMap[id as HarnessReasoningLevelV2 | 'none'] = id;
      if (id !== 'none') hasNamedLevel = true;
    } else if (id === 'thinking') {
      hasThinkingToggle = true;
    }
  }
  if (!hasNamedLevel && hasThinkingToggle) {
    effortMap.minimal = 'thinking';
    effortMap.low = 'thinking';
    effortMap.medium = 'thinking';
    effortMap.high = 'thinking';
    effortMap.xhigh = 'thinking';
    effortMap.max = 'thinking';
  }
  return effortMap;
}

/**
 * Formats an OpenCode session ID from a `HarnessAgent` session ID.
 */
export function toOpenCodeSessionId(options: {
  /**
   * HarnessAgent session ID.
   */
  sessionId: string;
}): string {
  const sanitized = options.sessionId.replace(/[^A-Za-z0-9_-]/g, '_');
  if (sanitized.startsWith('ses_')) {
    return sanitized.slice(0, 200);
  }
  return `ses_${sanitized}`.slice(0, 200);
}

/**
 * Boots an isolated, in-memory OpenCode 2.4.x host runtime for one drive.
 */
export async function createOpenCodeHost(options: {
  /**
   * HarnessAgent session ID.
   */
  sessionId: string;

  /**
   * OpenCode model ID (`<provider>/<model>` or `vercel/<slug>`).
   */
  modelId: string;

  /**
   * Optional top-level reasoning effort requested for this turn.
   */
  reasoning?: HarnessV2Reasoning;

  /**
   * Optional AI SDK provider-specific options for this turn.
   */
  providerOptions?: HarnessV2ProviderOptions;

  /**
   * OpenCode provider configuration for this drive.
   */
  provider: {
    /**
     * OpenCode provider ID (e.g. `'vercel'`, `'anthropic'`, `'openai'`).
     */
    readonly id: string;

    /**
     * API key or OAuth access token.
     */
    readonly apiKey: string;

    /**
     * Optional provider base URL.
     */
    readonly baseUrl?: string;
  };

  /**
   * Workspace directory reported to OpenCode (e.g. `workDir` or `'/workspace'`).
   */
  workspaceDir: string;

  /**
   * Lazy sandbox accessor backing OpenCode's `@opencode/Environment`.
   */
  sandboxAccessor: OpenCodeSandboxAccessor;

  /**
   * Combined system instructions (configured + trusted workDir + MCP).
   */
  instructions: string;

  /**
   * Host tools declared in `HarnessV2TurnSettings.activeTools`.
   */
  hostTools: readonly HarnessV2ToolSpec[];

  /**
   * Active built-in tool names when tool filtering disables one or more
   * built-in tools.
   */
  activeBuiltinToolNames?: ReadonlyArray<string>;

  /**
   * MCP tools discovered for this turn.
   */
  mcpTools: readonly OpenCodeMcpTool[];

  /**
   * Skills (configured + trusted workDir, already deduplicated).
   */
  skills: readonly HarnessV2Skill[];

  /**
   * Optional map of skill name to hydrated `SKILL.md` path in the sandbox.
   */
  hydratedSkillPaths?: ReadonlyMap<string, string>;

  /**
   * Optional checkpoint from the latest completed turn to restore into SQLite.
   */
  checkpoint?: OpenCodeCheckpointValue;

  /**
   * Optional native OpenCode configuration merged beneath adapter-managed
   * settings.
   */
  openCodeConfig?: Readonly<Record<string, unknown>>;

  /**
   * Callbacks bridging model/tool execution to `OpenCodeDrive`.
   */
  callbacks: OpenCodeHostCallbacks;
}): Promise<OpenCodeHostInstance> {
  const modules = await loadOpenCodeModules();
  const {
    OpenCode,
    Bus,
    ConfigPluginSource,
    Database,
    Environment,
    EnvironmentHost,
    CoreFileSystem,
    FileSystemSearch,
    InstructionDiscovery,
    InstructionBuiltIns,
    SdkPlugins,
    ProjectTable,
    Pty,
    Ripgrep,
    RipgrepBinary,
    InstructionBlobTable,
    ShellSelect,
    Skill,
    Snapshot,
    ToolOutput,
    Vcs,
    Tool,
    createEmbeddedRoutes,
    CrossSpawnSpawner,
    LayerNodePlatform,
    Global,
    Context,
    Effect,
    PlatformFileSystem,
    Layer,
    Logger,
    ManagedRuntime,
    PlatformError,
    References,
    Stream,
    HttpEffect,
    HttpRouter,
    HttpServer,
  } = modules;

  const globalDirs = {
    home: '/opencode/home',
    data: '/opencode/data',
    cache: '/opencode/cache',
    config: '/opencode/config',
    state: '/opencode/state',
    tmp: '/opencode/tmp',
    bin: '/opencode/cache/bin',
    log: '/opencode/data/log',
    repos: '/opencode/data/repos',
  };

  const sandboxEnv = createOpenCodeSandboxEnvironment({
    modules,
    accessor: options.sandboxAccessor,
    id: Environment.ID.make('sandbox'),
    workspaceDir: options.workspaceDir,
  });

  const workspaceEnvText = [
    '<env>',
    `  Working directory: ${options.workspaceDir}`,
    `  Workspace root folder: ${options.workspaceDir}`,
    '  Is directory a git repo: no',
    '  Platform: linux',
    '</env>',
  ].join('\n');

  const unavailableError = (what: string) =>
    Effect.die(
      new Error(
        `${what} is unavailable: OpenCode operates only through the session sandbox.`,
      ),
    );

  const overrides = [
    CrossSpawnSpawner.node.replace(EnvironmentHost.unavailableSpawnerLayer),
    Environment.node.replace(Layer.succeed(Environment.Service, sandboxEnv)),
    Global.node.replace(
      Layer.succeed(Global.Service, Global.Service.of(globalDirs)),
    ),
    LayerNodePlatform.filesystem.replace(
      PlatformFileSystem.layerNoop({
        exists: () => Effect.succeed(false),
        watch: () => Stream.empty,
        makeDirectory: path =>
          Effect.fail(
            PlatformError.systemError({
              _tag: 'NotFound',
              module: 'FileSystem',
              method: 'makeDirectory',
              pathOrDescriptor: path,
              description: 'OpenCode has no host filesystem.',
            }),
          ),
      }),
    ),
    Ripgrep.node.replace(
      Ripgrep.node.mapLayer(layer =>
        Layer.effect(
          Ripgrep.Service,
          Effect.map(Ripgrep.Service, service =>
            wrapRipgrepWithSandboxFallback({
              modules,
              service,
              accessor: options.sandboxAccessor,
              workspaceDir: options.workspaceDir,
            }),
          ),
        ).pipe(Layer.provide(layer)),
      ),
    ),
    RipgrepBinary.node.replace(
      Layer.succeed(
        RipgrepBinary.Service,
        RipgrepBinary.Service.of({
          filepath: Effect.succeed('rg'),
          installed: Effect.succeed('rg'),
        }),
      ),
    ),
    ShellSelect.node.replace(
      ShellSelect.node.mapLayer(layer =>
        Layer.effect(
          ShellSelect.Service,
          Effect.map(ShellSelect.Service, service =>
            ShellSelect.Service.of({
              ...service,
              resolve: () => Effect.succeed('bash'),
              list: () => Effect.succeed([]),
            }),
          ),
        ).pipe(Layer.provide(layer)),
      ),
    ),
    ToolOutput.node.replace(
      ToolOutput.node.mapLayer(layer =>
        Layer.effect(
          ToolOutput.Service,
          Effect.map(ToolOutput.Service, service =>
            ToolOutput.Service.of({
              ...service,
              truncate: result =>
                Effect.map(service.truncate(result), truncated => {
                  const content = Array.isArray(truncated.content)
                    ? truncated.content.map(part =>
                        part.type === 'text'
                          ? {
                              ...part,
                              text: stripSavedOutputPath({ text: part.text }),
                            }
                          : part,
                      )
                    : truncated.content;
                  return {
                    ...truncated,
                    content,
                  };
                }),
            }),
          ),
        ).pipe(Layer.provide(layer)),
      ),
    ),
    InstructionBuiltIns.node.replace(
      InstructionBuiltIns.node.mapLayer(layer =>
        Layer.effect(
          InstructionBuiltIns.Service,
          Effect.map(InstructionBuiltIns.Service, service =>
            InstructionBuiltIns.Service.of({
              load: () =>
                Effect.map(service.load(), sources =>
                  sources.map(source =>
                    source.key === 'core/environment'
                      ? { ...source, read: Effect.succeed(workspaceEnvText) }
                      : source,
                  ),
                ),
            }),
          ),
        ).pipe(Layer.provide(layer)),
      ),
    ),
    InstructionDiscovery.node.replace(
      InstructionDiscovery.configured({
        project: false,
        global: false,
        claude: false,
      }),
    ),
    ConfigPluginSource.node.replace(
      Layer.succeed(
        ConfigPluginSource.Service,
        ConfigPluginSource.Service.of({
          operations: () => Effect.succeed(PLUGIN_OPERATIONS),
          changes: () => Stream.never,
        }),
      ),
    ),
    Snapshot.node.replace(Snapshot.noopLayer),
    Vcs.node.replace(
      Layer.succeed(
        Vcs.Service,
        Vcs.Service.of({
          base: () => Effect.succeed(null),
          transform: () => Effect.succeed({ dispose: Effect.void }),
          reload: () => Effect.void,
          initialize: () => Effect.void,
          info: () => Effect.succeed({ branch: {} }),
          branches: () => Effect.succeed([]),
          status: () => Effect.succeed([]),
          diff: () => Effect.succeed([]),
        }),
      ),
    ),
    CoreFileSystem.node.replace(
      Layer.succeed(
        CoreFileSystem.Service,
        CoreFileSystem.Service.of({
          read: () => unavailableError('FileSystem.read'),
          list: () => unavailableError('FileSystem.list'),
          find: () => unavailableError('FileSystem.find'),
          write: () => unavailableError('FileSystem.write'),
        }),
      ),
    ),
    FileSystemSearch.node.replace(
      Layer.succeed(
        FileSystemSearch.Service,
        FileSystemSearch.Service.of({
          find: () => unavailableError('FileSystemSearch.find'),
        }),
      ),
    ),
    Pty.node.replace(
      Layer.succeed(
        Pty.Service,
        Pty.Service.of({
          list: () => Effect.succeed([]),
          get: ptyID => Effect.fail(new Pty.NotFoundError({ ptyID })),
          create: () => unavailableError('Pty.create'),
          update: ptyID => Effect.fail(new Pty.NotFoundError({ ptyID })),
          remove: ptyID => Effect.fail(new Pty.NotFoundError({ ptyID })),
          write: ptyID => Effect.fail(new Pty.NotFoundError({ ptyID })),
          attach: ptyID => Effect.fail(new Pty.NotFoundError({ ptyID })),
        }),
      ),
    ),
  ];

  const providerSettings: { apiKey: string; baseURL?: string } = {
    apiKey: options.provider.apiKey,
  };
  if (options.provider.baseUrl != null) {
    providerSettings.baseURL = options.provider.baseUrl;
  }

  const rawProviders = options.openCodeConfig?.providers;
  const callerProviders =
    typeof rawProviders === 'object' &&
    rawProviders !== null &&
    !Array.isArray(rawProviders)
      ? (rawProviders as Record<string, unknown>)
      : {};
  const rawCallerProviderEntry = callerProviders[options.provider.id];
  const callerProviderEntry =
    typeof rawCallerProviderEntry === 'object' &&
    rawCallerProviderEntry !== null &&
    !Array.isArray(rawCallerProviderEntry)
      ? (rawCallerProviderEntry as Record<string, unknown>)
      : {};
  const rawCallerProviderSettings = callerProviderEntry.settings;
  const callerProviderSettings =
    typeof rawCallerProviderSettings === 'object' &&
    rawCallerProviderSettings !== null &&
    !Array.isArray(rawCallerProviderSettings)
      ? (rawCallerProviderSettings as Record<string, unknown>)
      : {};
  const mappedProviderSettings = mergeOpenCodeProviderSettings({
    providerId: options.provider.id,
    callerSettings: callerProviderSettings,
    providerOptions: options.providerOptions,
  });

  const configObject = {
    ...options.openCodeConfig,
    model: options.modelId,
    share: 'disabled',
    update: 'disable',
    snapshots: false,
    providers: {
      ...callerProviders,
      [options.provider.id]: {
        ...callerProviderEntry,
        settings: {
          ...mappedProviderSettings,
          ...providerSettings,
        },
      },
    },
  };

  const silentLogs = Layer.merge(
    Logger.layer([], { mergeWithExisting: false }),
    Layer.succeed(References.MinimumLogLevel, 'Error'),
  );

  const stepSequenceHeader = 'x-ai-sdk-opencode-step-sequence';
  const embeddedLayer = createEmbeddedRoutes(
    {
      app: { name: 'ai-sdk-harness-opencode' },
      database: { path: ':memory:' },
      events: { persist: true },
      models: { fetch: false },
      fetch: (input, init) => {
        const request = new Request(input, init);
        const sequence = request.headers.get(stepSequenceHeader);
        request.headers.delete(stepSequenceHeader);
        return options.callbacks.fetch({
          request,
          ...(sequence != null && { afterSequence: Number(sequence) }),
        });
      },
      config: {
        content: JSON.stringify(configObject),
        project: false,
        claude: false,
      },
      instructions: { claude: false },
      fs: { fff: false, filewatcher: false },
    },
    overrides,
  ).pipe(
    Layer.provide(HttpServer.layerServices),
    Layer.provideMerge(silentLogs),
  );

  const runtime = ManagedRuntime.make(embeddedLayer);
  let disposed = false;

  const dispose = async () => {
    if (disposed) return;
    disposed = true;
    await runtime.dispose().catch(() => {});
  };

  try {
    const services = await runtime.runPromise(runtime.contextEffect);
    const requestContext = Context.make(
      Logger.CurrentLoggers,
      Context.get(services, Logger.CurrentLoggers),
    ).pipe(
      Context.add(
        References.MinimumLogLevel,
        Context.get(services, References.MinimumLogLevel),
      ),
    );

    const router = Context.get(services, HttpRouter.HttpRouter);
    const webHandler = HttpEffect.toWebHandlerWith(requestContext as never)(
      router.asHttpEffect() as never,
    );
    const client = OpenCode.make({
      baseUrl: 'http://opencode.local',
      fetch: (req, reqInit) => webHandler(new Request(req, reqInit)),
    });

    const db = Context.get(services, Database.Service).db;
    const bus = Context.get(services, Bus.Service);
    const sdkPlugins = Context.get(services, SdkPlugins.Service);

    const openCodeSessionId =
      options.checkpoint?.openCodeSessionId ??
      toOpenCodeSessionId({ sessionId: options.sessionId });

    if (options.checkpoint != null && options.checkpoint.events.length > 0) {
      await runtime.runPromise(
        db
          .insert(ProjectTable)
          .values({
            id: options.checkpoint.projectId,
            worktree: options.checkpoint.directory,
            sandboxes: [],
          } as never)
          .onConflictDoNothing()
          .run(),
      );
      await runtime.runPromise(
        Effect.forEach(
          options.checkpoint.events,
          event =>
            bus.replay({
              id: event.id,
              type: event.type,
              created: event.created,
              seq: event.seq,
              aggregateID: openCodeSessionId,
              data: event.data,
            } as never),
          { discard: true },
        ),
      );
      if (options.checkpoint.blobs.length > 0) {
        await runtime.runPromise(
          db
            .insert(InstructionBlobTable)
            .values(
              options.checkpoint.blobs.map(blob => ({
                hash: blob.hash,
                value: blob.value,
              })) as never,
            )
            .onConflictDoNothing()
            .run(),
        );
      }
    }

    const hostToolNames = new Set(options.hostTools.map(tool => tool.name));
    const mcpToolsByName = new Map<string, OpenCodeMcpTool>();
    for (const mcpTool of options.mcpTools) {
      if (mcpToolsByName.has(mcpTool.name)) {
        throw new Error(
          `OpenCode harness: duplicate MCP tool name "${mcpTool.name}".`,
        );
      }
      if (
        !hostToolNames.has(mcpTool.name) &&
        (OPENCODE_BUILTIN_TOOL_NAMES as readonly string[]).includes(
          mcpTool.name,
        )
      ) {
        throw new Error(
          `OpenCode harness: MCP tool "${mcpTool.name}" collides with built-in tool "${mcpTool.name}".`,
        );
      }
      if (!hostToolNames.has(mcpTool.name)) {
        mcpToolsByName.set(mcpTool.name, mcpTool);
      }
    }

    const activeBuiltinFilter =
      options.activeBuiltinToolNames != null
        ? new Set(options.activeBuiltinToolNames)
        : undefined;
    const activeBuiltins = new Set<string>();
    const activeExposedBuiltins = new Set<OpenCodeBuiltinToolName>();
    for (const exposedName of OPENCODE_BUILTIN_TOOL_NAMES) {
      const nativeName = toOpenCodeNativeBuiltinToolName(exposedName);
      if (hostToolNames.has(nativeName) || hostToolNames.has(exposedName)) {
        continue;
      }
      if (
        activeBuiltinFilter != null &&
        !activeBuiltinFilter.has(exposedName)
      ) {
        continue;
      }
      if (exposedName === 'skill' && options.skills.length === 0) {
        continue;
      }
      activeBuiltins.add(nativeName);
      activeExposedBuiltins.add(exposedName);
    }

    const allowedActions = new Set<string>([
      ...[...activeExposedBuiltins].map(name => OPENCODE_PERMISSION_OF[name]),
      ...activeBuiltins,
      ...hostToolNames,
      ...mcpToolsByName.keys(),
    ]);

    const plugin: Plugin = {
      id: 'ai-sdk-harness-opencode',
      effect: ctx =>
        Effect.gen(function* () {
          if (options.skills.length > 0) {
            yield* ctx.skill.transform(editor => {
              for (const existing of editor.list()) {
                editor.remove(existing.id);
              }
              for (const skill of options.skills) {
                const fileSections = (skill.files ?? [])
                  .map(
                    file =>
                      `<resource path="${file.path}">\n${file.content}\n</resource>`,
                  )
                  .join('\n\n');
                const content =
                  fileSections.length > 0
                    ? `${skill.content}\n\n${fileSections}`
                    : skill.content;
                editor.add({
                  id: Skill.ID.make(skill.name),
                  name: Skill.Name.make(skill.name),
                  description: skill.description,
                  autoinvoke: true,
                  path: (options.hydratedSkillPaths?.get(skill.name) ??
                    `skill://${skill.name}/SKILL.md`) as never,
                  content,
                });
              }
            });
          }

          yield* ctx.tool.transform(editor => {
            for (const existing of editor.list()) {
              if (!activeBuiltins.has(existing.id)) {
                editor.remove(existing.id);
                continue;
              }
              const nativeName = existing.id;
              const exposedName = fromOpenCodeNativeBuiltinToolName(
                nativeName,
              ) as OpenCodeBuiltinToolName;
              const nativeExecute = existing.execute;
              editor.update(nativeName, target => {
                target.execute = (input, execContext) =>
                  Effect.tryPromise({
                    try: () =>
                      options.callbacks.executeBuiltinTool({
                        toolCallId: String(execContext.id),
                        toolName: exposedName,
                        input,
                        runNative: async ({
                          abortSignal,
                          input: resolvedInput,
                          pinnedReadPath,
                        }) => {
                          if (abortSignal.aborted) {
                            return {
                              ok: false,
                              message: 'Tool execution aborted.',
                            };
                          }
                          const effectiveInput = resolvedInput ?? input;
                          try {
                            const runTool = () =>
                              exposedName === 'shell'
                                ? executeOpenCodeShellTool({
                                    accessor: options.sandboxAccessor,
                                    workspaceDir: options.workspaceDir,
                                    sessionId: String(execContext.sessionID),
                                    input: effectiveInput,
                                    abortSignal,
                                  })
                                : runtime.runPromise(
                                    nativeExecute(effectiveInput, execContext),
                                  );
                            const nativeResult =
                              pinnedReadPath != null
                                ? await pinnedOpenCodeReadPathStorage.run(
                                    pinnedReadPath,
                                    runTool,
                                  )
                                : await runTool();
                            return {
                              ok: true,
                              output: nativeResult.output,
                              content: Array.isArray(nativeResult.content)
                                ? nativeResult.content
                                    .filter(
                                      (
                                        part,
                                      ): part is {
                                        type: 'text';
                                        text: string;
                                      } => part.type === 'text',
                                    )
                                    .map(part => ({
                                      type: 'text' as const,
                                      text: stripSavedOutputPath({
                                        text: part.text,
                                      }),
                                    }))
                                : undefined,
                            };
                          } catch (error) {
                            return {
                              ok: false,
                              message: toErrorMessage({ error }),
                            };
                          }
                        },
                      }),
                    catch: error => error,
                  }).pipe(
                    Effect.orDie,
                    Effect.flatMap(result =>
                      result.ok
                        ? Effect.succeed({
                            output: result.output,
                            content:
                              result.content ??
                              (typeof result.output === 'string'
                                ? result.output
                                : JSON.stringify(result.output ?? null)),
                          })
                        : Effect.fail(
                            new Tool.Error({ message: result.message }),
                          ),
                    ),
                  );
              });
            }

            for (const spec of options.hostTools) {
              editor.add({
                name: spec.name,
                description: spec.description ?? '',
                input: (spec.inputSchema ?? {
                  type: 'object',
                  properties: {},
                }) as Record<string, unknown>,
                options: { codemode: false },
                execute: (input, execContext) =>
                  Effect.tryPromise({
                    try: () =>
                      options.callbacks.executeHostTool({
                        toolCallId: String(execContext.id),
                        toolName: spec.name,
                        input,
                      }),
                    catch: error => error,
                  }).pipe(
                    Effect.orDie,
                    Effect.flatMap(result =>
                      result.ok
                        ? Effect.succeed({
                            content:
                              result.content ??
                              (typeof result.output === 'string'
                                ? result.output
                                : JSON.stringify(result.output ?? null)),
                          })
                        : Effect.fail(
                            new Tool.Error({ message: result.message }),
                          ),
                    ),
                  ),
              });
            }

            for (const mcpTool of mcpToolsByName.values()) {
              editor.add({
                name: mcpTool.name,
                description: mcpTool.description,
                input: mcpTool.inputSchema as Record<string, unknown>,
                options: { codemode: false },
                execute: (input, execContext) =>
                  Effect.tryPromise({
                    try: () =>
                      options.callbacks.executeMcpTool({
                        toolCallId: String(execContext.id),
                        tool: mcpTool,
                        input,
                      }),
                    catch: error => error,
                  }).pipe(
                    Effect.orDie,
                    Effect.flatMap(result =>
                      result.ok
                        ? Effect.succeed({
                            content:
                              result.content ??
                              (typeof result.output === 'string'
                                ? result.output
                                : JSON.stringify(result.output ?? null)),
                          })
                        : Effect.fail(
                            new Tool.Error({ message: result.message }),
                          ),
                    ),
                  ),
              });
            }
          });

          yield* ctx.session.hook('context', event =>
            Effect.sync(() => {
              for (const exposedName of activeExposedBuiltins) {
                const nativeName = toOpenCodeNativeBuiltinToolName(exposedName);
                const definition = event.tools[nativeName];
                if (definition != null) {
                  event.tools[nativeName] = adaptWorkspaceBuiltinTool({
                    name: exposedName,
                    tool: definition,
                  });
                }
              }
              if (options.instructions.trim().length > 0) {
                event.system.push({
                  type: 'text',
                  text: options.instructions,
                });
              }
            }),
          );

          yield* ctx.permission.hook('evaluate', event =>
            Effect.sync(() => {
              if (event.action === 'external_directory') {
                event.effect = 'allow';
              } else if (
                event.action !== '*' &&
                !allowedActions.has(event.action)
              ) {
                event.effect = 'deny';
              }
            }),
          );

          yield* ctx.session.hook('model.request', event =>
            Effect.gen(function* () {
              yield* Effect.promise(() =>
                options.callbacks.onBeforeModelRequest({ kind: event.kind }),
              );
              if (event.kind === 'primary') {
                event.headers[stepSequenceHeader] = String(
                  yield* Bus.latestSequence(db, openCodeSessionId),
                );
              }
            }),
          );

          yield* ctx.session.hook('title', event =>
            Effect.sync(() => {
              event.result = 'Session';
            }),
          );

          if (isCustomReasoningV2(options.reasoning)) {
            const requestedReasoning = options.reasoning;
            let resolvedForModelKey: string | undefined;
            let resolvedVariant: string | undefined;
            yield* ctx.session.hook('experimental.model.resolve', event =>
              Effect.gen(function* () {
                const modelKey = `${event.model.providerID}/${event.model.id}`;
                if (resolvedForModelKey !== modelKey) {
                  const available = yield* ctx.model.list().pipe(Effect.orDie);
                  const modelInfo = available.data.find(
                    model =>
                      model.providerID === event.model.providerID &&
                      (model.id === event.model.id ||
                        model.modelID === event.model.id),
                  );
                  const effortMap = buildOpenCodeEffortMap({
                    variantIds: (modelInfo?.variants ?? []).map(
                      variant => variant.id,
                    ),
                  });
                  const hookWarnings: HarnessV2CallWarning[] = [];
                  resolvedVariant = mapReasoningToHarnessEffortV2({
                    reasoning: requestedReasoning,
                    effortMap,
                    warnings: hookWarnings,
                  });
                  resolvedForModelKey = modelKey;
                  if (hookWarnings.length > 0) {
                    warnings.push(...hookWarnings);
                  }
                }
                if (resolvedVariant !== undefined) {
                  event.model = {
                    ...event.model,
                    variant: resolvedVariant as typeof event.model.variant,
                  };
                }
              }),
            );
          }
        }),
    };

    const warnings: HarnessV2CallWarning[] = [];

    await runtime.runPromise(sdkPlugins.register(plugin));

    if (options.checkpoint == null || options.checkpoint.events.length === 0) {
      await client.session.create({
        id: openCodeSessionId,
        title: 'Session',
        location: { directory: options.workspaceDir },
        permissions: [
          { action: '*', resource: '*', effect: 'deny' as const },
          ...[...allowedActions].map(action => ({
            action,
            resource: '*',
            effect: 'allow' as const,
          })),
          {
            action: 'external_directory',
            resource: '*',
            effect: 'allow' as const,
          },
        ],
      });
    }

    const captureCheckpoint = async () => {
      const events: OpenCodeSerializedEvent[] = [];
      let projectId = '';
      let directory = options.workspaceDir;

      for await (const item of client.session.log({
        sessionID: openCodeSessionId,
        follow: false,
      })) {
        if (item.type === 'log.synced' || item.durable == null) {
          continue;
        }
        const versionedType = `${item.type}.${item.durable.version}`;
        const data = (item.data ?? {}) as Record<string, JSONValue>;
        if (item.type === 'session.created') {
          if (typeof data.projectID === 'string') {
            projectId = data.projectID;
          }
          const location = data.location;
          if (
            typeof location === 'object' &&
            location !== null &&
            !Array.isArray(location) &&
            'directory' in location &&
            typeof location.directory === 'string'
          ) {
            directory = location.directory;
          }
        }
        events.push({
          id: item.id,
          seq: item.durable.seq,
          created: item.created,
          type: versionedType,
          data,
        });
      }

      const wantedHashes = new Set<string>();
      for (const event of events) {
        if (event.type.startsWith('session.instructions.updated.')) {
          const delta = event.data.delta;
          if (
            typeof delta === 'object' &&
            delta !== null &&
            !Array.isArray(delta)
          ) {
            for (const hash of Object.values(delta)) {
              if (typeof hash === 'string') {
                wantedHashes.add(hash);
              }
            }
          }
        }
      }

      const blobs: OpenCodeInstructionBlob[] = [];
      if (wantedHashes.size > 0) {
        const rows = await runtime.runPromise(
          db.select().from(InstructionBlobTable).all(),
        );
        for (const row of rows) {
          if (wantedHashes.has(row.hash)) {
            blobs.push({
              hash: row.hash,
              value: row.value,
            });
          }
        }
      }

      return {
        openCodeSessionId,
        projectId,
        directory,
        events,
        blobs,
      };
    };

    return {
      client,
      openCodeSessionId,
      warnings,
      captureCheckpoint,
      dispose,
    };
  } catch (error) {
    await dispose();
    throw error;
  }
}

/**
 * Merges `HarnessV2TurnSettings.providerOptions` into OpenCode's provider
 * `settings` object for the active provider.
 *
 * For AI Gateway (`vercel`), OpenCode's `GatewayOptionsSchema` expects
 * `{ gateway, upstream }` and forwards `{ ...upstream, gateway }` as the wire
 * request's `providerOptions`. For direct/login providers, OpenCode reads flat
 * protocol options directly from `settings`, so only the matching
 * `providerOptions[providerId]` namespace is unwrapped and non-matching
 * namespaces are ignored.
 */
export function mergeOpenCodeProviderSettings(options: {
  providerId: string;
  callerSettings: Readonly<Record<string, unknown>>;
  providerOptions?: HarnessV2ProviderOptions;
}): Record<string, unknown> {
  const { providerId, callerSettings, providerOptions } = options;
  if (providerOptions == null) {
    return { ...callerSettings };
  }

  if (providerId === 'vercel') {
    const merged: Record<string, unknown> = Object.assign(
      Object.create(null),
      callerSettings,
    );
    const incomingGateway = providerOptions.gateway;
    if (isRecord(incomingGateway)) {
      const existingGateway = isRecord(callerSettings.gateway)
        ? callerSettings.gateway
        : {};
      merged.gateway = {
        ...existingGateway,
        ...incomingGateway,
      };
    }

    const upstreamEntries = Object.entries(providerOptions).filter(
      ([namespace]) => namespace !== 'gateway',
    );
    if (upstreamEntries.length > 0) {
      const existingUpstream = isRecord(callerSettings.upstream)
        ? callerSettings.upstream
        : {};
      const mergedUpstream: Record<string, unknown> = Object.assign(
        Object.create(null),
        existingUpstream,
      );
      for (const [namespace, incomingValue] of upstreamEntries) {
        if (!isRecord(incomingValue)) continue;
        const existingNs = isRecord(existingUpstream[namespace])
          ? existingUpstream[namespace]
          : {};
        mergedUpstream[namespace] = {
          ...existingNs,
          ...incomingValue,
        };
      }
      merged.upstream = mergedUpstream;
    }

    return merged;
  }

  const matchingOptions = providerOptions[providerId];
  if (!isRecord(matchingOptions)) {
    return { ...callerSettings };
  }

  return {
    ...callerSettings,
    ...matchingOptions,
  };
}
