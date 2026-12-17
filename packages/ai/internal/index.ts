// internal re-exports
export { convertAsyncIteratorToReadableStream } from '@ai-sdk/provider-utils';
export {
  addLanguageModelUsage,
  asLanguageModelUsage,
  calculateTokensPerSecond,
  collectToolApprovals,
  convertLanguageModelContent,
  convertToLanguageModelPrompt,
  createAsyncIterableStream,
  createDefaultDownloadFunction,
  createNullLanguageModelUsage,
  createRestrictedTelemetryDispatcher,
  createTelemetryDispatcher,
  createToolModelOutput,
  createToolSearchState,
  DefaultGenerateTextResult,
  DefaultStepResult,
  downloadAssets,
  filterIncludedContext,
  isOutputChunk,
  logDefaultStopConditionWarning,
  logWarnings,
  mapToolResultOutput,
  mapWithConcurrency,
  mergeAbortSignals,
  mergeCallbacks,
  mergeObjects,
  prepareLanguageModelCallOptions,
  /** @deprecated Use `prepareLanguageModelCallOptions` instead. */
  prepareCallSettings,
  prepareRetries,
  prepareToolCallConcurrency,
  prepareToolChoice,
  resolveToolApproval,
  setAbortTimeout,
  signToolApproval,
  standardizePrompt,
  toResponseMessages,
  verifyToolApprovalSignature,
  type CollectedToolApprovals,
  type DownloadFunction,
  type ToolsContextSettings,
} from '@ai-sdk/core/internal';

// internal (ai-adapted wrappers)
export { prepareTools } from '../src/compat/prepare-tools';
export { resolveLanguageModel } from '../src/compat/resolve-model';
export { parseToolCall } from '../src/compat/parse-tool-call';
export { validateToolContext } from '../src/compat/validate-tool-context';
export { validateApprovedToolApprovals } from '../src/compat/validate-tool-approvals';
