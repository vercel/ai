# @ai-sdk/workflow

## 2.0.146

### Patch Changes

- ai@7.1.24

## 2.0.145

### Patch Changes

- ai@7.1.23

## 2.0.144

### Patch Changes

- Updated dependencies [fec9dbf]
  - ai@7.1.22

## 2.0.143

### Patch Changes

- Updated dependencies [5c62c90]
  - ai@7.1.21

## 2.0.142

### Patch Changes

- Updated dependencies [a49fdd1]
  - ai@7.1.20

## 2.0.141

### Patch Changes

- Updated dependencies [b6942d3]
- Updated dependencies [58718c8]
  - @ai-sdk/provider-utils@5.0.99
  - ai@7.1.19

## 2.0.140

### Patch Changes

- Updated dependencies [b76cfed]
- Updated dependencies [f1338f1]
- Updated dependencies [c3e7b1f]
  - ai@7.1.18

## 2.0.139

### Patch Changes

- a6c12c7: Reject non-boolean `providerExecuted` values when `WorkflowAgent` resumes tool approvals so routing and approval policies agree on where a tool runs.
- Updated dependencies [14e5a14]
- Updated dependencies [1e1b321]
- Updated dependencies [dd0b991]
- Updated dependencies [3297dfe]
- Updated dependencies [fdcbe05]
- Updated dependencies [9bd9af3]
- Updated dependencies [18f20c1]
- Updated dependencies [07cec96]
  - ai@7.1.17
  - @ai-sdk/provider-utils@5.0.98

## 2.0.138

### Patch Changes

- 7a83415: fix(workflow): forward custom `data-*` parts in `createModelCallToUIChunkTransform` instead of failing the stream
- Updated dependencies [ea8c63b]
- Updated dependencies [94bffe0]
- Updated dependencies [ce6307f]
- Updated dependencies [0d9be52]
- Updated dependencies [645ac88]
- Updated dependencies [56d8d1e]
- Updated dependencies [61a6a13]
- Updated dependencies [e281018]
- Updated dependencies [9224ff8]
- Updated dependencies [4175d36]
  - ai@7.1.16
  - @ai-sdk/provider-utils@5.0.97

## 2.0.137

### Patch Changes

- ba81b84: Limit `WorkflowAgent` approval replay to 1,000 responses per continuation and run up to 16 approved local calls concurrently by default. Cancelling replay skips queued calls and invokes `onAbort`. New model-generated calls keep their existing concurrency default.

  Tools and callbacks now share a shallow-frozen conversation array per step. Mutating the shared array in place throws a `TypeError`. Copy it with `[...messages]` before modifying it.

- Updated dependencies [824f1f5]
- Updated dependencies [bb46f0c]
  - ai@7.1.15

## 2.0.136

### Patch Changes

- Updated dependencies [808ed47]
- Updated dependencies [d4d07c1]
- Updated dependencies [85e5691]
- Updated dependencies [94e47c0]
- Updated dependencies [74b142e]
- Updated dependencies [81bdf5a]
- Updated dependencies [38a108e]
- Updated dependencies [298c5ff]
  - ai@7.1.14
  - @ai-sdk/provider-utils@5.0.96

## 2.0.135

### Patch Changes

- Updated dependencies [24f345b]
  - ai@7.1.13

## 2.0.134

### Patch Changes

- Updated dependencies [56dde4b]
- Updated dependencies [56dde4b]
  - ai@7.1.12

## 2.0.133

### Patch Changes

- Updated dependencies [afb8e01]
  - @ai-sdk/provider@4.0.43
  - ai@7.1.11
  - @ai-sdk/provider-utils@5.0.95

## 2.0.132

### Patch Changes

- ai@7.1.10

## 2.0.131

### Patch Changes

- d3bb360: fix(workflow): count SSE parser stream errors toward `maxConsecutiveErrors`
- Updated dependencies [105c6d3]
  - ai@7.1.9

## 2.0.130

### Patch Changes

- Updated dependencies [759022f]
- Updated dependencies [8f17ea9]
- Updated dependencies [96916f5]
- Updated dependencies [ea7d695]
- Updated dependencies [1a4307a]
- Updated dependencies [759022f]
- Updated dependencies [05fc2d1]
  - @ai-sdk/provider-utils@5.0.94
  - @ai-sdk/provider@4.0.42
  - ai@7.1.8

## 2.0.129

### Patch Changes

- 64516bc: feat(workflow): accept a step function that creates the model, so models wrapped with `wrapLanguageModel()` work with `WorkflowAgent`
- 70df099: fix(workflow): `WorkflowChatTransport` no longer counts a reconnect that stayed open and received SSE keep-alive comments as an error while the run is silent
  - ai@7.1.7

## 2.0.128

### Patch Changes

- Updated dependencies [0aa9b3f]
- Updated dependencies [f91a433]
  - ai@7.1.6
  - @ai-sdk/provider@4.0.41
  - @ai-sdk/provider-utils@5.0.93

## 2.0.127

### Patch Changes

- d18fcc9: refactor: replace remaining local record guards with shared `isRecord`
- Updated dependencies [958a7bf]
- Updated dependencies [9ac8756]
- Updated dependencies [d18fcc9]
- Updated dependencies [8f41d40]
- Updated dependencies [2a7964a]
  - ai@7.1.5
  - @ai-sdk/provider-utils@5.0.92

## 2.0.126

### Patch Changes

- 93b8ff6: chore: remove unnecessary type arguments
- Updated dependencies [c1966ec]
- Updated dependencies [93b8ff6]
  - ai@7.1.4
  - @ai-sdk/provider-utils@5.0.91

## 2.0.125

### Patch Changes

- Updated dependencies [8706855]
- Updated dependencies [f4b9fb9]
- Updated dependencies [654dd0d]
- Updated dependencies [bbcb309]
- Updated dependencies [c7e6ee8]
  - ai@7.1.3
  - @ai-sdk/provider-utils@5.0.90

## 2.0.124

### Patch Changes

- 4c55494: chore: remove unnecessary type assertions
- Updated dependencies [f6c4ee4]
- Updated dependencies [4c55494]
  - ai@7.1.2
  - @ai-sdk/provider-utils@5.0.89

## 2.0.123

### Patch Changes

- aa4ab3b: fix(workflow): delegate `toUIMessageChunk` to AI SDK Core so `custom` parts and metadata are preserved

  `toUIMessageChunk` in `@ai-sdk/workflow` now delegates standard stream parts to `ai`'s `toUIMessageChunk` instead of maintaining a separate switch statement. This preserves provider `custom` parts (such as `openai.compaction`), tool result/error metadata (`preliminary`, `providerExecuted`, `providerMetadata`, `toolMetadata`, `dynamic`), `reasoning-file`, `tool-approval-response`, and citations, and aligns error redaction and `sendSources` defaults (`false`) with AI SDK Core. Both `toUIMessageChunk` and `createModelCallToUIChunkTransform` now accept and forward `sendReasoning`, `sendSources`, `onError`, and `redactToolErrors`.

- Updated dependencies [b039b9a]
  - ai@7.1.1

## 2.0.122

### Patch Changes

- Updated dependencies [0a479ef]
- Updated dependencies [38fc845]
  - ai@7.1.0

## 2.0.121

### Patch Changes

- Updated dependencies [52a423f]
  - @ai-sdk/provider-utils@5.0.88
  - ai@7.0.189

## 2.0.120

### Patch Changes

- ai@7.0.188

## 2.0.119

### Patch Changes

- 271ccef: perf(workflow): reuse the JSON Schema of tool input schemas across model calls, and add `includeMessagesInToolExecution` to keep the conversation out of tool step inputs
- 939f286: perf(workflow): write WorkflowAgent tool results, step boundaries and the finish chunk from steps that run anyway instead of separate steps
- 15c6735: perf(workflow): let the workflow runtime start WorkflowAgent model steps early and run them again after a lost execution, and keep one execution's output in the UI stream
- 1079e75: perf(workflow): capture durable telemetry contexts in the first model step instead of a separate step
- Updated dependencies [db4d3bd]
- Updated dependencies [8246e9a]
- Updated dependencies [f958ef0]
- Updated dependencies [317a048]
- Updated dependencies [a13a1da]
  - ai@7.0.187
  - @ai-sdk/provider@4.0.40
  - @ai-sdk/provider-utils@5.0.87

## 2.0.118

### Patch Changes

- ai@7.0.186

## 2.0.117

### Patch Changes

- Updated dependencies [743e15b]
  - @ai-sdk/provider-utils@5.0.86
  - ai@7.0.185

## 2.0.116

### Patch Changes

- ai@7.0.184

## 2.0.115

### Patch Changes

- Updated dependencies [80d778a]
  - @ai-sdk/provider-utils@5.0.85
  - ai@7.0.183

## 2.0.114

### Patch Changes

- 8a75476: fix(workflow): keep empty assistant text that carries provider metadata in `WorkflowAgent` response messages
- Updated dependencies [aa7cb79]
- Updated dependencies [ac22e59]
  - @ai-sdk/provider-utils@5.0.84
  - ai@7.0.182

## 2.0.113

### Patch Changes

- Updated dependencies [d834c5b]
- Updated dependencies [7760e33]
- Updated dependencies [28d17e6]
- Updated dependencies [797dc02]
  - ai@7.0.181

## 2.0.112

### Patch Changes

- ai@7.0.180

## 2.0.111

### Patch Changes

- Updated dependencies [7e55599]
  - ai@7.0.179

## 2.0.110

### Patch Changes

- Updated dependencies [0b8cbfa]
- Updated dependencies [1d2c2ff]
- Updated dependencies [6815153]
- Updated dependencies [15bfd6b]
- Updated dependencies [15bfd6b]
- Updated dependencies [2613bb4]
- Updated dependencies [63593a7]
  - ai@7.0.178
  - @ai-sdk/provider-utils@5.0.83

## 2.0.109

### Patch Changes

- Updated dependencies [e403988]
- Updated dependencies [b792b56]
  - ai@7.0.177

## 2.0.108

### Patch Changes

- ai@7.0.176

## 2.0.107

### Patch Changes

- ai@7.0.175

## 2.0.106

### Patch Changes

- b3588dc: `WorkflowAgent` passed the assistant response that contains the tool calls to `toolApproval`, so approval functions saw pending, denied, and invalid sibling calls as if they were completed history. Approval functions now receive only the messages that were sent to the model for the step, without system messages and without the current response, as documented for `generateText` and `streamText`.
- f3d7a10: fix(workflow): evaluate a `toolApproval` policy with the runtime context of the current step. `WorkflowAgent` now passes the `runtimeContext` returned by `prepareStep` to the approval policy for that step instead of the context from the start of the call, so a policy that tightens permissions per step denies or requires approval for the calls it restricts, as in `ToolLoopAgent`.
- 7655f47: `WorkflowAgent` now passes the tool metadata, dynamic flag, and title defined by the server-side tool to `toolApproval` policies, both for new tool calls and for approved calls replayed from message history. Previously a policy that protects a tool through `toolCall.toolMetadata` could let the tool run, and a policy that no longer requires approval could still see the call as requiring one.
- Updated dependencies [3bea041]
- Updated dependencies [30d35eb]
- Updated dependencies [fab7478]
- Updated dependencies [10ff0b1]
- Updated dependencies [718824c]
- Updated dependencies [e878ab3]
- Updated dependencies [d99098a]
  - ai@7.0.174
  - @ai-sdk/provider@4.0.39
  - @ai-sdk/provider-utils@5.0.82

## 2.0.105

### Patch Changes

- ff89832: fix(workflow): call `onAbort` instead of `onError` when a `WorkflowAgent` call is aborted during a model step with a custom abort reason. `generate()` still rejects with that reason. `stream()` now resolves with the steps that finished, as it does for an abort without a reason.
- 2473a71: fix(workflow): `WorkflowAgent` uses the last value yielded by an async generator tool as the tool result, like `ToolLoopAgent`. A generator that throws after yielding produces a tool error.
- f43ee39: fix(workflow): log the default step limit warning when `WorkflowAgent.generate()` stops at the default limit.
- 7ce7ffc: fix(workflow): log provider warnings in `WorkflowAgent`

  `WorkflowAgent.generate()` and `WorkflowAgent.stream()` now log the warnings of every model call through the AI SDK warning logger, like `ToolLoopAgent`. The `AI_SDK_LOG_WARNINGS` global controls the output.

- f6809e3: fix(workflow): align the `prepareStep` results of `WorkflowAgent` with `ToolLoopAgent`. Returned `instructions` (or the deprecated `system`) replace the instructions of the step and carry forward to later steps, returned `providerOptions` are merged with the agent options, and returned `headers` are merged over the headers of the call.
- 9307549: feat(workflow): support `experimental_refineToolInput` in `WorkflowAgent`, in the constructor and per call. Refined tool inputs are used for tool execution, step results, callbacks, and the next model call, like in `ToolLoopAgent`.
- bf1dd2a: fix(workflow): `WorkflowAgent.stream()` keeps the tool call in the step result when the model calls an unknown tool or passes input that does not match the schema. The call is marked `invalid` and the step has a `tool-error` part, as in `generate()` and `ToolLoopAgent`. The model still receives the error as a tool result.
- 453d880: fix(workflow): call the `onInputAvailable` tool hook in `stream()` when the provider sends a tool call without streaming its input first.
- 5c0e984: fix(workflow): report the provider name and model ID of the called model in the steps of `WorkflowAgent.stream()` results, matching `ToolLoopAgent` and `WorkflowAgent.generate()`
- 2559173: feat(workflow): support `toolApproval` in `WorkflowAgent`

  `WorkflowAgent` accepts a `toolApproval` configuration in the constructor and per `generate()` or `stream()` call. The configuration takes precedence over a tool's `needsApproval` setting, and its functions run in workflow context, outside of the durable model steps. Calls that the configuration approves run in the same step, and calls that it denies receive an `execution-denied` tool result without pausing the workflow.

- b9f6c82: feat(workflow): support `toolOrder` in `WorkflowAgent`

  `WorkflowAgent` accepts `toolOrder` in the constructor, per call in `generate()` and `stream()`, and from `prepareCall` and `prepareStep`. Listed tools are sent first in the listed order, and the remaining tools follow in alphabetical order.

- f1de9cb: feat(workflow): support the `timeout` object in `WorkflowAgent`

  `generate()` and `stream()` accept `timeout: { totalMs, stepMs, firstChunkMs, chunkMs }` in addition to a number. `stepMs` limits each model call. In `stream()`, `firstChunkMs` and `chunkMs` limit the wait for model output. Invalid timeout values are rejected with an `InvalidArgumentError`. A timeout now also ends a model step when the provider stream ignores the abort signal.

- Updated dependencies [3c09e00]
- Updated dependencies [f43ee39]
- Updated dependencies [7ce7ffc]
- Updated dependencies [f6809e3]
- Updated dependencies [2559173]
- Updated dependencies [f1de9cb]
  - ai@7.0.173

## 2.0.104

### Patch Changes

- b161730: fix(workflow): `WorkflowAgent` now accepts `onError` and `onAbort` in the constructor, like `ToolLoopAgent`. They are called before the callbacks passed to `generate()` or `stream()`. An error thrown by an `onError` or `onAbort` callback no longer replaces the error or result of the run.
- c591e12: fix(workflow): tools called by `WorkflowAgent` no longer receive the system prompt or the assistant message that contains the current tool call in `options.messages`. The `messages` passed to `onToolExecutionStart` and `onToolExecutionEnd` no longer contain the system prompt either. This matches `ToolLoopAgent`, `generateText`, and `streamText`.
- ec23d2d: fix(workflow): `model`, `toolChoice`, `activeTools`, and generation settings returned from `prepareStep` in `WorkflowAgent` now apply to the current step only, like in `ToolLoopAgent`. Before, an override returned for one step stayed in effect for all later steps.
- 1876747: fix(workflow): `WorkflowAgent.stream()` now aggregates `totalUsage` the same way as `ToolLoopAgent`. Token details such as cached and reasoning tokens are kept, and counts that the provider did not report stay `undefined` instead of becoming `0`.
- Updated dependencies [6d50947]
- Updated dependencies [79d2004]
  - @ai-sdk/provider-utils@5.0.81
  - ai@7.0.172

## 2.0.103

### Patch Changes

- Updated dependencies [11323f9]
- Updated dependencies [2ebc78b]
- Updated dependencies [2ebc78b]
- Updated dependencies [cb4fa52]
- Updated dependencies [ceeee29]
- Updated dependencies [1a94af3]
  - ai@7.0.171
  - @ai-sdk/provider-utils@5.0.80
  - @ai-sdk/provider@4.0.38

## 2.0.102

### Patch Changes

- efd2905: fix(workflow): End the final step's telemetry when streaming stops on a client-side tool, preserving the step span and its model call in the agent trace.
- Updated dependencies [91a67c2]
- Updated dependencies [84b1cb0]
  - ai@7.0.170

## 2.0.101

### Patch Changes

- Updated dependencies [4311fa1]
- Updated dependencies [4311fa1]
- Updated dependencies [d9dd2b7]
  - @ai-sdk/provider-utils@5.0.79
  - ai@7.0.169

## 2.0.100

### Patch Changes

- Updated dependencies [65aa669]
- Updated dependencies [8585d7e]
- Updated dependencies [88b9575]
  - ai@7.0.168
  - @ai-sdk/provider-utils@5.0.78

## 2.0.99

### Patch Changes

- 9f37b45: refactor: separate provider-specific credential redaction from core telemetry
- Updated dependencies [9f37b45]
- Updated dependencies [404ce3b]
  - @ai-sdk/provider-utils@5.0.77
  - ai@7.0.167

## 2.0.98

### Patch Changes

- ai@7.0.166

## 2.0.97

### Patch Changes

- Updated dependencies [6400cf8]
- Updated dependencies [f608c05]
- Updated dependencies [883fcde]
- Updated dependencies [cab9c1f]
- Updated dependencies [6d21e8e]
- Updated dependencies [c70adf6]
  - @ai-sdk/provider-utils@5.0.76
  - ai@7.0.165
  - @ai-sdk/provider@4.0.37

## 2.0.96

### Patch Changes

- ai@7.0.164

## 2.0.95

### Patch Changes

- 85b920f: feat(workflow): remove `experimental_transform` from `WorkflowAgent.stream()`

  Stream transforms cannot reliably run across workflow step boundaries, so the option has been removed along with the `StreamTextTransform` type export.

- Updated dependencies [5d18351]
- Updated dependencies [8da48db]
- Updated dependencies [fd7e8a7]
- Updated dependencies [36802d4]
- Updated dependencies [933dae3]
- Updated dependencies [e0143b0]
- Updated dependencies [934100c]
- Updated dependencies [c389374]
- Updated dependencies [892af4d]
- Updated dependencies [892af4d]
- Updated dependencies [89aff56]
- Updated dependencies [1a1da8d]
- Updated dependencies [41465fd]
- Updated dependencies [9754014]
- Updated dependencies [4bb73b0]
- Updated dependencies [2e44144]
  - ai@7.0.163
  - @ai-sdk/provider@4.0.36
  - @ai-sdk/provider-utils@5.0.75

## 2.0.94

### Patch Changes

- 4d6d830: Support a single telemetry operation for durable `WorkflowAgent` runs, including the prompt, final output, steps, and tools. Events recorded in the workflow are reported on completion or suspension with their original timestamps. For OpenTelemetry, pass the same `OpenTelemetryIdGenerator` instance as the tracer provider's `idGenerator` and `sampler` and as `new OpenTelemetry({ durable })`. This explicit bridge carries parent trace context and sampling across steps, reports model spans live with provider requests nested beneath them, and reconstructs the enclosing `invoke_agent` tree when the run completes. Without the bridge, existing live per-model tracing is preserved. Add typed experimental durable context hooks for telemetry integrations; remove reliance on process-global ID-generator detection.
- Updated dependencies [fa15312]
- Updated dependencies [857ca45]
- Updated dependencies [4d6d830]
  - @ai-sdk/provider-utils@5.0.74
  - ai@7.0.162

## 2.0.93

### Patch Changes

- Updated dependencies [51ca5b7]
- Updated dependencies [51ca5b7]
- Updated dependencies [51ca5b7]
- Updated dependencies [51ca5b7]
- Updated dependencies [dc6f1c3]
- Updated dependencies [4ae6986]
  - ai@7.0.161
  - @ai-sdk/provider-utils@5.0.73

## 2.0.92

### Patch Changes

- Updated dependencies [a71172d]
- Updated dependencies [cf27969]
- Updated dependencies [17b6923]
  - ai@7.0.160

## 2.0.91

### Patch Changes

- ai@7.0.159

## 2.0.90

### Patch Changes

- 5c247e9: feat(sandbox): add `stat`, `listDirectory`, and `deleteFile` to `Experimental_SandboxSession`, and specify that relative paths in every method resolve against the directory `run` and `spawn` start in

  The just-bash and Vercel Sandbox adapters implement the new methods. Both now resolve a relative `workingDirectory` for `run` and `spawn` against the sandbox's working directory, and the just-bash adapter rejects writes to a directory instead of replacing it with a file.

- Updated dependencies [7716e18]
- Updated dependencies [8ba3a5c]
- Updated dependencies [5c247e9]
- Updated dependencies [dcd2f8d]
  - @ai-sdk/provider-utils@5.0.72
  - ai@7.0.158
  - @ai-sdk/provider@4.0.35

## 2.0.89

### Patch Changes

- 0cc4921: graduate LanguageModelStreamPart to stable and deprecate Experimental_LanguageModelStreamPart
- 077cfb3: feat(ai): Graduate `filterActiveTools` from experimental. It is now exported as `filterActiveTools`; `experimental_filterActiveTools` remains as a deprecated alias.
- Updated dependencies [0cc4921]
- Updated dependencies [61a315e]
- Updated dependencies [077cfb3]
- Updated dependencies [eb768e2]
  - ai@7.0.157
  - @ai-sdk/provider-utils@5.0.71

## 2.0.88

### Patch Changes

- ai@7.0.156

## 2.0.87

### Patch Changes

- Updated dependencies [57086ff]
- Updated dependencies [b6b9dca]
- Updated dependencies [95348b3]
  - @ai-sdk/provider-utils@5.0.70
  - ai@7.0.155

## 2.0.86

### Patch Changes

- Updated dependencies [47236dd]
- Updated dependencies [c8e8866]
- Updated dependencies [e64ed82]
- Updated dependencies [1cf95c6]
  - ai@7.0.154
  - @ai-sdk/provider-utils@5.0.69

## 2.0.85

### Patch Changes

- e729d58: chore(docs): update `README.md` for consistent format and to avoid duplication
- Updated dependencies [5475347]
- Updated dependencies [e729d58]
  - @ai-sdk/provider@4.0.34
  - ai@7.0.153
  - @ai-sdk/provider-utils@5.0.68

## 2.0.84

### Patch Changes

- ai@7.0.152

## 2.0.83

### Patch Changes

- ai@7.0.151

## 2.0.82

### Patch Changes

- Updated dependencies [8202f5b]
- Updated dependencies [8e18d59]
- Updated dependencies [85d84a1]
  - @ai-sdk/provider-utils@5.0.67
  - ai@7.0.150
  - @ai-sdk/provider@4.0.33

## 2.0.81

### Patch Changes

- 0a5d0e7: Fix `toolChoice: 'none'` by forwarding it to the Hugging Face Responses API and rejecting tool calls before local execution in `generateText`, `streamText`, and `WorkflowAgent`. Streamed tool parts are withheld so client-side tools cannot act on them, and `repairToolCall` and `experimental_refineToolInput` are not invoked for rejected tool calls.
- 10026d1: Add the `interrupted` finish reason for provider streams that end without a completion signal. Preserve partial output without introducing an error solely for interruption, and stop tool execution, agent continuation, and automatic UI follow-ups for interrupted responses, including late tool results and approvals. Provider detection and emission will be added separately.

  **Compatibility notice:** Adding `interrupted` to the public finish-reason types can break type checking after upgrading, even though this is a patch release. Exhaustive switches (for example, using an `assertNever` fallback) and mappings such as `Record<FinishReason, string>` must handle the new value. Update any custom validation or application logic that assumes the existing set of finish reasons is exhaustive.

  When providers begin emitting `interrupted`, a stream ending without a completion signal will preserve partial output and report this finish reason without emitting an error solely for the interruption. Applications that need to detect incomplete responses should check `finishReason === 'interrupted'` as well as their existing error handling.

- 08335ae: Retain custom content parts (e.g. `openai.compaction`) in `WorkflowAgent.stream()` step results and subsequent model requests
- Updated dependencies [1727442]
- Updated dependencies [0a5d0e7]
- Updated dependencies [10026d1]
  - ai@7.0.149
  - @ai-sdk/provider@4.0.32
  - @ai-sdk/provider-utils@5.0.66

## 2.0.80

### Patch Changes

- Updated dependencies [b089ce8]
- Updated dependencies [39a776b]
  - @ai-sdk/provider-utils@5.0.65
  - ai@7.0.148

## 2.0.79

### Patch Changes

- Updated dependencies [66e74dc]
  - ai@7.0.147

## 2.0.78

### Patch Changes

- Updated dependencies [0c2a9de]
- Updated dependencies [200c47f]
- Updated dependencies [3785b2e]
- Updated dependencies [ab8eb61]
  - ai@7.0.146
  - @ai-sdk/provider@4.0.31
  - @ai-sdk/provider-utils@5.0.64

## 2.0.77

### Patch Changes

- ai@7.0.145

## 2.0.76

### Patch Changes

- Updated dependencies [60cc252]
- Updated dependencies [0ed59e2]
  - @ai-sdk/provider@4.0.30
  - ai@7.0.144
  - @ai-sdk/provider-utils@5.0.63

## 2.0.75

### Patch Changes

- Updated dependencies [8a5233b]
- Updated dependencies [894e130]
- Updated dependencies [0957554]
  - ai@7.0.143
  - @ai-sdk/provider@4.0.29
  - @ai-sdk/provider-utils@5.0.62

## 2.0.74

### Patch Changes

- Updated dependencies [130e871]
  - @ai-sdk/provider@4.0.28
  - ai@7.0.142
  - @ai-sdk/provider-utils@5.0.61

## 2.0.73

### Patch Changes

- 88ea0d7: fix(workflow): pass runtime context allowed by 'telemetry.includeRuntimeContext'
- 6ac1ee1: fix(workflow): validate and normalize tool inputs with the original tool schema in `WorkflowAgent`, matching `streamText`. Defaults, transforms, coercion, refinements, unknown-key handling, custom validators, `repairToolCall`, and lifecycle callbacks now behave the same in durable runs, and approval requests retain the pre-transform input so transforms do not run twice on resume.
- Updated dependencies [2e89fa4]
- Updated dependencies [88ea0d7]
  - @ai-sdk/provider-utils@5.0.60
  - ai@7.0.141

## 2.0.72

### Patch Changes

- 9523eb0: feat(ai): add configurable tool call execution concurrency
- Updated dependencies [9523eb0]
  - ai@7.0.140

## 2.0.71

### Patch Changes

- 6d6900f: fix(workflow): pass URL-backed inputs through workflow functions before model steps

  URL-backed image and file inputs are no longer downloaded in the workflow context, where `fetch` is unavailable. Model steps now download unsupported URLs using the resolved model's `supportedUrls`, for both `stream()` and `generate()`.

  A custom `experimental_download` function now runs inside the model step instead of the workflow context. Mark it with `'use step'` so it can be passed to the step (as with `repairToolCall`).

  - ai@7.0.139

## 2.0.70

### Patch Changes

- 1506ee1: Fix `WorkflowChatTransport` retrying indefinitely when successful reconnect responses contain no UI message chunks. Empty streams now count toward `maxConsecutiveErrors`, while streams that receive chunks continue to advance the resume cursor and reset the error count.
- 7400215: fix(workflow): retain streamed terminal assistant responses in conversation messages
- 9aef724: fix(workflow): report incomplete no-output model streams as errors
- 507cd9d: fix(workflow): include actionable details in tool input validation errors
- a155baa: fix(workflow): dispatch WorkflowAgent model call telemetry to globally registered integrations from the model step
- 7c0410d: fix(workflow): preserve provider-executed tool results and invalid local tool call error results on length completion
- Updated dependencies [eab278a]
- Updated dependencies [26d64e9]
- Updated dependencies [9667bf2]
- Updated dependencies [75b3ea2]
- Updated dependencies [69f4b82]
- Updated dependencies [e57803c]
- Updated dependencies [4c705d9]
- Updated dependencies [81663cc]
- Updated dependencies [5150d50]
- Updated dependencies [9aef724]
- Updated dependencies [7d0458b]
  - ai@7.0.138
  - @ai-sdk/provider-utils@5.0.59
  - @ai-sdk/provider@4.0.27

## 2.0.69

### Patch Changes

- Updated dependencies [e27cc64]
  - ai@7.0.137

## 2.0.68

### Patch Changes

- Updated dependencies [7b5497c]
  - ai@7.0.136

## 2.0.67

### Patch Changes

- Updated dependencies [5ddbb70]
- Updated dependencies [7c40a09]
- Updated dependencies [4dbc902]
- Updated dependencies [ff18b73]
- Updated dependencies [9be846c]
  - ai@7.0.135
  - @ai-sdk/provider@4.0.26
  - @ai-sdk/provider-utils@5.0.58

## 2.0.66

### Patch Changes

- 2fdbde7: Upgrade Workflow SDK support to the stable 5.1.0 release.
- Updated dependencies [8281ec4]
- Updated dependencies [46c2b05]
  - ai@7.0.134

## 2.0.65

### Patch Changes

- Updated dependencies [9184a35]
  - ai@7.0.133
  - @ai-sdk/provider@4.0.25
  - @ai-sdk/provider-utils@5.0.57

## 2.0.64

### Patch Changes

- Updated dependencies [3ebefff]
  - ai@7.0.132

## 2.0.63

### Patch Changes

- ai@7.0.131

## 2.0.62

### Patch Changes

- Updated dependencies [6f6b9c0]
- Updated dependencies [d3bcad9]
  - ai@7.0.130
  - @ai-sdk/provider@4.0.24
  - @ai-sdk/provider-utils@5.0.56

## 2.0.61

### Patch Changes

- 758b092: fix(workflow): accept common tool JSON Schema dialects and annotations
- cd41d05: fix(workflow): report measured performance for streamed agent steps
- Updated dependencies [fc1e19e]
- Updated dependencies [e37d213]
- Updated dependencies [5094ebd]
- Updated dependencies [73d8343]
- Updated dependencies [268225c]
- Updated dependencies [d83366e]
- Updated dependencies [34905a2]
- Updated dependencies [16ab882]
- Updated dependencies [f810ea3]
- Updated dependencies [19a127b]
- Updated dependencies [0af2f7c]
- Updated dependencies [4c6979c]
  - @ai-sdk/provider-utils@5.0.55
  - ai@7.0.129
  - @ai-sdk/provider@4.0.23

## 2.0.60

### Patch Changes

- d9e04cb: fix(workflow): reuse persisted tool denial results during approval resumption

## 2.0.59

### Patch Changes

- a471b4c: Document and validate WorkflowAgent generation deadlines, retry boundaries, hook cancellation, and selected result serialization across workflow resumption.
- 0ca1ab9: Add durable non-streaming `WorkflowAgent.generate()` with a shared tool loop, a 20-step default, typed output, and core generation result semantics. Reuse core result and content construction through internal exports while preserving existing Workflow streaming behavior. Transport-independent approval creation remains separate follow-up work.
- 69ea843: fix(workflow): preserve length-limited assistant responses in conversation messages
- 6accb1c: Refactor WorkflowAgent call preparation, model-call results, and execution finalization to prepare for non-streaming generation while preserving stream behavior.
- 57dadb5: Create tool approval requests independently of streaming so WorkflowAgent.generate and stream without a writable can resume approved calls. Preserve provider approval requests and forward approval responses without locally executing provider tools.
- c89c76c: fix(workflow): preserve provider metadata on assistant text messages
- Updated dependencies [0fe8c67]
- Updated dependencies [2959d35]
- Updated dependencies [0ca1ab9]
- Updated dependencies [d6b42fd]
- Updated dependencies [ed6e72d]
- Updated dependencies [59116e6]
- Updated dependencies [2136151]
  - ai@7.0.128
  - @ai-sdk/provider@4.0.22
  - @ai-sdk/provider-utils@5.0.54

## 2.0.58

### Patch Changes

- Updated dependencies [158a718]
- Updated dependencies [bb8d33e]
- Updated dependencies [284dc11]
- Updated dependencies [ba8afe9]
  - ai@7.0.127

## 2.0.57

### Patch Changes

- Updated dependencies [4f3d236]
  - ai@7.0.126

## 2.0.56

### Patch Changes

- 165455d: fix(workflow): apply stream transformations before writing agent model parts
- Updated dependencies [ff3dcef]
  - ai@7.0.125

## 2.0.55

### Patch Changes

- Updated dependencies [8c65988]
- Updated dependencies [527a163]
  - ai@7.0.124
  - @ai-sdk/provider@4.0.21
  - @ai-sdk/provider-utils@5.0.53

## 2.0.54

### Patch Changes

- 70c051c: fix(workflow): preserve reasoning and provider metadata across agent steps
- ede5b89: chore: migrate package builds from tsup to tsdown
- Updated dependencies [05cdac6]
- Updated dependencies [4514fc1]
- Updated dependencies [ede5b89]
- Updated dependencies [2a625cf]
- Updated dependencies [50a26d5]
  - ai@7.0.123
  - @ai-sdk/provider@4.0.20
  - @ai-sdk/provider-utils@5.0.52

## 2.0.53

### Patch Changes

- Updated dependencies [f3575f8]
- Updated dependencies [27ab8d4]
  - ai@7.0.122

## 2.0.52

### Patch Changes

- Updated dependencies [c5e90bb]
- Updated dependencies [c2511c1]
- Updated dependencies [868c475]
- Updated dependencies [119536f]
- Updated dependencies [9941f32]
  - ai@7.0.121
  - @ai-sdk/provider-utils@5.0.51

## 2.0.51

### Patch Changes

- Updated dependencies [b032d70]
- Updated dependencies [e21b98b]
  - ai@7.0.120

## 2.0.50

### Patch Changes

- Updated dependencies [33e94ba]
- Updated dependencies [34d869e]
- Updated dependencies [e3605f6]
- Updated dependencies [def4df8]
- Updated dependencies [525efc5]
  - ai@7.0.119
  - @ai-sdk/provider-utils@5.0.50
  - @ai-sdk/provider@4.0.19

## 2.0.49

### Patch Changes

- ai@7.0.118

## 2.0.48

### Patch Changes

- ai@7.0.117

## 2.0.47

### Patch Changes

- af9597b: Compile packages for ES2022 runtime target
- Updated dependencies [af9597b]
- Updated dependencies [bc49f78]
  - ai@7.0.116
  - @ai-sdk/provider-utils@5.0.49

## 2.0.46

### Patch Changes

- Updated dependencies [be877ff]
- Updated dependencies [be877ff]
  - @ai-sdk/provider-utils@5.0.48
  - ai@7.0.115

## 2.0.45

### Patch Changes

- Updated dependencies [b5679a7]
- Updated dependencies [ca31b89]
  - ai@7.0.114

## 2.0.44

### Patch Changes

- Updated dependencies [dcdb011]
- Updated dependencies [8f72832]
- Updated dependencies [fe07867]
- Updated dependencies [b74c0cb]
- Updated dependencies [a4b0940]
- Updated dependencies [2693319]
- Updated dependencies [c93ee90]
- Updated dependencies [771e74b]
  - ai@7.0.113
  - @ai-sdk/provider-utils@5.0.47

## 2.0.43

### Patch Changes

- Updated dependencies [9a98fd9]
- Updated dependencies [a0553d6]
- Updated dependencies [ffb0e76]
- Updated dependencies [fde0d66]
  - ai@7.0.112
  - @ai-sdk/provider@4.0.18
  - @ai-sdk/provider-utils@5.0.46

## 2.0.42

### Patch Changes

- Updated dependencies [31d24ce]
- Updated dependencies [a65bfd9]
  - ai@7.0.111

## 2.0.41

### Patch Changes

- ai@7.0.110

## 2.0.40

### Patch Changes

- Updated dependencies [0343bb1]
- Updated dependencies [2b105fa]
- Updated dependencies [125f493]
  - ai@7.0.109

## 2.0.39

### Patch Changes

- Updated dependencies [3f6852a]
- Updated dependencies [6317504]
- Updated dependencies [3cb2dcd]
- Updated dependencies [ccf98e7]
  - ai@7.0.108

## 2.0.38

### Patch Changes

- a105059: fix(workflow): support deferred tool discovery in WorkflowAgent
- Updated dependencies [79681c4]
- Updated dependencies [98c7275]
- Updated dependencies [2973485]
- Updated dependencies [a105059]
- Updated dependencies [31532f3]
- Updated dependencies [e61cbd8]
- Updated dependencies [8ade040]
- Updated dependencies [970a01e]
- Updated dependencies [85539c5]
- Updated dependencies [a4db5ea]
- Updated dependencies [2937ea2]
- Updated dependencies [611d301]
- Updated dependencies [c415657]
  - ai@7.0.107
  - @ai-sdk/provider-utils@5.0.45

## 2.0.37

### Patch Changes

- Updated dependencies [4775577]
- Updated dependencies [6696728]
- Updated dependencies [09516a1]
- Updated dependencies [1aef01e]
- Updated dependencies [9c1ea74]
- Updated dependencies [107343a]
- Updated dependencies [03c3e33]
- Updated dependencies [5d42ebd]
- Updated dependencies [4a67783]
- Updated dependencies [1058ed5]
- Updated dependencies [84f5d1b]
- Updated dependencies [2d53a5d]
- Updated dependencies [2a5ed55]
- Updated dependencies [0455398]
  - ai@7.0.106
  - @ai-sdk/provider-utils@5.0.44

## 2.0.36

### Patch Changes

- Updated dependencies [6982e9d]
  - ai@7.0.105

## 2.0.35

### Patch Changes

- Updated dependencies [215b25e]
- Updated dependencies [d4d96bf]
- Updated dependencies [a7dd893]
- Updated dependencies [227f3b0]
- Updated dependencies [3456e2c]
- Updated dependencies [c4e76de]
  - @ai-sdk/provider-utils@5.0.43
  - ai@7.0.104
  - @ai-sdk/provider@4.0.17

## 2.0.34

### Patch Changes

- Updated dependencies [91c2128]
- Updated dependencies [25a0447]
- Updated dependencies [2cd80b3]
- Updated dependencies [d06bb2a]
- Updated dependencies [123d71f]
- Updated dependencies [2fa5e0e]
  - @ai-sdk/provider-utils@5.0.42
  - ai@7.0.103
  - @ai-sdk/provider@4.0.16

## 2.0.33

### Patch Changes

- 0916fe8: fix(workflow): add a browser-safe client entry point for WorkflowChatTransport
- 8f9808e: fix(workflow): make agent timeouts compatible with workflow functions
- Updated dependencies [5c0054d]
- Updated dependencies [39535af]
- Updated dependencies [8b92ba9]
- Updated dependencies [4b306c2]
- Updated dependencies [4b306c2]
  - @ai-sdk/provider@4.0.15
  - ai@7.0.102
  - @ai-sdk/provider-utils@5.0.41

## 2.0.32

### Patch Changes

- Updated dependencies [6aa7c54]
  - ai@7.0.101

## 2.0.31

### Patch Changes

- Updated dependencies [6431635]
  - ai@7.0.100

## 2.0.30

### Patch Changes

- Updated dependencies [615ac89]
  - ai@7.0.99

## 2.0.29

### Patch Changes

- 72d9e05: fix(workflow): preserve provider-executed tool results across terminal, deferred, and paused responses
- Updated dependencies [5ec21a6]
- Updated dependencies [db59d78]
- Updated dependencies [7469a3b]
- Updated dependencies [f87bf07]
- Updated dependencies [bc5cb7a]
- Updated dependencies [a5f449a]
- Updated dependencies [813bb36]
- Updated dependencies [c43e4b7]
  - @ai-sdk/provider@4.0.14
  - ai@7.0.98
  - @ai-sdk/provider-utils@5.0.40

## 2.0.28

### Patch Changes

- Updated dependencies [ef3bac4]
- Updated dependencies [9942196]
  - ai@7.0.97
  - @ai-sdk/provider@4.0.13
  - @ai-sdk/provider-utils@5.0.39

## 2.0.27

### Patch Changes

- Updated dependencies [912fb01]
- Updated dependencies [c595e6e]
  - @ai-sdk/provider@4.0.12
  - ai@7.0.96
  - @ai-sdk/provider-utils@5.0.38

## 2.0.26

### Patch Changes

- Updated dependencies [27f6d7a]
  - ai@7.0.95

## 2.0.25

### Patch Changes

- Updated dependencies [a4ba394]
- Updated dependencies [36b3364]
- Updated dependencies [45099da]
- Updated dependencies [9e1d1b2]
- Updated dependencies [a495511]
  - ai@7.0.94
  - @ai-sdk/provider@4.0.11
  - @ai-sdk/provider-utils@5.0.37

## 2.0.24

### Patch Changes

- 3204ab6: fix(workflow): preserve per-tool types in execution callbacks and export the callback event types
- Updated dependencies [df6c009]
- Updated dependencies [6ee74a3]
- Updated dependencies [f13d371]
- Updated dependencies [d4485fe]
- Updated dependencies [4f201cc]
- Updated dependencies [8cdb2a7]
- Updated dependencies [0f2281e]
- Updated dependencies [fc8e8ac]
- Updated dependencies [ee8391e]
  - ai@7.0.93

## 2.0.23

### Patch Changes

- Updated dependencies [a51cc94]
- Updated dependencies [d1904d3]
- Updated dependencies [84e5a79]
- Updated dependencies [a8e8ad0]
  - ai@7.0.92

## 2.0.22

### Patch Changes

- Updated dependencies [802af1e]
  - ai@7.0.91

## 2.0.21

### Patch Changes

- 180ce77: fix(workflow): preserve tool behavior across workflow step boundaries
- 82a16c9: fix(workflow): retain model files and sources in provider order across durable agent results and message history
- 30306cf: fix(workflow): include executed tool results in completed agent steps
- 19d8f30: fix(workflow): infer constructor-level structured output in stream results
- Updated dependencies [6bcc0f8]
  - @ai-sdk/provider-utils@5.0.36
  - ai@7.0.90

## 2.0.20

### Patch Changes

- 85d2081: fix(workflow): preserve configured tool and runtime context types in stop conditions

## 2.0.19

### Patch Changes

- 902ce3b: fix(workflow): respect empty activeTools lists
- c143af4: fix(workflow): propagate agent abort signals to local tool executions
- Updated dependencies [5190b67]
  - @ai-sdk/provider@4.0.10
  - @ai-sdk/provider-utils@5.0.35
  - ai@7.0.89

## 2.0.18

### Patch Changes

- 238aff0: fix(workflow): preserve context and lifecycle callbacks for approved tools
- 05672ad: fix(workflow): stream failed tool executions as tool errors
- 3b6ef0c: fix(workflow): infer configured tool parts in WorkflowAgent UI messages
- d3b1ffb: feat(workflow): add stable onStart and onStepStart callbacks to WorkflowAgent
- 33d185e: fix(workflow): restrict prepareStep activeTools to configured tool names
- Updated dependencies [8b6b756]
- Updated dependencies [e07b577]
  - ai@7.0.88

## 2.0.17

### Patch Changes

- Updated dependencies [850d863]
  - ai@7.0.87

## 2.0.16

### Patch Changes

- 11109ae: feat(ai): support signed tool approvals in WorkflowAgent
- Updated dependencies [11109ae]
  - ai@7.0.86

## 2.0.15

### Patch Changes

- Updated dependencies [55a9981]
- Updated dependencies [dd32de2]
- Updated dependencies [aa45741]
- Updated dependencies [cc29073]
  - ai@7.0.85
  - @ai-sdk/provider@4.0.9
  - @ai-sdk/provider-utils@5.0.34

## 2.0.14

### Patch Changes

- Updated dependencies [6669d69]
- Updated dependencies [a6463ca]
- Updated dependencies [e604532]
- Updated dependencies [90192f1]
  - ai@7.0.84
  - @ai-sdk/provider-utils@5.0.33

## 2.0.13

### Patch Changes

- Updated dependencies [8dd86a9]
- Updated dependencies [fda13b3]
- Updated dependencies [957146c]
- Updated dependencies [ce6849a]
  - ai@7.0.83

## 2.0.12

### Patch Changes

- Updated dependencies [3e125ba]
  - ai@7.0.82
  - @ai-sdk/provider-utils@5.0.32

## 2.0.11

### Patch Changes

- aed8ff3: Add durable video generation that waits for a Workflow webhook and returns provider video data without downloading hosted URLs.
  - ai@7.0.81

## 2.0.10

### Patch Changes

- e21bde7: Preserve function tool input examples and provider options across workflow step boundaries.
- Updated dependencies [a9782e1]
- Updated dependencies [35841f5]
- Updated dependencies [d2f3353]
- Updated dependencies [eed7950]
  - @ai-sdk/provider-utils@5.0.31
  - ai@7.0.80

## 2.0.9

### Patch Changes

- b251584: Preserve active text and reasoning parts when another merged UI message stream finishes a step, and align workflow stream normalization with the explicit part end chunks.
- Updated dependencies [b251584]
- Updated dependencies [591d25b]
- Updated dependencies [9de0baf]
  - ai@7.0.79
  - @ai-sdk/provider@4.0.8
  - @ai-sdk/provider-utils@5.0.30

## 2.0.8

### Patch Changes

- 96970bb: Continue approved `generateText`, `streamText`, and `WorkflowAgent` turns with a model-visible tool error when revalidated tool input is invalid.
- Updated dependencies [96970bb]
  - ai@7.0.78

## 2.0.7

### Patch Changes

- Updated dependencies [b74971f]
  - @ai-sdk/provider-utils@5.0.29
  - ai@7.0.77

## 2.0.6

### Patch Changes

- Updated dependencies [c6d57f3]
- Updated dependencies [677a707]
  - ai@7.0.76

## 2.0.5

### Patch Changes

- Updated dependencies [8978ad8]
  - ai@7.0.75

## 2.0.4

### Patch Changes

- ai@7.0.74

## 2.0.3

### Patch Changes

- ai@7.0.73

## 2.0.2

### Patch Changes

- ai@7.0.72

## 2.0.1

### Patch Changes

- 4233a40: Resume transformed WorkflowAgent streams using UI message chunk indexes.
- Updated dependencies [9a37469]
  - ai@7.0.71

## 2.0.0

### Major Changes

- 3238c04: Upgrade to Workflow 5 and drop Workflow 4 support. Applications must now install Workflow 5, which is currently available under the `beta` tag.

### Patch Changes

- d3cc3fe: Clear partial UI message parts when a WorkflowAgent model-call step is retried.
- Updated dependencies [e6087c9]
- Updated dependencies [9566914]
- Updated dependencies [b181020]
- Updated dependencies [7054073]
- Updated dependencies [a828527]
- Updated dependencies [d3cc3fe]
  - @ai-sdk/provider-utils@5.0.28
  - ai@7.0.70

## 1.0.70

### Patch Changes

- ai@7.0.69

## 1.0.69

### Patch Changes

- ai@7.0.68

## 1.0.68

### Patch Changes

- e6064c5: Honor `WorkflowAgent` model-call retry settings without stacking workflow step retries.
- 83f9b12: Expose the original value from model stream error parts on resolved WorkflowAgent results without retrying the durable model step.
  - ai@7.0.67

## 1.0.67

### Patch Changes

- e3325bd: Fix `WorkflowAgent` timeout handling by enforcing absolute deadlines inside durable model-call steps and routing timeouts through abort handling.

## 1.0.66

### Patch Changes

- c661693: Fix the Workflow integration test harness by aligning `@workflow/vitest` with the installed Workflow runtime.
- Updated dependencies [0782259]
- Updated dependencies [2fd1214]
  - ai@7.0.66

## 1.0.65

### Patch Changes

- Updated dependencies [dc8caae]
- Updated dependencies [72ec74f]
- Updated dependencies [c5b0515]
  - ai@7.0.65

## 1.0.64

### Patch Changes

- ai@7.0.64

## 1.0.63

### Patch Changes

- Updated dependencies [d0a5807]
- Updated dependencies [dcf33e8]
  - ai@7.0.63

## 1.0.62

### Patch Changes

- 419adc7: Honor `maxRetries` and `abortSignal` overrides returned from `prepareCall`.
- Updated dependencies [e0bcf52]
  - ai@7.0.62

## 1.0.61

### Patch Changes

- db6e0a5: Forward structured output response formats from `WorkflowAgent.stream()` to model stream calls.
- Updated dependencies [326054b]
- Updated dependencies [975bb28]
- Updated dependencies [7fbfc6d]
  - ai@7.0.61
  - @ai-sdk/provider-utils@5.0.27

## 1.0.60

### Patch Changes

- Updated dependencies [79c52ef]
  - ai@7.0.60

## 1.0.59

### Patch Changes

- Updated dependencies [401a4ba]
  - @ai-sdk/provider-utils@5.0.26
  - ai@7.0.59

## 1.0.58

### Patch Changes

- Updated dependencies [72ad23f]
- Updated dependencies [ad6a650]
- Updated dependencies [81cd026]
  - ai@7.0.58
  - @ai-sdk/provider@4.0.7
  - @ai-sdk/provider-utils@5.0.25

## 1.0.57

### Patch Changes

- Updated dependencies [1937bef]
  - @ai-sdk/provider-utils@5.0.24
  - ai@7.0.57

## 1.0.56

### Patch Changes

- 25c9120: Expose provider metadata on language-model-call end callbacks and telemetry spans.
- Updated dependencies [25c9120]
- Updated dependencies [89080c8]
- Updated dependencies [79d6195]
  - ai@7.0.56

## 1.0.55

### Patch Changes

- Updated dependencies [3469d0c]
  - @ai-sdk/provider@4.0.6
  - ai@7.0.55
  - @ai-sdk/provider-utils@5.0.23

## 1.0.54

### Patch Changes

- Updated dependencies [a6b17a2]
- Updated dependencies [5615eb7]
- Updated dependencies [36a3ff6]
  - ai@7.0.54

## 1.0.53

### Patch Changes

- Updated dependencies [cd0177b]
- Updated dependencies [2b60826]
- Updated dependencies [a09fdef]
  - ai@7.0.53
  - @ai-sdk/provider-utils@5.0.22

## 1.0.52

### Patch Changes

- 94e6a99: Stream executed tool results when a sibling tool pauses for client execution or approval.
- Updated dependencies [3836a85]
- Updated dependencies [1bec07d]
  - ai@7.0.52
  - @ai-sdk/provider-utils@5.0.21

## 1.0.51

### Patch Changes

- Updated dependencies [160ccdb]
  - @ai-sdk/provider-utils@5.0.20
  - ai@7.0.51

## 1.0.50

### Patch Changes

- Updated dependencies [79e133c]
- Updated dependencies [da64b51]
  - @ai-sdk/provider@4.0.5
  - ai@7.0.50
  - @ai-sdk/provider-utils@5.0.19

## 1.0.49

### Patch Changes

- ai@7.0.49

## 1.0.48

### Patch Changes

- ai@7.0.48

## 1.0.47

### Patch Changes

- Updated dependencies [5fc7da5]
- Updated dependencies [93b2acd]
  - @ai-sdk/provider-utils@5.0.18
  - ai@7.0.47

## 1.0.46

### Patch Changes

- ai@7.0.46

## 1.0.45

### Patch Changes

- Updated dependencies [d6ce0ee]
- Updated dependencies [fa95504]
- Updated dependencies [349afe7]
  - ai@7.0.45
  - @ai-sdk/provider-utils@5.0.17

## 1.0.44

### Patch Changes

- Updated dependencies [015acb4]
  - ai@7.0.44

## 1.0.43

### Patch Changes

- Updated dependencies [d8210b6]
- Updated dependencies [b192878]
  - @ai-sdk/provider-utils@5.0.16
  - ai@7.0.43

## 1.0.42

### Patch Changes

- Updated dependencies [1659cd5]
- Updated dependencies [60f97f6]
- Updated dependencies [6a5bdff]
- Updated dependencies [6de2ec1]
  - @ai-sdk/provider-utils@5.0.15
  - ai@7.0.42

## 1.0.41

### Patch Changes

- Updated dependencies [2e2224b]
  - ai@7.0.41

## 1.0.40

### Patch Changes

- Updated dependencies [c3782a6]
  - ai@7.0.40

## 1.0.39

### Patch Changes

- 1cff1eb: feat(workflow): support dynamic tool descriptions
- b666f57: feat(workflow): add stream instructions and initial prepareStep inputs
- d56638a: feat(workflow): add prepareCall setting parity
- c1100c4: refactor(workflow): simplify prepareStep overrides
- Updated dependencies [0c464d9]
- Updated dependencies [09a52cb]
- Updated dependencies [c49380c]
  - @ai-sdk/provider-utils@5.0.14
  - ai@7.0.39

## 1.0.38

### Patch Changes

- Updated dependencies [7bd6bdd]
- Updated dependencies [1e2f324]
  - ai@7.0.38
  - @ai-sdk/provider@4.0.4
  - @ai-sdk/provider-utils@5.0.13

## 1.0.37

### Patch Changes

- ai@7.0.37

## 1.0.36

### Patch Changes

- Updated dependencies [7fa85b2]
  - ai@7.0.36

## 1.0.35

### Patch Changes

- Updated dependencies [7f6650b]
- Updated dependencies [106ea59]
  - ai@7.0.35

## 1.0.34

### Patch Changes

- ai@7.0.34

## 1.0.33

### Patch Changes

- Updated dependencies [02ffdcb]
- Updated dependencies [76cb673]
- Updated dependencies [e808fa5]
- Updated dependencies [33647d7]
  - @ai-sdk/provider-utils@5.0.12
  - ai@7.0.33

## 1.0.32

### Patch Changes

- a50b88a: fix(workflow): preserve assistant text in tool-call conversation messages
- Updated dependencies [6cd7c74]
- Updated dependencies [e35bcae]
- Updated dependencies [a4eb3f3]
  - ai@7.0.32

## 1.0.31

### Patch Changes

- Updated dependencies [70f18c3]
- Updated dependencies [cd06458]
  - ai@7.0.31
  - @ai-sdk/provider-utils@5.0.11

## 1.0.30

### Patch Changes

- ai@7.0.30

## 1.0.29

### Patch Changes

- ai@7.0.29

## 1.0.28

### Patch Changes

- Updated dependencies [0bc8d4f]
  - ai@7.0.28

## 1.0.27

### Patch Changes

- Updated dependencies [ac01b79]
- Updated dependencies [31c7be8]
- Updated dependencies [2696562]
  - ai@7.0.27
  - @ai-sdk/provider-utils@5.0.10

## 1.0.26

### Patch Changes

- Updated dependencies [27d294d]
  - ai@7.0.26

## 1.0.25

### Patch Changes

- Updated dependencies [4be62c1]
- Updated dependencies [7805e4a]
- Updated dependencies [7805e4a]
- Updated dependencies [f8e82fd]
- Updated dependencies [cd12954]
  - @ai-sdk/provider-utils@5.0.9
  - ai@7.0.25

## 1.0.24

### Patch Changes

- Updated dependencies [e193290]
- Updated dependencies [e193290]
  - @ai-sdk/provider-utils@5.0.8
  - ai@7.0.24

## 1.0.23

### Patch Changes

- Updated dependencies [930f949]
  - ai@7.0.23

## 1.0.22

### Patch Changes

- Updated dependencies [8f89c25]
  - ai@7.0.22

## 1.0.21

### Patch Changes

- 308a519: chore: enforce consistent imports from `zod/v4` instead of `zod`
- Updated dependencies [308a519]
  - ai@7.0.21

## 1.0.20

### Patch Changes

- a4186d6: Promote the `repairToolCall` option to stable, with a deprecated `experimental_repairToolCall` alias for backwards compatibility.
- c29e0d7: fix (workflow): mark package as ESM so the published files match the `main`, `types`, and `exports` entrypoints in package.json. Previously `require('@ai-sdk/workflow')` failed with `MODULE_NOT_FOUND` because the declared CommonJS entrypoints were never published.
- Updated dependencies [b9ac19f]
- Updated dependencies [a4186d6]
  - ai@7.0.20

## 1.0.19

### Patch Changes

- Updated dependencies [be7f05a]
- Updated dependencies [ee55a07]
- Updated dependencies [aad737d]
- Updated dependencies [0f93c57]
  - ai@7.0.19
  - @ai-sdk/provider@4.0.3
  - @ai-sdk/provider-utils@5.0.7

## 1.0.18

### Patch Changes

- Updated dependencies [ac306ed]
  - @ai-sdk/provider-utils@5.0.6
  - ai@7.0.18

## 1.0.17

### Patch Changes

- 148babc: `WorkflowChatTransport` now drops orphan UI chunks (deltas/ends and tool output/approval chunks whose part was started before the resumed window) when reconnecting with a negative `initialStartIndex`, instead of crashing the AI SDK client. Self-contained `tool-input-available`/`tool-input-error` chunks establish the tool part and are never dropped. A one-time warning links to docs on rewinding to a step boundary server-side.
- e660e45: Reduce the `doStreamStep` step-boundary payload by returning minimal raw aggregates and reconstructing the `StepResult` outside the step, instead of serializing the full `StepResult` plus the per-chunk array into the durable event log.
- cc773bc: Expose `totalUsage` and `finishReason` on the `WorkflowAgent.stream()` result, mirroring `GenerateTextResult`/`StreamTextResult` and the existing `onEnd` event payload.
  - ai@7.0.17

## 1.0.16

### Patch Changes

- Updated dependencies [a8f9b6d]
  - ai@7.0.16

## 1.0.15

### Patch Changes

- ai@7.0.15

## 1.0.14

### Patch Changes

- 5c5c0f5: Add experimental streaming transcription support for transcription models, including OpenAI `gpt-realtime-whisper` and xAI WebSocket STT.
- Updated dependencies [5c5c0f5]
  - ai@7.0.14
  - @ai-sdk/provider@4.0.2
  - @ai-sdk/provider-utils@5.0.5

## 1.0.13

### Patch Changes

- ai@7.0.13

## 1.0.12

### Patch Changes

- Updated dependencies [ecfeb6f]
- Updated dependencies [a193137]
- Updated dependencies [c6f5e62]
  - ai@7.0.12
  - @ai-sdk/provider-utils@5.0.4

## 1.0.11

### Patch Changes

- Updated dependencies [0a87626]
  - ai@7.0.11

## 1.0.10

### Patch Changes

- Updated dependencies [8c616f0]
  - ai@7.0.10
  - @ai-sdk/provider-utils@5.0.3

## 1.0.9

### Patch Changes

- ai@7.0.9

## 1.0.8

### Patch Changes

- Updated dependencies [0274f34]
  - @ai-sdk/provider@4.0.1
  - ai@7.0.8
  - @ai-sdk/provider-utils@5.0.2

## 1.0.7

### Patch Changes

- Updated dependencies [d598481]
  - ai@7.0.7

## 1.0.6

### Patch Changes

- 4a9f4d5: `WorkflowChatTransport` now repairs UI message stream part framing, so duplicated or interleaved durable stream writes no longer crash the AI SDK consumer with `Received text-delta for missing text part`.
- 4016539: Forward `reasoning` generation settings from `WorkflowAgent` to model calls.
- Updated dependencies [989402d]
  - ai@7.0.6

## 1.0.5

### Patch Changes

- Updated dependencies [a2750db]
  - ai@7.0.5

## 1.0.4

### Patch Changes

- Updated dependencies [6a436e3]
  - @ai-sdk/provider-utils@5.0.1
  - ai@7.0.4

## 1.0.3

### Patch Changes

- ai@7.0.3

## 1.0.2

### Patch Changes

- ai@7.0.2

## 1.0.1

### Patch Changes

- ai@7.0.1

## 1.0.0

### Major Changes

- 1949571: feat(ai): make experimental_telemetry stable
- b3976a2: initial version

### Patch Changes

- 19736ee: feat(ai): rename onStepFinish to onStepEnd
- 382d53b: refactoring: rename context to runtimeContext
- b567a6c: dependency updates
- b402b95: `WorkflowAgent` now rejects system messages inside `prompt` or `messages` by default, matching the behavior of `generateText`/`streamText`. Set `allowSystemInMessages: true` to opt in to the previous behavior.
- eea8d98: refactoring: rename tool execution events
- 98627e5: feat(ai): remove onChunk event from telemetry
- ca446f8: feat: flexible tool descriptions
- 75763b0: agents: tag outgoing requests with an ai-sdk-agent user-agent segment for usage attribution (tool-loop, workflow)
- 9f0e36c: trigger release for all packages after provenance setup
- 29d8cf4: feat(ai): rename the core-event types
- 7fc6bd6: Raise minimum supported Node.js version to 22. Supported versions: 22, 24, and 26.
- a0ca584: fix (workflow): preserve invalid tool calls as errors instead of emitting synthetic success results
- eba685c: Remove `maxSteps` option from `WorkflowAgent`. Use `stopWhen` with stop conditions like `isStepCount()` instead.
- 0c4c275: trigger initial canary release
- 258c093: chore: ensure consistent import handling and avoid import duplicates or cycles
- 334ae5d: Update step performance metrics with explicit effective, input, output, and total token throughput fields.
- b8396f0: trigger initial beta release
- c3d4019: chore(ai): rename 'TelemetrySettings' to 'TelemetryOptions'
- 083947b: feat(ai): separate toolsContext from context
- bae5e2b: fix(security): re-validate tool approvals from client message history before execution

  The approval-replay path in `generateText`/`streamText` (and `WorkflowAgent.stream`) reconstructed approved tool calls from the client-supplied messages array and executed them without re-validating input against the tool's schema or re-applying the approval policy. A client could forge an assistant message with a pre-approved tool-call part and have the server execute a tool with attacker-chosen arguments.

  The replay path now validates HMAC signature (when `experimental_toolApprovalSecret` is configured), re-validates tool-call input against the tool's input schema, and re-resolves the approval policy before execution.

- d775a57: feat: introduce Instructions type
- f32c750: refactoring(ai): simplify mergeAbortSignals
- bf6c17b: Add `id` property to WorkflowAgent for telemetry identification, matching ToolLoopAgent's API surface.
- 3ca592a: Add `prompt` as an alternative to `messages` in `WorkflowAgent.stream()`, matching the `AgentCallParameters` pattern from ToolLoopAgent.
- eb49d29: Add constructor-level defaults for `stopWhen`, `activeTools`, `output`, `experimental_repairToolCall`, and `experimental_download` to WorkflowAgent, matching ToolLoopAgent's pattern. Stream-level values override constructor defaults.
- 0455f24: Enrich WorkflowAgent callback event shapes to align with ToolLoopAgent:
  - Add `stepNumber` to `onToolCallStart` and `onToolCallFinish`
  - Add `steps` (previous step results) to `onStepStart`
  - Adopt discriminated union pattern (`success: true/false`) for `onToolCallFinish`
  - Add `durationMs` to `onToolCallFinish`
- 43543dc: Add `experimental_sandbox` support to `WorkflowAgent`. The sandbox is passed to tool execution, configurable on the constructor or per stream, and available to `prepareStep` for per-step overrides.
- 0e462a7: Use `LanguageModel` type for model parameter, aligning with `ToolLoopAgent`. Remove async factory model form. Rename callback types to use `WorkflowAgentOn*` prefix.
- 39dad72: feat(workflow): add stable telemetry integration support to `WorkflowAgent` and remove legacy telemetry options.
- 1e4b350: Honor `tool.toModelOutput` in `WorkflowAgent`.

  `WorkflowAgent` now routes successful local, provider-executed, and approved tool results through each tool's optional `toModelOutput` hook, matching `generateText`, `streamText`, and `ToolLoopAgent`. Previously the hook was ignored and results were always serialized as `text` or `json`.

  Internally exports the shared tool-result model-output helpers from `ai/internal`, and uses the shared `getErrorMessage` behavior for workflow tool error results.

- c3a6524: Add a `stepNumber` option to `doStreamStep` so callers can create `StepResult` objects with the correct step number.
- 907e002: fix (workflow): forward provider-executed tool approvals to the provider on resume

  `WorkflowAgent` stripped every `tool-approval-request` and `tool-approval-response` part from the messages when resuming after a tool approval, regardless of whether the tool was locally or provider-executed. For provider-executed tools (e.g. MCP via the OpenAI Responses API) this silently dropped the approval before `convertToLanguageModelPrompt` could forward it, so the provider never learned of the approval and the tool was never executed. Local approvals are still executed and stripped, while provider-executed approvals are now preserved and forwarded to the provider, matching the discriminator core's `streamText` already uses. This is the inverse of the bug fixed in #14289.

- 1d56275: feat(workflow): add `runtimeContext` and `toolsContext` to `WorkflowAgent`.

  `runtimeContext` is shared agent state that flows through `prepareCall`, `prepareStep`, step results, and `onFinish`. `toolsContext` is a per-tool map; each tool receives its own validated entry as `context`, validated against `tool.contextSchema` when defined. The previous `experimental_context` option (and corresponding fields on related callbacks and option types) has been removed — use `runtimeContext` for shared state and `toolsContext` for per-tool values. Context values in `WorkflowAgent` should be serializable because they can cross workflow and step boundaries.

- 81e68da: Fix `stepNumber` on telemetry events emitted by `WorkflowAgent.stream` so per-step telemetry integrations (e.g. `@ai-sdk/devtools`) correctly key state per step.
- 69d7128: fix(workflow): reuse the core tool-approval validation in WorkflowAgent

  `WorkflowAgent.stream` previously reconstructed approved tool calls with a copy of the core collection logic and validated them inline. Because the logic was duplicated, it could drift from the hardened `generateText`/`streamText` implementation. WorkflowAgent now collects approvals via the shared `collectToolApprovals` and re-validates each one through the shared `validateApprovedToolApprovals` (input-schema re-validation, HMAC signature verification when configured, and approval-policy re-resolution) in addition to its existing `needsApproval` guard, so a client-forged approval cannot execute a tool with unvalidated input. The duplicated collector was removed; `collectToolApprovals` and `validateApprovedToolApprovals` are now exported from `ai/internal`.

- fbea042: refactor: replace duplicate `filterTools`/`filterToolSet` with shared `experimental_filterActiveTools` from `ai`

## 1.0.0-beta.107

### Patch Changes

- ai@7.0.0-beta.187

## 1.0.0-beta.106

### Patch Changes

- ai@7.0.0-beta.186

## 1.0.0-beta.105

### Patch Changes

- 75763b0: agents: tag outgoing requests with an ai-sdk-agent user-agent segment for usage attribution (tool-loop, workflow)
- Updated dependencies [75763b0]
  - ai@7.0.0-beta.185

## 1.0.0-beta.104

### Patch Changes

- 43543dc: Add `experimental_sandbox` support to `WorkflowAgent`. The sandbox is passed to tool execution, configurable on the constructor or per stream, and available to `prepareStep` for per-step overrides.

## 1.0.0-beta.103

### Patch Changes

- Updated dependencies [0416e3e]
  - @ai-sdk/provider@4.0.0-beta.20
  - ai@7.0.0-beta.184
  - @ai-sdk/provider-utils@5.0.0-beta.50

## 1.0.0-beta.102

### Patch Changes

- ai@7.0.0-beta.183

## 1.0.0-beta.101

### Patch Changes

- b402b95: `WorkflowAgent` now rejects system messages inside `prompt` or `messages` by default, matching the behavior of `generateText`/`streamText`. Set `allowSystemInMessages: true` to opt in to the previous behavior.

## 1.0.0-beta.100

### Patch Changes

- 907e002: fix (workflow): forward provider-executed tool approvals to the provider on resume

  `WorkflowAgent` stripped every `tool-approval-request` and `tool-approval-response` part from the messages when resuming after a tool approval, regardless of whether the tool was locally or provider-executed. For provider-executed tools (e.g. MCP via the OpenAI Responses API) this silently dropped the approval before `convertToLanguageModelPrompt` could forward it, so the provider never learned of the approval and the tool was never executed. Local approvals are still executed and stripped, while provider-executed approvals are now preserved and forwarded to the provider, matching the discriminator core's `streamText` already uses. This is the inverse of the bug fixed in #14289.

## 1.0.0-beta.99

### Patch Changes

- Updated dependencies [cc6ab90]
  - ai@7.0.0-beta.182

## 1.0.0-beta.98

### Patch Changes

- Updated dependencies [6a2caf9]
  - ai@7.0.0-beta.181

## 1.0.0-beta.97

### Patch Changes

- Updated dependencies [81a284b]
  - ai@7.0.0-beta.180

## 1.0.0-beta.96

### Patch Changes

- ai@7.0.0-beta.179

## 1.0.0-beta.95

### Patch Changes

- Updated dependencies [b097c52]
  - ai@7.0.0-beta.178

## 1.0.0-beta.94

### Patch Changes

- b8396f0: trigger initial beta release
- Updated dependencies [b8396f0]
  - @ai-sdk/provider-utils@5.0.0-beta.49
  - @ai-sdk/provider@4.0.0-beta.19
  - ai@7.0.0-beta.177

## 1.0.0-canary.93

### Patch Changes

- ai@7.0.0-canary.176

## 1.0.0-canary.92

### Patch Changes

- Updated dependencies [6ec57f5]
  - ai@7.0.0-canary.175

## 1.0.0-canary.91

### Patch Changes

- ai@7.0.0-canary.174

## 1.0.0-canary.90

### Patch Changes

- ai@7.0.0-canary.173

## 1.0.0-canary.89

### Patch Changes

- Updated dependencies [aeda373]
- Updated dependencies [25a64f8]
- Updated dependencies [375fdd7]
- Updated dependencies [f18b08f]
- Updated dependencies [b4507d5]
  - @ai-sdk/provider-utils@5.0.0-canary.48
  - ai@7.0.0-canary.172

## 1.0.0-canary.88

### Patch Changes

- Updated dependencies [89ad56f]
- Updated dependencies [f9a496f]
- Updated dependencies [3295831]
  - ai@7.0.0-canary.171

## 1.0.0-canary.87

### Patch Changes

- bae5e2b: fix(security): re-validate tool approvals from client message history before execution

  The approval-replay path in `generateText`/`streamText` (and `WorkflowAgent.stream`) reconstructed approved tool calls from the client-supplied messages array and executed them without re-validating input against the tool's schema or re-applying the approval policy. A client could forge an assistant message with a pre-approved tool-call part and have the server execute a tool with attacker-chosen arguments.

  The replay path now validates HMAC signature (when `experimental_toolApprovalSecret` is configured), re-validates tool-call input against the tool's input schema, and re-resolves the approval policy before execution.

- 69d7128: fix(workflow): reuse the core tool-approval validation in WorkflowAgent

  `WorkflowAgent.stream` previously reconstructed approved tool calls with a copy of the core collection logic and validated them inline. Because the logic was duplicated, it could drift from the hardened `generateText`/`streamText` implementation. WorkflowAgent now collects approvals via the shared `collectToolApprovals` and re-validates each one through the shared `validateApprovedToolApprovals` (input-schema re-validation, HMAC signature verification when configured, and approval-policy re-resolution) in addition to its existing `needsApproval` guard, so a client-forged approval cannot execute a tool with unvalidated input. The duplicated collector was removed; `collectToolApprovals` and `validateApprovedToolApprovals` are now exported from `ai/internal`.

- Updated dependencies [bae5e2b]
- Updated dependencies [69d7128]
  - ai@7.0.0-canary.170
  - @ai-sdk/provider-utils@5.0.0-canary.47

## 1.0.0-canary.86

### Patch Changes

- Updated dependencies [a5018ab]
- Updated dependencies [21d3d60]
- Updated dependencies [426dbbb]
- Updated dependencies [7fd3360]
  - ai@7.0.0-canary.169

## 1.0.0-canary.85

### Patch Changes

- 1e4b350: Honor `tool.toModelOutput` in `WorkflowAgent`.

  `WorkflowAgent` now routes successful local, provider-executed, and approved tool results through each tool's optional `toModelOutput` hook, matching `generateText`, `streamText`, and `ToolLoopAgent`. Previously the hook was ignored and results were always serialized as `text` or `json`.

  Internally exports the shared tool-result model-output helpers from `ai/internal`, and uses the shared `getErrorMessage` behavior for workflow tool error results.

- Updated dependencies [1e4b350]
  - ai@7.0.0-canary.168

## 1.0.0-canary.84

### Patch Changes

- Updated dependencies [4757690]
- Updated dependencies [eeefc3f]
- Updated dependencies [b79b6a8]
  - ai@7.0.0-canary.167

## 1.0.0-canary.83

### Patch Changes

- 19736ee: feat(ai): rename onStepFinish to onStepEnd
- Updated dependencies [19736ee]
- Updated dependencies [d66ae02]
- Updated dependencies [e4182bd]
  - ai@7.0.0-canary.166

## 1.0.0-canary.82

### Patch Changes

- Updated dependencies [ce769dd]
  - @ai-sdk/provider@4.0.0-canary.18
  - ai@7.0.0-canary.165
  - @ai-sdk/provider-utils@5.0.0-canary.46

## 1.0.0-canary.81

### Patch Changes

- ai@7.0.0-canary.164

## 1.0.0-canary.80

### Patch Changes

- Updated dependencies [ee798eb]
- Updated dependencies [daf6637]
- Updated dependencies [c907622]
  - @ai-sdk/provider-utils@5.0.0-canary.45
  - ai@7.0.0-canary.163

## 1.0.0-canary.79

### Patch Changes

- ai@7.0.0-canary.162

## 1.0.0-canary.78

### Patch Changes

- ai@7.0.0-canary.161

## 1.0.0-canary.77

### Patch Changes

- ai@7.0.0-canary.160

## 1.0.0-canary.76

### Patch Changes

- Updated dependencies [b5092f5]
  - ai@7.0.0-canary.159

## 1.0.0-canary.75

### Patch Changes

- Updated dependencies [bcce2dd]
  - ai@7.0.0-canary.158

## 1.0.0-canary.74

### Patch Changes

- ai@7.0.0-canary.157

## 1.0.0-canary.73

### Patch Changes

- Updated dependencies [023550e]
- Updated dependencies [e92fc45]
  - ai@7.0.0-canary.156

## 1.0.0-canary.72

### Patch Changes

- Updated dependencies [e67d80e]
- Updated dependencies [6cca112]
- Updated dependencies [82fc0ab]
- Updated dependencies [76fd58c]
  - ai@7.0.0-canary.155

## 1.0.0-canary.71

### Patch Changes

- Updated dependencies [594029e]
  - ai@7.0.0-canary.154

## 1.0.0-canary.70

### Patch Changes

- Updated dependencies [6c93e36]
- Updated dependencies [f617ac2]
  - @ai-sdk/provider-utils@5.0.0-canary.44
  - ai@7.0.0-canary.153

## 1.0.0-canary.69

### Patch Changes

- ai@7.0.0-canary.152

## 1.0.0-canary.68

### Patch Changes

- ai@7.0.0-canary.151

## 1.0.0-canary.67

### Patch Changes

- ai@7.0.0-canary.150

## 1.0.0-canary.66

### Patch Changes

- Updated dependencies [e3d9c0e]
  - ai@7.0.0-canary.149

## 1.0.0-canary.65

### Patch Changes

- Updated dependencies [2852a84]
  - ai@7.0.0-canary.148

## 1.0.0-canary.64

### Patch Changes

- ai@7.0.0-canary.147

## 1.0.0-canary.63

### Patch Changes

- ai@7.0.0-canary.146

## 1.0.0-canary.62

### Patch Changes

- ai@7.0.0-canary.145

## 1.0.0-canary.61

### Patch Changes

- 7fc6bd6: Raise minimum supported Node.js version to 22. Supported versions: 22, 24, and 26.
- Updated dependencies [7fc6bd6]
  - ai@7.0.0-canary.144
  - @ai-sdk/provider-utils@5.0.0-canary.43
  - @ai-sdk/provider@4.0.0-canary.17

## 1.0.0-canary.60

### Patch Changes

- b567a6c: dependency updates
- Updated dependencies [a6617c5]
  - @ai-sdk/provider-utils@5.0.0-canary.42
  - ai@7.0.0-canary.143

## 1.0.0-canary.59

### Patch Changes

- Updated dependencies [62d6481]
  - ai@7.0.0-canary.142

## 1.0.0-canary.58

### Patch Changes

- Updated dependencies [e3a0419]
  - ai@7.0.0-canary.141

## 1.0.0-canary.57

### Patch Changes

- ai@7.0.0-canary.140

## 1.0.0-canary.56

### Patch Changes

- 334ae5d: Update step performance metrics with explicit effective, input, output, and total token throughput fields.
- Updated dependencies [334ae5d]
- Updated dependencies [28dfa06]
- Updated dependencies [e93fa91]
  - ai@7.0.0-canary.139
  - @ai-sdk/provider-utils@5.0.0-canary.41

## 1.0.0-canary.55

### Patch Changes

- ai@7.0.0-canary.138

## 1.0.0-canary.54

### Patch Changes

- 98627e5: feat(ai): remove onChunk event from telemetry
- Updated dependencies [98627e5]
- Updated dependencies [476e1ca]
  - ai@7.0.0-canary.137

## 1.0.0-canary.53

### Patch Changes

- Updated dependencies [a7de9c9]
  - @ai-sdk/provider-utils@5.0.0-canary.40
  - ai@7.0.0-canary.136

## 1.0.0-canary.52

### Patch Changes

- Updated dependencies [105f95b]
  - @ai-sdk/provider-utils@5.0.0-canary.39
  - ai@7.0.0-canary.135

## 1.0.0-canary.51

### Patch Changes

- Updated dependencies [ed74dae]
- Updated dependencies [f4cc8eb]
- Updated dependencies [e80ada0]
- Updated dependencies [1dca341]
- Updated dependencies [2605e5f]
  - ai@7.0.0-canary.134

## 1.0.0-canary.50

### Patch Changes

- Updated dependencies [38ca8dc]
- Updated dependencies [6d76710]
  - ai@7.0.0-canary.133

## 1.0.0-canary.49

### Patch Changes

- 81e68da: Fix `stepNumber` on telemetry events emitted by `WorkflowAgent.stream` so per-step telemetry integrations (e.g. `@ai-sdk/devtools`) correctly key state per step.
- Updated dependencies [eaf849f]
- Updated dependencies [8565dcb]
  - ai@7.0.0-canary.132

## 1.0.0-canary.48

### Patch Changes

- c3a6524: Add a `stepNumber` option to `doStreamStep` so callers can create `StepResult` objects with the correct step number.

## 1.0.0-canary.47

### Patch Changes

- ca446f8: feat: flexible tool descriptions
- Updated dependencies [b67525f]
- Updated dependencies [ca446f8]
- Updated dependencies [bcacd48]
  - ai@7.0.0-canary.131
  - @ai-sdk/provider-utils@5.0.0-canary.38

## 1.0.0-canary.46

### Patch Changes

- ai@7.0.0-canary.130

## 1.0.0-canary.45

### Patch Changes

- Updated dependencies [d1b3786]
  - ai@7.0.0-canary.129

## 1.0.0-canary.44

### Patch Changes

- Updated dependencies [d848405]
  - @ai-sdk/provider-utils@5.0.0-canary.37
  - ai@7.0.0-canary.128

## 1.0.0-canary.43

### Patch Changes

- d775a57: feat: introduce Instructions type
- 39dad72: feat(workflow): add stable telemetry integration support to `WorkflowAgent` and remove legacy telemetry options.
- Updated dependencies [e95e38d]
- Updated dependencies [016e877]
- Updated dependencies [ca99fea]
- Updated dependencies [ca39020]
- Updated dependencies [d775a57]
- Updated dependencies [538c12b]
  - ai@7.0.0-canary.127
  - @ai-sdk/provider-utils@5.0.0-canary.36

## 1.0.0-canary.42

### Patch Changes

- Updated dependencies [f634bac]
  - @ai-sdk/provider-utils@5.0.0-canary.35
  - ai@7.0.0-canary.126

## 1.0.0-canary.41

### Patch Changes

- 1d56275: feat(workflow): add `runtimeContext` and `toolsContext` to `WorkflowAgent`.

  `runtimeContext` is shared agent state that flows through `prepareCall`, `prepareStep`, step results, and `onFinish`. `toolsContext` is a per-tool map; each tool receives its own validated entry as `context`, validated against `tool.contextSchema` when defined. The previous `experimental_context` option (and corresponding fields on related callbacks and option types) has been removed — use `runtimeContext` for shared state and `toolsContext` for per-tool values. Context values in `WorkflowAgent` should be serializable because they can cross workflow and step boundaries.

## 1.0.0-canary.40

### Patch Changes

- Updated dependencies [fd4f578]
- Updated dependencies [31f69de]
- Updated dependencies [7c71ac6]
- Updated dependencies [c0c8ca2]
- Updated dependencies [5faf71c]
- Updated dependencies [69254e0]
- Updated dependencies [3015fc3]
- Updated dependencies [eee1166]
- Updated dependencies [7dbf992]
  - ai@7.0.0-canary.125
  - @ai-sdk/provider-utils@5.0.0-canary.34

## 1.0.0-canary.39

### Patch Changes

- Updated dependencies [69aeb0e]
- Updated dependencies [48e92f3]
  - ai@7.0.0-canary.124

## 1.0.0-canary.38

### Patch Changes

- Updated dependencies [7392266]
- Updated dependencies [4bb4dbc]
  - ai@7.0.0-canary.123

## 1.0.0-canary.37

### Patch Changes

- Updated dependencies [79b2468]
- Updated dependencies [c22750c]
  - ai@7.0.0-canary.122

## 1.0.0-canary.36

### Patch Changes

- Updated dependencies [2427d88]
- Updated dependencies [5588abd]
- Updated dependencies [6dd6b83]
  - @ai-sdk/provider-utils@5.0.0-canary.33
  - ai@7.0.0-canary.121

## 1.0.0-canary.35

### Patch Changes

- Updated dependencies [5463d0d]
  - @ai-sdk/provider-utils@5.0.0-canary.32
  - @ai-sdk/provider@4.0.0-canary.16
  - ai@7.0.0-canary.120

## 1.0.0-canary.34

### Patch Changes

- ai@7.0.0-canary.119

## 1.0.0-canary.33

### Patch Changes

- Updated dependencies [47e65d6]
  - ai@7.0.0-canary.118

## 1.0.0-canary.32

### Patch Changes

- 0c4c275: trigger initial canary release
- Updated dependencies [0c4c275]
  - @ai-sdk/provider-utils@5.0.0-canary.31
  - @ai-sdk/provider@4.0.0-canary.15
  - ai@7.0.0-canary.117

## 1.0.0-beta.31

### Patch Changes

- ai@7.0.0-beta.116

## 1.0.0-beta.30

### Patch Changes

- Updated dependencies [08d2129]
- Updated dependencies [202f107]
  - @ai-sdk/provider-utils@5.0.0-beta.30
  - ai@7.0.0-beta.115

## 1.0.0-beta.29

### Patch Changes

- 258c093: chore: ensure consistent import handling and avoid import duplicates or cycles
- Updated dependencies [43a6750]
- Updated dependencies [81caa5d]
- Updated dependencies [1f7db50]
- Updated dependencies [9bd6512]
- Updated dependencies [258c093]
- Updated dependencies [b6783da]
- Updated dependencies [6147cdf]
  - ai@7.0.0-beta.114
  - @ai-sdk/provider-utils@5.0.0-beta.29
  - @ai-sdk/provider@4.0.0-beta.14

## 1.0.0-beta.28

### Patch Changes

- 9f0e36c: trigger release for all packages after provenance setup
- Updated dependencies [9f0e36c]
  - ai@7.0.0-beta.113
  - @ai-sdk/provider@4.0.0-beta.13
  - @ai-sdk/provider-utils@5.0.0-beta.28

## 1.0.0-beta.27

### Patch Changes

- 29d8cf4: feat(ai): rename the core-event types
- a0ca584: fix (workflow): preserve invalid tool calls as errors instead of emitting synthetic success results
- Updated dependencies [785fe16]
- Updated dependencies [5f3749c]
- Updated dependencies [0a51f7d]
- Updated dependencies [71d3022]
- Updated dependencies [67df0a0]
- Updated dependencies [4181cfe]
- Updated dependencies [51ce232]
- Updated dependencies [cf93359]
- Updated dependencies [befb78c]
- Updated dependencies [29d8cf4]
- Updated dependencies [0458559]
- Updated dependencies [58a2ad7]
- Updated dependencies [5852c0a]
- Updated dependencies [37d69b2]
- Updated dependencies [1043274]
- Updated dependencies [7f59f04]
- Updated dependencies [7677c1e]
- Updated dependencies [116c89f]
- Updated dependencies [f58f9bc]
- Updated dependencies [e1bfb9c]
- Updated dependencies [e87d71b]
- Updated dependencies [9d486aa]
- Updated dependencies [9b0bc8a]
- Updated dependencies [fc92055]
- Updated dependencies [4e095b0]
  - @ai-sdk/provider-utils@5.0.0-beta.27
  - ai@7.0.0-beta.112

## 1.0.0-beta.26

### Major Changes

- 1949571: feat(ai): make experimental_telemetry stable

### Patch Changes

- f32c750: refactoring(ai): simplify mergeAbortSignals
- Updated dependencies [f319fde]
- Updated dependencies [1949571]
- Updated dependencies [511902c]
- Updated dependencies [6542d93]
- Updated dependencies [2e98477]
- Updated dependencies [876fd3e]
- Updated dependencies [f32c750]
  - ai@7.0.0-beta.111
  - @ai-sdk/provider-utils@5.0.0-beta.26

## 1.0.0-beta.25

### Patch Changes

- Updated dependencies [72cb801]
  - ai@7.0.0-beta.110

## 1.0.0-beta.24

### Patch Changes

- eea8d98: refactoring: rename tool execution events
- Updated dependencies [ec98264]
- Updated dependencies [eea8d98]
- Updated dependencies [75ef93e]
  - ai@7.0.0-beta.109
  - @ai-sdk/provider-utils@5.0.0-beta.25

## 1.0.0-beta.23

### Patch Changes

- Updated dependencies [f807e45]
  - @ai-sdk/provider-utils@5.0.0-beta.24
  - ai@7.0.0-beta.108

## 1.0.0-beta.22

### Patch Changes

- Updated dependencies [350ea38]
  - @ai-sdk/provider-utils@5.0.0-beta.23
  - ai@7.0.0-beta.107

## 1.0.0-beta.21

### Patch Changes

- fbea042: refactor: replace duplicate `filterTools`/`filterToolSet` with shared `experimental_filterActiveTools` from `ai`

## 1.0.0-beta.20

### Patch Changes

- ai@7.0.0-beta.106

## 1.0.0-beta.19

### Patch Changes

- Updated dependencies [33d099c]
  - ai@7.0.0-beta.105

## 1.0.0-beta.18

### Patch Changes

- eba685c: Remove `maxSteps` option from `WorkflowAgent`. Use `stopWhen` with stop conditions like `isStepCount()` instead.
- Updated dependencies [2a74d43]
  - ai@7.0.0-beta.104

## 1.0.0-beta.17

### Patch Changes

- 382d53b: refactoring: rename context to runtimeContext
- c3d4019: chore(ai): rename 'TelemetrySettings' to 'TelemetryOptions'
- 083947b: feat(ai): separate toolsContext from context
- Updated dependencies [382d53b]
- Updated dependencies [7bf7d7f]
- Updated dependencies [c3d4019]
- Updated dependencies [083947b]
  - ai@7.0.0-beta.103
  - @ai-sdk/provider-utils@5.0.0-beta.22

## 1.0.0-beta.16

### Patch Changes

- ai@7.0.0-beta.102

## 1.0.0-beta.15

### Patch Changes

- Updated dependencies [4873966]
  - ai@7.0.0-beta.101

## 1.0.0-beta.14

### Patch Changes

- Updated dependencies [add1126]
  - @ai-sdk/provider-utils@5.0.0-beta.21
  - ai@7.0.0-beta.100

## 1.0.0-beta.13

### Patch Changes

- Updated dependencies [2a9c144]
  - ai@7.0.0-beta.99

## 1.0.0-beta.12

### Patch Changes

- ai@7.0.0-beta.98

## 1.0.0-beta.11

### Patch Changes

- Updated dependencies [208d045]
  - ai@7.0.0-beta.97

## 1.0.0-beta.10

### Patch Changes

- ai@7.0.0-beta.96

## 1.0.0-beta.9

### Patch Changes

- Updated dependencies [c4f4b5f]
  - ai@7.0.0-beta.95

## 1.0.0-beta.8

### Patch Changes

- 0455f24: Enrich WorkflowAgent callback event shapes to align with ToolLoopAgent:
  - Add `stepNumber` to `onToolCallStart` and `onToolCallFinish`
  - Add `steps` (previous step results) to `onStepStart`
  - Adopt discriminated union pattern (`success: true/false`) for `onToolCallFinish`
  - Add `durationMs` to `onToolCallFinish`

## 1.0.0-beta.7

### Patch Changes

- Updated dependencies [1582efa]
  - ai@7.0.0-beta.94

## 1.0.0-beta.6

### Patch Changes

- Updated dependencies [bc47739]
  - ai@7.0.0-beta.93

## 1.0.0-beta.5

### Patch Changes

- bf6c17b: Add `id` property to WorkflowAgent for telemetry identification, matching ToolLoopAgent's API surface.
- 3ca592a: Add `prompt` as an alternative to `messages` in `WorkflowAgent.stream()`, matching the `AgentCallParameters` pattern from ToolLoopAgent.
- eb49d29: Add constructor-level defaults for `stopWhen`, `activeTools`, `output`, `experimental_repairToolCall`, and `experimental_download` to WorkflowAgent, matching ToolLoopAgent's pattern. Stream-level values override constructor defaults.

## 1.0.0-beta.4

### Patch Changes

- ai@7.0.0-beta.92

## 1.0.0-beta.3

### Patch Changes

- 0e462a7: Use `LanguageModel` type for model parameter, aligning with `ToolLoopAgent`. Remove async factory model form. Rename callback types to use `WorkflowAgentOn*` prefix.

## 1.0.0-beta.2

### Patch Changes

- ai@7.0.0-beta.91

## 1.0.0-beta.1

### Patch Changes

- Updated dependencies [1db29c8]
  - ai@7.0.0-beta.90

## 1.0.0-beta.0

### Major Changes

- b3976a2: initial version

### Patch Changes

- Updated dependencies [b3976a2]
- Updated dependencies [ff5eba1]
  - @ai-sdk/provider-utils@5.0.0-beta.20
  - @ai-sdk/provider@4.0.0-beta.12
  - ai@7.0.0-beta.89
