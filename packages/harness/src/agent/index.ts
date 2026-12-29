import type { HarnessAgentSession as InternalV1HarnessAgentSession } from './harness-agent-session';
import type { HarnessAgentSession as InternalV2HarnessAgentSession } from './v2/harness-agent-session';

export { HarnessAgent } from './harness-agent';
export { createHarnessSandboxTemplate } from './create-harness-sandbox-template';
export type { HarnessAllTools } from './harness-agent-tool-types';
export type {
  AbsoluteFilePathGlobPattern,
  BashCommandRule,
  BashCommandToken,
  BuiltinToolApprovalPolicy,
  BuiltinToolCategoryPolicy,
  FilePathRule,
  HarnessAgentAuthentication,
  HarnessAgentAuthenticationConfig,
  HarnessAgentAuthenticationMode,
  HarnessAgentMcpServerConfig,
  HarnessAgentSandboxConfig,
  HarnessAgentSandboxCreator,
  HarnessAgentSettings,
  HarnessAgentToolApprovalConfiguration,
  HarnessAgentTrustPolicy,
} from './harness-agent-settings';
export type {
  HarnessAgentAdapter,
  HarnessAgentAdapterSession,
  HarnessAgentBuiltinTool,
  HarnessAgentBuiltinToolName,
  HarnessAgentBuiltinTools,
  HarnessAgentBuiltinToolUseKind,
  HarnessAgentContinueTurnOptions,
  HarnessAgentContinueTurnState,
  HarnessAgentLifecycleState,
  HarnessAgentPendingToolApproval,
  HarnessAgentPendingToolResult,
  HarnessAgentPermissionMode,
  HarnessAgentPrompt,
  HarnessAgentPromptControl,
  HarnessAgentPromptTurnOptions,
  HarnessAgentResumeSessionState,
  HarnessAgentSkill,
  HarnessAgentStartOptions,
  HarnessAgentStreamPart,
  HarnessAgentToolSpec,
  HarnessSandboxTemplate,
} from './harness-agent-types';
/**
 * Handle for an active `HarnessAgent` session (covering both durable and legacy
 * harness adapters).
 */
export type HarnessAgentSession =
  | InternalV1HarnessAgentSession
  | InternalV2HarnessAgentSession;
export type { HarnessAgentSandboxSessionResolver } from './v2/harness-agent-session';
export type {
  HarnessAgentDriveOutcome,
  HarnessAgentNonDurableCheckpoint,
  HarnessAgentReadStreamEnd,
  HarnessAgentReadStreamStart,
  HarnessAgentWithdrawResult,
} from './v2/harness-agent';
export { InMemoryWorld } from './v2/in-memory-world';
export {
  createDurableHarnessAgentQueueHandler,
  DURABLE_HARNESS_AGENT_QUEUE_HANDLER_ROUTE,
} from './v2/internal/durable-agent-queue';
export { collectHarnessAgentToolApprovalContinuations } from './harness-agent-tool-approval-continuation';
export { collectHarnessAgentToolResultContinuations } from './harness-agent-tool-result-continuation';
export type {
  HarnessDebugConfig,
  HarnessDebugLevel,
  HarnessDiagnostic,
  HarnessDiagnosticConsumer,
} from './observability/types';
export { HarnessError } from '../errors/harness-error';
export { HarnessCapabilityUnsupportedError } from '../errors/harness-capability-unsupported-error';
export { HarnessSandboxAuthenticationError } from '../errors/harness-sandbox-authentication-error';
export { getHarnessErrorMessage } from './get-harness-error-message';
export {
  createFileReporter,
  createTraceTreeReporter,
  type FileReporter,
  type FileReporterOptions,
  type TraceTreeReporterOptions,
} from './observability';
