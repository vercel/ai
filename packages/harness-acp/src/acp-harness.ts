import {
  HARNESS_V1_BUILTIN_TOOLS,
  type HarnessV1,
  type HarnessV1CredentialForwarding,
  type HarnessV1MintBridgeTokenCallback,
  type HarnessV1PortEndpoint,
} from '@ai-sdk/harness';
import type { SandboxChannelReconnectOptions } from '@ai-sdk/harness/utils';
import type { ToolSet } from '@ai-sdk/provider-utils';
import { z } from 'zod/v4';
import type { ACPAuthenticationMode, ACPClientApp } from './acp-auth';
import {
  createACPV1,
  type ACPAskUserQuestionsSettings,
  type ACPV1Settings,
} from './v1';
import {
  acpColdSessionStateSchema,
  acpTurnStartConfigSchema,
} from './v1/acp-v1-bridge-protocol';
import { VERSION } from './version';

const ACP_CLIENT_APP = {
  name: 'ai-sdk-harness-acp',
  version: VERSION,
} as const satisfies ACPClientApp;

export type ACPHarnessSettings<
  TBuiltinTools extends ToolSet = {},
  TAskUserQuestions extends ACPAskUserQuestionsSettings | undefined =
    | ACPAskUserQuestionsSettings
    | undefined,
> = {
  readonly builtinTools?: TBuiltinTools;
  /**
   * MCP server definitions keyed by server name. Each definition uses the
   * underlying runtime's native MCP server configuration format.
   */
  readonly mcpServers?: Record<string, unknown>;
  /**
   * Classifies an ACP tool call that did not resolve to a host tool as a
   * dynamic MCP tool call.
   */
  readonly isMcpToolCall: ACPV1Settings['isMcpToolCall'];
  /**
   * Resolves an ACP tool call to the host tool it invokes. Host tools are
   * exposed to the ACP agent through the harness-owned MCP server.
   */
  readonly resolveHostToolCall: ACPV1Settings['resolveHostToolCall'];
  readonly port?: number;
  /**
   * Override the host endpoint used to connect to the sandbox bridge. Required
   * together with `port` when using a basic sandbox session.
   */
  readonly portEndpoint?: HarnessV1PortEndpoint;
  readonly startupTimeoutMs?: number;
  /**
   * Abort a running turn when its host disconnects and does not reconnect
   * within this many milliseconds, so the turn stops spending. A suspended
   * turn is exempt. Unset keeps the turn running until it finishes.
   */
  readonly hostDisconnectTimeoutMs?: number;
  /**
   * Configures reconnection attempts after an established bridge connection
   * drops. The reconnect window includes connection establishment and
   * backoff delays. Defaults to 30 seconds with exponential backoff from 50
   * milliseconds up to 2 seconds.
   */
  readonly reconnect?: SandboxChannelReconnectOptions;
  /**
   * WebSocket ping interval in milliseconds. Defaults to 20_000. Set to 0 to
   * disable. Two unanswered pings terminate the socket and trigger reconnect.
   */
  readonly keepAliveMs?: number;
  readonly clientApp?: ACPClientApp;
  readonly version?: ACPV1Settings['version'];
  readonly harnessId: ACPV1Settings['harnessId'];
  readonly auth?: ACPAuthenticationMode;
  readonly resolveAuthenticationEnvironment?: ACPV1Settings['resolveAuthenticationEnvironment'];
  readonly source: ACPV1Settings['source'];
  readonly executable: ACPV1Settings['executable'];
  readonly args?: ACPV1Settings['args'];
  readonly forwardEnv?: ACPV1Settings['forwardEnv'];
  readonly credentialEnv?: ACPV1Settings['credentialEnv'];
  readonly credentialBrokering?: ACPV1Settings['credentialBrokering'];
  readonly authenticationFiles?: ACPV1Settings['authenticationFiles'];
  readonly prepareSandbox?: ACPV1Settings['prepareSandbox'];
  /**
   * Customizes each credential value before it is forwarded into a sandbox
   * process. This does not restrict which credentials the harness adapter can
   * discover, read, or otherwise access in the host process.
   */
  readonly credentialForwarding?: HarnessV1CredentialForwarding;
  readonly env?: ACPV1Settings['env'];
  readonly authentication?: ACPV1Settings['authentication'];
  readonly clientCapabilities?: ACPV1Settings['clientCapabilities'];
  readonly bridgeClientCapabilities?: ACPV1Settings['bridgeClientCapabilities'];
  readonly providerAuthentication?: ACPV1Settings['providerAuthentication'];
  /**
   * Maps the HarnessAgent model identifier to an ACP session operation.
   */
  readonly modelMapping: ACPV1Settings['modelMapping'];
  readonly skillsDirectory?: ACPV1Settings['skillsDirectory'];
  readonly instructionMapping?: ACPV1Settings['instructionMapping'];
  readonly outputSchemaMapping?: ACPV1Settings['outputSchemaMapping'];
  /**
   * Transport used for the harness-owned MCP server that exposes host tools to
   * the ACP agent. Defaults to `stdio`. Set this to `http` for
   * agents that only accept HTTP or SSE MCP servers from the client,
   * which requires the agent to advertise
   * `agentCapabilities.mcpCapabilities.http`.
   */
  readonly hostToolMcpTransport?: ACPV1Settings['hostToolMcpTransport'];
  /**
   * Non-text tool model output the ACP agent can deliver to its
   * model. Text is always supported. Undeclared image content is omitted
   * with a warning. Defaults to an empty list.
   */
  readonly nonTextContentTypes?: ACPV1Settings['nonTextContentTypes'];
  readonly askUserQuestions?: TAskUserQuestions;
  /**
   * Custom ACP extension methods sent as agent-to-client JSON-RPC requests
   * that the bridge forwards as `raw` stream parts and answers with `{}`
   * instead of JSON-RPC method-not-found errors.
   */
  readonly customExtensionMethods?: ACPV1Settings['customExtensionMethods'];
  readonly permissionModeMapping?: ACPV1Settings['permissionModeMapping'];
  /**
   * Paths relative to the session working directory (files or directories)
   * that the ACP agent must not write to without host approval. Under the
   * `allow-reads` and `allow-edits` permission modes, `edit`, `delete`, and
   * `move` permission requests touching these paths always require approval.
   * `.agents/skills` is always protected. `allow-all` is unaffected.
   */
  readonly writeProtectedPaths?: ACPV1Settings['writeProtectedPaths'];
  readonly session?: ACPV1Settings['session'];
  // TODO: Remove in the next major version.
  /**
   * @deprecated Sandbox bridge authentication now uses adapter-generated
   * Ed25519 keys. This setting is ignored and emits a warning.
   */
  readonly mintBridgeToken?: HarnessV1MintBridgeTokenCallback;
};

const ACP_BUILTIN_TOOLS = {} as const satisfies ToolSet;

const acpBridgeCoordsSchema = z.object({
  port: z.number(),
  privateKey: z.string(),
  lastSeenEventId: z.number(),
  sandboxId: z.string().optional(),
  stateDir: z.string().optional(),
});

const acpResumeStateSchema = z.object({
  agentIdentity: z.string(),
  authenticationProfile: z
    .object({
      digest: z.string(),
      acpMethodId: z.string().optional(),
      providerKind: z.enum(['direct', 'ai-gateway']),
      providerMode: z.enum(['auto', 'direct', 'ai-gateway']).optional(),
      gatewayCredentialSource: z
        .enum(['AI_GATEWAY_API_KEY', 'VERCEL_OIDC_TOKEN'])
        .nullable()
        .optional(),
    })
    .optional(),
  sandboxCredentialEnvironment: z.record(z.string(), z.string()).optional(),
  acpSessionId: z.string().optional(),
  bridge: acpBridgeCoordsSchema.optional(),
  coldSession: acpColdSessionStateSchema.optional(),
  turnStartConfig: acpTurnStartConfigSchema.optional(),
  recovery: z
    .object({
      mode: z.enum(['disk-replay', 'lossy-rerun']),
      reason: z.string(),
    })
    .optional(),
  restoration: z
    .object({
      method: z.enum(['resume', 'load']),
    })
    .optional(),
  initialGuidanceApplied: z.boolean().optional(),
  instructionsFingerprint: z.string().optional(),
  skillsDirectory: z.string().optional(),
});

type ACPBridgeCoords = z.infer<typeof acpBridgeCoordsSchema>;

type ACPHarnessTools<
  TBuiltinTools extends ToolSet,
  TAskUserQuestions,
> = TBuiltinTools &
  ([TAskUserQuestions] extends [undefined]
    ? {}
    : {
        askUserQuestions: typeof HARNESS_V1_BUILTIN_TOOLS.askUserQuestions;
      });

export function createACP<
  TBuiltinTools extends ToolSet = {},
  TAskUserQuestions extends ACPAskUserQuestionsSettings | undefined = undefined,
>(
  settings: ACPHarnessSettings<TBuiltinTools, TAskUserQuestions>,
): HarnessV1<ACPHarnessTools<TBuiltinTools, TAskUserQuestions>> {
  const version = (settings as { readonly version?: string }).version ?? 'v1';
  switch (version) {
    case 'v1': {
      const clientApp = settings.clientApp ?? ACP_CLIENT_APP;
      const builtinTools =
        settings.askUserQuestions == null
          ? (settings.builtinTools ?? (ACP_BUILTIN_TOOLS as TBuiltinTools))
          : {
              ...(settings.builtinTools ??
                (ACP_BUILTIN_TOOLS as TBuiltinTools)),
              askUserQuestions: HARNESS_V1_BUILTIN_TOOLS.askUserQuestions,
            };
      return createACPV1({
        settings,
        builtinTools,
        port: settings.port,
        portEndpoint: settings.portEndpoint,
        startupTimeoutMs: settings.startupTimeoutMs,
        hostDisconnectTimeoutMs: settings.hostDisconnectTimeoutMs,
        reconnect: settings.reconnect,
        keepAliveMs: settings.keepAliveMs,
        clientApp,
        lifecycleStateSchema: acpResumeStateSchema satisfies z.ZodType<{
          bridge?: ACPBridgeCoords;
        }>,
      }) as HarnessV1<ACPHarnessTools<TBuiltinTools, TAskUserQuestions>>;
    }
    default:
      throw new Error(
        `Unsupported ACP protocol version ${JSON.stringify(version)}. Supported versions: "v1".`,
      );
  }
}
