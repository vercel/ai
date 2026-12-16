# Harness adapter requirements

This documents high-level requirements for implementing a harness adapter for the `HarnessAgent` layer.

## Feasibility and critical adapter guidelines

Every harness adapter must follow all `harness-*.md` guidelines in [`.agents/guidelines/`](../.agents/guidelines/).

In almost every case, the underlying harness's SDK or CLI is a third-party product. Where a guideline rule specifies an alternative (for example, running as an in-sandbox harness when an upstream SDK cannot route session artifacts exclusively to `HarnessV2Log`), the adapter may use that alternative. If an underlying harness SDK or CLI can meet neither a requirement nor its stated alternative, or cannot meet a requirement that has no alternative, supporting that harness in this repository is infeasible due to upstream limitations.

Additionally, if the adapter cannot support any one of the following, the underlying SDK or CLI is equally not feasible to use with `HarnessAgent`.

- Emit observable bash/shell tool calls.
- Emit an event indicating when a file is created, modified, or deleted.
- Support custom tools.
- Support custom skills.
- Support custom instructions.
- Allow model selection.
- Support automatic compaction.
- Support resuming a session that was started in another process, including if the sandbox was stopped in between.

## Tool approval requirements

Every harness adapter must support built-in tool approvals and custom tool approvals. Both are mostly handled by the `HarnessAgent` internal engine, but the harness adapter must be able to intercept every tool call, forward to the relevant `HarnessAgent` logic, and respect the outcome, with no exceptions.

If any specific `toolApproval` or `builtinToolApprovalPolicy` configuration cannot be supported by the underlying SDK or CLI, the harness adapter must explicitly throw an error when such a configuration is used. Adhering to tool approval configuration is critical, so an error that prevents using the harness with that configuration is the only acceptable alternative.

## Additional capabilities every harness adapter _should_ have

Implement these where possible, and document each unsupported capability as a notable gap in the harness documentation. Runtime warnings are also encouraged. Throwing an error when these are unsupported is not forbidden, but not required either.

- Emit observable tool calls for all native tools.
- Support built-in tool filtering.
- Support structured output.
- Support vision / image inputs.
- Support mid-turn steering.
- Re-apply `prepareCall`-derived settings when they change between turns.

### Additional capabilities which are nice to have on a harness adapter

Include these when possible, but unsupported capabilities do not need to be explicitly called out in documentation.

- Support being used in a browser runtime (alternative to Node).
- Support manually invoked compaction.

## Example coverage

Other than regular test coverage, every harness adapter must be covered with runnable examples in `examples/ai-functions/src/harness-agent` and interactive Next.js app examples in `examples/harness-e2e-next`.

The sections below outline what examples you must provide for every harness.

### `examples/ai-functions/src/harness-agent`

- Runnable examples that can be executed autonomously and either PASS or FAIL.
- While they can be individually executed via `pnpm tsx` like other (non-harness) examples in `examples/ai-functions`, for the harness examples specifically using the `./tools/run-harness-agent-examples.sh` script is recommended as it allows running them in bulk and provides a comprehensive summary at the end.
- When adding a harness, you must add all example files for that harness that the other already existing harness adapters include.
  1. Check via e.g. `ls examples/ai-functions/src/harness-agent/claude-code` and `ls examples/ai-functions/src/harness-agent/codex`.
  2. Copy over the files that are present in both folders from one of them, into the new folder for the harness adapter you're implementing.
  3. Make sure the file contents are identical, except for the specific harness adapter import and usage, and occasional harness-specific nuances (e.g. whether or not to configure open ports in the sandbox used).
- Important: You must include all example files per the above, _even if_ you know some of them will fail, e.g. because the harness adapter has a known limitation, per the ["Should have"](#should-have) or ["Nice to have"](#nice-to-have) sections above.

### `examples/harness-e2e-next`

- Interactive examples for non-durable harness execution that can be used as part of the Next.js app. They are more manual and more elaborate to test; however, they are crucial to cover aspects such as cross-process session resumption and workflow usage of `HarnessAgent`.
- To test these example pages, run `pnpm --filter harness-e2e-next dev` to start the dev server, then visit `localhost:3000` in the browser.
- When adding a harness, you must add all example pages for that harness that the other already existing harness adapters include. Each example consists of an agent definition file in `examples/harness-e2e-next/agent/harness/<harness-id>/`, an API route in `examples/harness-e2e-next/app/api/harness/<harness-id>`, and a page route in `examples/harness-e2e-next/app/harness/<harness-id>`.
  1. Look into one of the harness folders in each of the three locations (e.g. `claude-code` or `codex`).
  2. Copy over the files that are present, into the new folders for the harness adapter you're implementing.
  3. Make sure the file contents are identical, except for of course the specific harness adapter import and usage, and occasional harness-specific nuances (e.g. whether or not to configure open ports in the sandbox used).
- Important: You must include all example routes per the above. All of them must be generally usable.
