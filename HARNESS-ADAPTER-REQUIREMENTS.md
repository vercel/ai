# Critical harness adapter requirements

This documents CRITICAL configuration requirements every harness adapter MUST follow for using its underlying harness's SDK or CLI.

The underlying harness's SDK or CLI in almost every case is a third-party product. Therefore, the below requirements also state alternatives for when the actual requirement cannot be met.

If a harness's SDK or CLI can meet neither a requirement nor its alternative, or if it cannot meet a requirement that does not provide an alternative, supporting this harness in our repository is infeasible due to upstream limitations.

1. **R1:** A harness must store its sessions and other internal artifacts exclusively in its given `HarnessV2Log`.
   - **Alternative:** If a harness is not configurable that way, it must be run as an in-sandbox harness.
2. **R2:** A harness must NEVER store any configuration or state on the host environment. This is largely implied by **R1**, but needs to be called out specifically, to ensure the harness adapter is multitenant-compliant.
3. **R3:** A harness must be configured to ignore configuration files (e.g. JSON, YAML) present in the sandbox's `workDir` that would affect its behavior. Markdown files in the sandbox's `workDir` that are purely instructions (e.g. `AGENTS.md`, skills) must only be processed when configured to do so via the given `sandboxConfig.trustPolicy`.
4. **R4:** A harness adapter must NEVER forward AI credentials into the sandbox. If the underlying harness runs inside the sandbox and requires credentials, it must receive mock credentials which get replaced with real credentials via proxying on the host boundary, relying on the sandbox's `addRequestTransformations`. If the sandbox does not support `addRequestTransformations`, credentials for the sandbox cannot be safely handled, so the harness adapter for an in-sandbox harness must throw an error.
5. **R5:** A harness adapter must configure its underlying harness so that it adheres to the real system instructions, built-in skills, and built-in tool definitions from that harness. It must not disable built-in tools (unless explicitly configured to do so via given `activeTools` or `inactiveTools`), and it must NEVER replace built-in tools with custom tool definitions. Replacing a built-in tool's execution callback itself is acceptable, where the underlying harness naturally supports that via dedicated API surface.
6. **R6:** A harness adapter must only ever emit stream parts from within an effect callback function. The only exception to this are in-sandbox harnesses: They may use `unsafeEmit` as a stopgap when emitting from within an effect callback function is impossible. A harness adapter where it's harness runs on host (preferred over in-sandbox) must NEVER use `unsafeEmit`.

## TODO: Iterate on these because `permissionMode` won't exist anymore in v2

7. **R7:** Every harness must require user approval for its builtin bash tool when used with `permissionMode: 'allow-reads' | 'allow-edits'`.
   - **Alternative:** If a harness is not configurable that way, it must immediately throw when invoked with permission mode `allow-reads` or `allow-edits`.
8. **R8:** Every harness must require user approval for any file writes when used with `permissionMode: 'allow-reads'`.
   - **Alternative:** If a harness is not configurable that way, it must immediately throw when invoked with this permission mode.
9. **R9:** Every harness must still require user approval for reading or writing files outside of the agent's `workDir` when used with `permissionMode: 'allow-reads' | 'allow-edits'`. `permissionMode: 'allow-all'` is the only mode that completely bypasses the `workDir` constraint.
   - **Alternative:** If a harness is not configurable that way, it must immediately throw when invoked with permission mode `allow-reads` or `allow-edits`.
