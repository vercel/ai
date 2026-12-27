# @ai-sdk/mcp

## 0.0.51

### Patch Changes

- Updated dependencies [0797bb1]
  - @ai-sdk/provider-utils@3.0.49

## 0.0.50

### Patch Changes

- a01237d: fix(mcp): include the canonical MCP resource in OAuth authorization, code exchange, and refresh requests when protected resource metadata is unavailable or custom resource validation returns undefined, preventing unbound authorization grants.

## 0.0.49

### Patch Changes

- 7c3bae0: fix(mcp): bound automatic tool pagination

  `mcpClient.tools()` now rejects a repeated pagination cursor and stops after fetching 100 pages automatically, so a server that never terminates tool pagination can no longer keep the client requesting pages and retaining tool definitions indefinitely.

## 0.0.48

### Patch Changes

- Updated dependencies [a503655]
  - @ai-sdk/provider-utils@3.0.48

## 0.0.47

### Patch Changes

- Updated dependencies [d4deb3b]
  - @ai-sdk/provider-utils@3.0.47

## 0.0.46

### Patch Changes

- 36a75ca: Prevent newly registered OAuth clients from supplying an authorization server binding for existing unbound refresh tokens. Clear unbound tokens before saving new registration information, and stop authorization if they remain in storage.

## 0.0.45

### Patch Changes

- c31e0a2: Require a DNS-pinned fetch for untrusted MCP OAuth discovery and metadata-derived token/registration URLs on server runtimes without a protected default transport. Preserve developer-configured endpoints and allow explicitly supplied fetch implementations that provide equivalent connect-time validation. Browser workers without a DOM follow the same explicit custom-fetch requirement.
- Updated dependencies [c31e0a2]
  - @ai-sdk/provider-utils@3.0.46

## 0.0.44

### Patch Changes

- 425116f: Reject HTTP transport redirects by default to prevent MCP servers from redirecting requests to unintended hosts or private networks. GET, POST, and DELETE requests now use `redirect: 'error'`; explicitly configured private endpoints remain supported. Redirect following remains available through `redirect: 'follow'` for trusted destinations.
- Updated dependencies [49c554d]
- Updated dependencies [b753c03]
  - @ai-sdk/provider-utils@3.0.45

## 0.0.43

### Patch Changes

- 0a069bd: Bind OAuth credentials and pending authorization flows to their authorization-server issuer and token endpoint. Validate discovery issuers, preserve bindings through refresh retries, and reject mismatched callbacks before code exchange. Pre-registered confidential clients must configure their issuer or a trusted stored binding; unbound legacy refresh tokens require fresh authorization.

  Persist the complete authorization-server binding before redirecting, using writable client information, the authorization-server storage hooks, or fully pinned read-only client configuration. Fixed client configuration must provide separate binding storage when it only specifies an issuer. Providers must explicitly identify dynamically registered client information with `isClientInformationDynamicallyRegistered` and support invalidation to recover automatically from unbound legacy registrations or expired client credentials; otherwise configure a trusted binding or reset the old registration manually. Issuer/endpoint changes throw before credential exchange and require the application to clear the old credentials before reauthorization.

  Reject migration of unbound legacy tokens or dynamic credentials when credential invalidation is unavailable, before saving a new binding. This prevents subsequent authorization attempts from combining stale tokens with a newly discovered server pin.

- Updated dependencies [0a069bd]
- Updated dependencies [0a069bd]
- Updated dependencies [0a069bd]
  - @ai-sdk/provider-utils@3.0.44

## 0.0.42

### Patch Changes

- Updated dependencies [a1a772f]
  - @ai-sdk/provider-utils@3.0.43

## 0.0.41

### Patch Changes

- Updated dependencies [d7b0ffa]
- Updated dependencies [4146790]
  - @ai-sdk/provider-utils@3.0.42

## 0.0.40

### Patch Changes

- c87913e: fix(mcp): allow MCP tools to execute without options

## 0.0.39

### Patch Changes

- 2b1c2df: fix(mcp): reject private OAuth endpoints before sending credentials
- 2b1c2df: Keep default Node.js downloads protected by DNS validation and connection pinning when frameworks or instrumentation wrap global fetch before or after the SDK loads.
- 2b1c2df: fix(mcp): prevent SSRF in OAuth metadata discovery
- Updated dependencies [2b1c2df]
- Updated dependencies [2b1c2df]
- Updated dependencies [2b1c2df]
  - @ai-sdk/provider-utils@3.0.41

## 0.0.38

### Patch Changes

- 58d303f: Preserve prototype-named tools, providers, and provider metadata as own properties without changing lookup object prototypes. Prevent inherited names from resolving as registered providers or causing image metadata aggregation to fail.

## 0.0.37

### Patch Changes

- Updated dependencies [14810cb]
  - @ai-sdk/provider-utils@3.0.40

## 0.0.36

### Patch Changes

- 98a5ad3: fix(mcp): preserve explicit stdio transport environment values

## 0.0.35

### Patch Changes

- bf29419: chore: enable dead code lint rules
- Updated dependencies [bf29419]
  - @ai-sdk/provider-utils@3.0.39

## 0.0.34

### Patch Changes

- Updated dependencies [594787e]
  - @ai-sdk/provider@2.0.5
  - @ai-sdk/provider-utils@3.0.38

## 0.0.33

### Patch Changes

- Updated dependencies [c2089a9]
- Updated dependencies [ab3990f]
  - @ai-sdk/provider@2.0.4
  - @ai-sdk/provider-utils@3.0.37

## 0.0.32

### Patch Changes

- Updated dependencies [26165ee]
  - @ai-sdk/provider-utils@3.0.36

## 0.0.31

### Patch Changes

- Updated dependencies [77d33c0]
  - @ai-sdk/provider-utils@3.0.35

## 0.0.30

### Patch Changes

- 9b56bd6: Fetch all paginated tool definitions when creating an MCP tool set.
- Updated dependencies [2fff9f1]
- Updated dependencies [f364ea0]
  - @ai-sdk/provider-utils@3.0.34

## 0.0.29

### Patch Changes

- 479a6ff: fix(mcp): support spawning command shims such as `npx` on Windows
- Updated dependencies [9e8e087]
  - @ai-sdk/provider-utils@3.0.33

## 0.0.28

### Patch Changes

- Updated dependencies [0e51b7b]
  - @ai-sdk/provider-utils@3.0.32

## 0.0.27

### Patch Changes

- Updated dependencies [7a6bdbc]
  - @ai-sdk/provider-utils@3.0.31

## 0.0.26

### Patch Changes

- 83b0f15: fix(mcp): accept OAuth metadata without code challenge methods

## 0.0.25

### Patch Changes

- Updated dependencies [2fd6076]
  - @ai-sdk/provider-utils@3.0.30

## 0.0.24

### Patch Changes

- Updated dependencies [c6e1d1a]
  - @ai-sdk/provider-utils@3.0.29

## 0.0.23

### Patch Changes

- 01a2b53: Prevent streamable HTTP MCP background SSE disconnects from surfacing as unhandled promise rejections.

## 0.0.22

### Patch Changes

- Updated dependencies [b85c4fb]
  - @ai-sdk/provider-utils@3.0.28

## 0.0.21

### Patch Changes

- Updated dependencies [9169261]
  - @ai-sdk/provider-utils@3.0.27

## 0.0.20

### Patch Changes

- 1673f7b: fix (mcp): handle SSE messages without explicit event fields

## 0.0.19

### Patch Changes

- d872a7a: fix(mcp): lock first sse endpoint received via event
- f4cd468: fix(mcp): prevent prototype-named tools from bypassing the `schemas` allowlist

  When using `client.tools({ schemas })` to expose only an explicitly allowed
  subset of an MCP server's tools, the allowlist check used the `in` operator,
  which also matches inherited `Object.prototype` properties. A server-advertised
  tool named `constructor`, `toString`, `__proto__`, etc. would pass the check
  even though the developer never defined it in `schemas`, and was then exposed to
  the model and executable. The check now uses `Object.hasOwn`, so only
  explicitly defined tools are returned.

- Updated dependencies [9f67efe]
- Updated dependencies [eea9166]
  - @ai-sdk/provider-utils@3.0.26

## 0.0.18

### Patch Changes

- 783fa6c: chore: ensure consistent import handling and avoid import duplicates or cycles
- c327fb9: fix(mcp): prevent prototype pollution by using secureJsonParse
- Updated dependencies [783fa6c]
  - @ai-sdk/provider-utils@3.0.25
  - @ai-sdk/provider@2.0.3

## 0.0.17

### Patch Changes

- 0a00b9b: trigger release for all packages after provenance setup
- Updated dependencies [0a00b9b]
  - @ai-sdk/provider@2.0.2
  - @ai-sdk/provider-utils@3.0.24

## 0.0.16

### Patch Changes

- Updated dependencies [a27a978]
  - @ai-sdk/provider-utils@3.0.23

## 0.0.15

### Patch Changes

- Updated dependencies [6a2f01b]
- Updated dependencies [17d64e3]
  - @ai-sdk/provider-utils@3.0.22

## 0.0.14

### Patch Changes

- Updated dependencies [20565b8]
  - @ai-sdk/provider-utils@3.0.21

## 0.0.13

### Patch Changes

- 526fe8d: fix: trigger new release for `@ai-v5` dist-tag
- Updated dependencies [526fe8d]
  - @ai-sdk/provider@2.0.1
  - @ai-sdk/provider-utils@3.0.20

## 0.0.12

### Patch Changes

- Updated dependencies [ef6d784]
  - @ai-sdk/provider-utils@3.0.19

## 0.0.11

### Patch Changes

- Updated dependencies [d1dbe5d]
  - @ai-sdk/provider-utils@3.0.18

## 0.0.10

### Patch Changes

- 638de7b: feat(mcp): add the possibility to define client version in mcp client definition

## 0.0.9

### Patch Changes

- 89b59d7: feat(mcp): add client elicitation support

## 0.0.8

### Patch Changes

- Updated dependencies [056c471]
  - @ai-sdk/provider-utils@3.0.17

## 0.0.7

### Patch Changes

- 51aa5de: backport: test server
- Updated dependencies [51aa5de]
  - @ai-sdk/provider-utils@3.0.16

## 0.0.6

### Patch Changes

- 1cba565: feat(packages/mcp): add support for MCP server prompts exposed

## 0.0.5

### Patch Changes

- Updated dependencies [f2da310]
  - @ai-sdk/provider-utils@3.0.15

## 0.0.4

### Patch Changes

- Updated dependencies [949718b]
  - @ai-sdk/provider-utils@3.0.14

## 0.0.3

### Patch Changes

- f796ddc: feat(mcp): adding resources support to MCP client

## 0.0.2

### Patch Changes

- Updated dependencies [1e05490]
  - @ai-sdk/provider-utils@3.0.13

## 0.0.1

### Patch Changes

- 22ab538: feat(ai): add OAuth for MCP clients + refactor to new package

  This change replaces

  ```ts
  import { experimental_createMCPClient } from "ai";
  import { Experimental_StdioMCPTransport } from "ai/mcp-stdio";
  ```

  with

  ```ts
  import { experimental_createMCPClient } from "@ai-sdk/mcp";
  import { Experimental_StdioMCPTransport } from "@ai-sdk/mcp/mcp-stdio";
  ```
