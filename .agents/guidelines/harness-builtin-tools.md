---
fileMatcher:
  - 'packages/harness-*/src/*-builtin-tools.ts'
  - 'packages/harness-*/src/builtin-tools/**/*.ts'
  - 'packages/harness-*/src/*-drive.ts'
  - '!packages/harness-*/src/**/*.test.ts'
  - '!packages/harness-*/src/**/*.test-d.ts'
  - '!packages/harness-acp/**'
  - '!packages/harness-cline/**'
  - '!packages/harness-cursor/**'
  - '!packages/harness-deepagents/**'
  - '!packages/harness-github-copilot/**'
  - '!packages/harness-grok-build/**'
---

# Harness Built-in Tools Guidelines

Critical built-in tool gating, canonical tool metadata, and approval/suspension handling requirements for harness adapters under `packages/harness-*` (excluding legacy `HarnessV1` adapters). See `architecture/harness-adapter-requirements.md` for upstream feasibility policy.

## HBT-1: Route all built-in tools through engine approval APIs without hard-coded blocks

- **Severity**: blocker
- **Applies to**: All harness adapter drive and built-in tool implementations

Every built-in tool call must go through the engine's `executeBuiltinTool()` (for in-process runtimes) or `gateBuiltinTool()` (for closed in-sandbox runtimes) before execution.

- Do not impose separate hard-coded path blocks (such as denying paths outside `workDir`) that override `builtinToolApprovalPolicy`. Built-in tool approvals are enforced centrally by the engine via `builtinToolApprovalPolicy` (defaulting to `{ status: 'not-applicable' }` when omitted, so all built-in tools run without prompting).

**Example:**

```ts
const output = await context.executeBuiltinTool({
  toolCallId,
  toolName: 'read',
  input: normalizedInput,
  execute: ({ abortSignal }) =>
    readSandboxFile({ sandboxSession, input: normalizedInput, abortSignal }),
});
```

## HBT-2: Declare `canonicalTool` metadata and normalize tool paths

- **Severity**: blocker
- **Applies to**: All built-in tools that read, write, edit, delete, or patch files or run shell commands

Every built-in tool that reads files, edits/writes/deletes/patches files, or runs shell commands must declare the matching `canonicalTool` (`readFile`, `writeFile`, `editFile`, `deleteFile`, `patchFiles`, or `shell` with optional `getCwd`).

Before passing `input` to `executeBuiltinTool()` or `gateBuiltinTool()`, adapters must normalize any harness-specific path aliases or virtual workspace prefixes (for example a virtual `/workspace` prefix, `@`-prefixed paths, or `file://` URLs) so the engine evaluates the exact path the tool will access.

**Example:**

```ts
export const BUILTIN_TOOLS = {
  read: harnessV2BuiltinTool<ReadInput>({
    description: 'Reads a file from the sandbox.',
    inputSchema: readInputSchema,
    outputSchema: readOutputSchema,
    replay: 'safe',
    canonicalTool: {
      kind: 'readFile',
      getFilePath: input => input.path,
    },
  }),
  shell: harnessV2BuiltinTool<ShellInput>({
    description: 'Runs a shell command in the sandbox.',
    inputSchema: shellInputSchema,
    outputSchema: shellOutputSchema,
    replay: 'never',
    canonicalTool: {
      kind: 'shell',
      getCommand: input => input.command,
      getCwd: input => input.cwd,
    },
  }),
};
```

## HBT-3: Handle `denied` and `suspended` outcomes cleanly

- **Severity**: blocker
- **Applies to**: All harness adapter drive implementations (`src/*-drive.ts`)

Adapters must handle both `{ type: 'denied', reason }` (passing the denial to the model without executing the tool) and `{ type: 'suspended', reason }` (pausing cleanly without sending a placeholder result to the model, and resuming cleanly on the next drive).

When a closed in-sandbox runtime cannot suspend a specific `gateBuiltinTool()` call (such as on parallel multi-tool steps or subagent calls), the adapter must pass `canSuspend: false` so no orphaned `tool-approval-request` is emitted, and deny the call so nothing requiring `user-approval` ever runs unapproved.

**Example:**

```ts
const gate = await context.gateBuiltinTool({
  toolCallId,
  toolName,
  input: normalizedInput,
  canSuspend: isMainAgent && !hasParallelPendingCall,
});

if (gate.type === 'denied') {
  return denyToolCall(gate.reason);
}
if (gate.type === 'suspended') {
  this.turnSuspended = true;
  return pauseDriveWithoutPlaceholderResult();
}
```
