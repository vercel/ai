# @ai-sdk/mcp

## 1.0.110

### Patch Changes

- 3813d43: fix(mcp): include the canonical MCP resource in OAuth authorization, code exchange, and refresh requests when protected resource metadata is unavailable or custom resource validation returns undefined, preventing unbound authorization grants.

## 1.0.109

### Patch Changes

- 5bac13b: fix(mcp): bound automatic tool pagination

  `mcpClient.tools()` now rejects a repeated pagination cursor and stops after fetching 100 pages automatically, so a server that never terminates tool pagination can no longer keep the client requesting pages and retaining tool definitions indefinitely. Clients of such servers can paginate manually with `listTools({ params: { cursor } })` and `toolsFromDefinitions()`.

## 1.0.108

### Patch Changes

- 5718993: Reject pending HTTP MCP requests when their SSE response stream closes or disconnects before delivering the matching JSON-RPC response, preventing tool calls from hanging indefinitely.

## 1.0.107

### Patch Changes

- Updated dependencies [9e7f32b]
  - @ai-sdk/provider-utils@4.0.69

## 1.0.106

### Patch Changes

- Updated dependencies [ca77a27]
  - @ai-sdk/provider-utils@4.0.68

## 1.0.105

### Patch Changes

- Updated dependencies [d59eee0]
  - @ai-sdk/provider-utils@4.0.67

## 1.0.104

### Patch Changes

- 88bb257: Require a DNS-pinned fetch for untrusted MCP OAuth discovery and metadata-derived token/registration URLs on server runtimes without a protected default transport. Preserve developer-configured endpoints and allow explicitly supplied fetch implementations that provide equivalent connect-time validation. Browser workers without a DOM follow the same explicit custom-fetch requirement.
- Updated dependencies [88bb257]
  - @ai-sdk/provider-utils@4.0.66

## 1.0.103

### Patch Changes

- f194f1d: Prevent newly registered OAuth clients from supplying an authorization server binding for existing unbound refresh tokens. Clear unbound tokens before saving new registration information, and stop authorization if they remain in storage.

## 1.0.102

### Patch Changes

- 9b739b0: Reject HTTP transport redirects by default to prevent MCP servers from redirecting requests to unintended hosts or private networks. GET, POST, and DELETE requests now use `redirect: 'error'`; explicitly configured private endpoints remain supported. Redirect following remains available through `redirect: 'follow'` for trusted destinations.
- Updated dependencies [f0dee4b]
  - @ai-sdk/provider-utils@4.0.65

## 1.0.101

### Patch Changes

- Updated dependencies [d900e58]
- Updated dependencies [d900e58]
- Updated dependencies [d900e58]
  - @ai-sdk/provider-utils@4.0.64

## 1.0.100

### Patch Changes

- Updated dependencies [28252da]
  - @ai-sdk/provider-utils@4.0.63

## 1.0.99

### Patch Changes

- Updated dependencies [1183cc4]
- Updated dependencies [d726591]
  - @ai-sdk/provider-utils@4.0.62

## 1.0.98

### Patch Changes

- b7927f6: fix(mcp): bind OAuth client credentials to their authorization server, including when the selected server is approved by `validateAuthorizationServerURL`

## 1.0.97

### Patch Changes

- Updated dependencies [5aa3086]
  - @ai-sdk/provider-utils@4.0.61

## 1.0.96

### Patch Changes

- Updated dependencies [739e9f6]
  - @ai-sdk/provider@3.0.19
  - @ai-sdk/provider-utils@4.0.60

## 1.0.95

### Patch Changes

- Updated dependencies [d5e7d82]
  - @ai-sdk/provider-utils@4.0.59

## 1.0.94

### Patch Changes

- Updated dependencies [604b4d3]
  - @ai-sdk/provider-utils@4.0.58

## 1.0.93

### Patch Changes

- d07f0d5: fix(mcp): allow MCP tools to execute without options

## 1.0.92

### Patch Changes

- ff05827: fix(mcp): authorization server paths beginning with repeated slashes should not bypass authorization server validation

## 1.0.91

### Patch Changes

- 5267a7a: Preserve stored OAuth credentials when an authorization-code exchange returns `invalid_grant`, without retrying the rejected code.

  Add optional token context to `OAuthClientProvider.invalidateCredentials` so providers sharing storage can atomically delete only the rejected token generation and preserve tokens saved by a concurrent refresh.

## 1.0.90

### Patch Changes

- a9cea74: Keep default Node.js downloads protected by DNS validation and connection pinning when frameworks or instrumentation wrap global fetch before or after the SDK loads.
- a9cea74: fix(mcp): prevent SSRF in OAuth metadata discovery
- Updated dependencies [a9cea74]
- Updated dependencies [a9cea74]
- Updated dependencies [a9cea74]
  - @ai-sdk/provider-utils@4.0.57

## 1.0.89

### Patch Changes

- cdc5b56: Preserve prototype-named tools, providers, and provider metadata as own properties without changing lookup object prototypes. Prevent inherited names from resolving as registered providers or causing image metadata aggregation to fail.

## 1.0.88

### Patch Changes

- Updated dependencies [29dc427]
  - @ai-sdk/provider-utils@4.0.56

## 1.0.87

### Patch Changes

- Updated dependencies [3983fea]
  - @ai-sdk/provider@3.0.18
  - @ai-sdk/provider-utils@4.0.55

## 1.0.86

### Patch Changes

- 86fcba3: fix(mcp): preserve explicit stdio transport environment values

## 1.0.85

### Patch Changes

- 03c91a0: fix(mcp): preserve pre-registered OAuth clients after client authentication errors and require explicit provider provenance before replacing dynamically registered credentials
- f7f36d2: chore: enable dead code lint rules
- Updated dependencies [069a945]
- Updated dependencies [d1a36d2]
- Updated dependencies [f7f36d2]
  - @ai-sdk/provider-utils@4.0.54

## 1.0.84

### Patch Changes

- Updated dependencies [da2e17b]
  - @ai-sdk/provider@3.0.17
  - @ai-sdk/provider-utils@4.0.53

## 1.0.83

### Patch Changes

- Updated dependencies [82e18b0]
  - @ai-sdk/provider-utils@4.0.52

## 1.0.82

### Patch Changes

- 1620182: fix(mcp): avoid duplicate legacy SSE OAuth refreshes for stale 401 responses

## 1.0.81

### Patch Changes

- 5246507: fix(mcp): use the stored authorization server for OAuth callbacks when protected resource metadata rediscovery fails

## 1.0.80

### Patch Changes

- Updated dependencies [1a4dbb1]
  - @ai-sdk/provider@3.0.16
  - @ai-sdk/provider-utils@4.0.51

## 1.0.79

### Patch Changes

- 3d2db73: fix(mcp): accept trailing slashes on origin-only OAuth issuers

## 1.0.78

### Patch Changes

- 172d3c0: feat(mcp): surface server-provided tool annotations in tool metadata

## 1.0.77

### Patch Changes

- Updated dependencies [cc23556]
  - @ai-sdk/provider-utils@4.0.50

## 1.0.76

### Patch Changes

- Updated dependencies [9a521b9]
  - @ai-sdk/provider-utils@4.0.49

## 1.0.75

### Patch Changes

- 878bdb9: Apply MCP scope selection to dynamic client registration as well as authorization.
- 204ce6c: fix(mcp): reject private OAuth endpoints before sending credentials

## 1.0.74

### Patch Changes

- e7d359e: Fetch all paginated tool definitions when creating an MCP tool set.
- Updated dependencies [5642849]
  - @ai-sdk/provider-utils@4.0.48

## 1.0.73

### Patch Changes

- b8e4215: fix(mcp): support spawning command shims such as `npx` on Windows
- Updated dependencies [2d172fb]
  - @ai-sdk/provider-utils@4.0.47

## 1.0.72

### Patch Changes

- 0075ed5: fix(mcp): reject SSE requests when POST responses are unsuccessful

## 1.0.71

### Patch Changes

- b0e77c0: Select MCP OAuth authorization scopes from `WWW-Authenticate` challenges or Protected Resource Metadata.
- Updated dependencies [31205a4]
  - @ai-sdk/provider-utils@4.0.46

## 1.0.70

### Patch Changes

- Updated dependencies [b2a4d5a]
  - @ai-sdk/provider-utils@4.0.45

## 1.0.69

### Patch Changes

- Updated dependencies [2171d15]
  - @ai-sdk/provider@3.0.15
  - @ai-sdk/provider-utils@4.0.44

## 1.0.68

### Patch Changes

- Updated dependencies [dab0a08]
  - @ai-sdk/provider-utils@4.0.43

## 1.0.67

### Patch Changes

- Updated dependencies [ee2bf30]
  - @ai-sdk/provider-utils@4.0.42

## 1.0.66

### Patch Changes

- e8d2654: Honor MCP request deadlines and support bounding or aborting client initialization.

## 1.0.65

### Patch Changes

- Updated dependencies [9ecdefe]
  - @ai-sdk/provider-utils@4.0.41

## 1.0.64

### Patch Changes

- a3bc948: fix(mcp): accept OAuth metadata without code challenge methods

## 1.0.63

### Patch Changes

- Updated dependencies [19093fd]
  - @ai-sdk/provider-utils@4.0.40

## 1.0.62

### Patch Changes

- Updated dependencies [06fb54c]
  - @ai-sdk/provider-utils@4.0.39

## 1.0.61

### Patch Changes

- Updated dependencies [e1af05f]
  - @ai-sdk/provider@3.0.14
  - @ai-sdk/provider-utils@4.0.38

## 1.0.60

### Patch Changes

- 937d731: Reject in-flight MCP requests when their abort signal fires and remove the pending response handler.
- 2b6c67f: Prevent streamable HTTP MCP background SSE disconnects from surfacing as unhandled promise rejections.
- Updated dependencies [d559de9]
  - @ai-sdk/provider-utils@4.0.37

## 1.0.59

### Patch Changes

- Updated dependencies [0952964]
  - @ai-sdk/provider-utils@4.0.36

## 1.0.58

### Patch Changes

- f12f0d3: feat(mcp): expose a json-rpc message validator

## 1.0.57

### Patch Changes

- ea1e95b: feat(mcp): add maxRetries option for failed mcp tool calls
- Updated dependencies [ea1e95b]
  - @ai-sdk/provider-utils@4.0.35

## 1.0.56

### Patch Changes

- Updated dependencies [fa850e6]
  - @ai-sdk/provider@3.0.13
  - @ai-sdk/provider-utils@4.0.34

## 1.0.55

### Patch Changes

- 3d0bd52: feat(mcp): allow MCP client to use server completions
- Updated dependencies [b30e43a]
  - @ai-sdk/provider-utils@4.0.33

## 1.0.54

### Patch Changes

- Updated dependencies [f19334d]
  - @ai-sdk/provider@3.0.12
  - @ai-sdk/provider-utils@4.0.32

## 1.0.53

### Patch Changes

- 1b40ac7: Publish all packages under the `@ai-v6` dist tag.
- Updated dependencies [1b40ac7]
  - @ai-sdk/provider-utils@4.0.31
  - @ai-sdk/provider@3.0.11

## 1.0.52

### Patch Changes

- Updated dependencies [779f5cd]
  - @ai-sdk/provider-utils@4.0.30

## 1.0.51

### Patch Changes

- aa39fc8: fix (mcp): handle SSE messages without explicit event fields

## 1.0.50

### Patch Changes

- ac40275: fix(mcp): validate oauth metadata issuer during discovery

## 1.0.49

### Patch Changes

- 3e8d9ba: fix(mcp): lock first sse endpoint received via event
- 4fa7354: fix(mcp): prevent prototype-named tools from bypassing the `schemas` allowlist

  When using `client.tools({ schemas })` to expose only an explicitly allowed
  subset of an MCP server's tools, the allowlist check used the `in` operator,
  which also matches inherited `Object.prototype` properties. A server-advertised
  tool named `constructor`, `toString`, `__proto__`, etc. would pass the check
  even though the developer never defined it in `schemas`, and was then exposed to
  the model and executable. The check now uses `Object.hasOwn`, so only
  explicitly defined tools are returned.

- Updated dependencies [bfa5864]
- Updated dependencies [f42aa79]
  - @ai-sdk/provider-utils@4.0.29

## 1.0.48

### Patch Changes

- 26d93a4: fix(mcp): add optional hook to validate authorization servers
- 3c9ad04: fix(mcp): support official sdk protocol version negotiation
- Updated dependencies [942f2f8]
  - @ai-sdk/provider-utils@4.0.28

## 1.0.47

### Patch Changes

- bf1d6bd: fix(mcp): prevent mcp oauth credential exfiltration during rediscovery

## 1.0.46

### Patch Changes

- 1f817db: fix(mcp): await addClientAuthentication in token exchange and refresh

## 1.0.45

### Patch Changes

- ec5fceb: fix(mcp): respond to ping requests with an empty result per JSON-RPC spec (closes #6282)

## 1.0.44

### Patch Changes

- 77775a4: feat(mcp): expose `statusCode`, `url`, and `responseBody` on `MCPClientError` for HTTP transport failures

  `MCPClientError` now carries structured HTTP context when it originates from the
  streamable HTTP transport. This lets downstream consumers (e.g. agent frameworks
  that need to decide whether to fall back from streamable HTTP to legacy SSE
  transport per the MCP spec) branch on the actual response status without parsing
  the error message string.

  Fields are optional — they remain `undefined` for stdio transport errors and for
  non-response failures (network errors, aborts).

## 1.0.43

### Patch Changes

- e2b923f: fix(mcp): deduplicate auth refresh on http transport

## 1.0.42

### Patch Changes

- 725f2ed: feat(mcp): expose server instructions to be accessible through client
- 7281592: fix(mcp): use negotiated protocol version in transport request headers

## 1.0.41

### Patch Changes

- f591416: feat(ai): add toolMetadata for tool specific metdata
- Updated dependencies [f591416]
  - @ai-sdk/provider-utils@4.0.27

## 1.0.40

### Patch Changes

- 221a984: Add `resource_link` content type to `CallToolResultSchema` and `PromptMessageSchema` per MCP spec. Fixes hard rejection when MCP servers return `resource_link` content parts with zod ≥ 4.4.x.
- 0084974: feat(mcp): deprecate name and use clientName for MCPClient

## 1.0.39

### Patch Changes

- 7beadf0: feat(mcp): propagate the server name through dynamic tool parts
- Updated dependencies [7beadf0]
  - @ai-sdk/provider-utils@4.0.26

## 1.0.38

### Patch Changes

- a727da4: chore: ensure consistent import handling and avoid import duplicates or cycles
- 5fee301: fix(mcp): prevent prototype pollution by using secureJsonParse
- Updated dependencies [a727da4]
  - @ai-sdk/provider-utils@4.0.25
  - @ai-sdk/provider@3.0.10

## 1.0.37

### Patch Changes

- a7f3c72: trigger release for all packages after provenance setup
- Updated dependencies [a7f3c72]
  - @ai-sdk/provider@3.0.9
  - @ai-sdk/provider-utils@4.0.24

## 1.0.36

### Patch Changes

- 9a8d276: feat(mcp): surface 'serverInfo' exposed from the MCP server

## 1.0.35

### Patch Changes

- 941ebf2: fix(mcp): bypass outputSchema validation when tool returns isError

## 1.0.34

### Patch Changes

- 1141b93: feat(mcp): allow custom fetch for HTTP and SSE transports

## 1.0.33

### Patch Changes

- Updated dependencies [6247886]
  - @ai-sdk/provider-utils@4.0.23

## 1.0.32

### Patch Changes

- 47c6af0: fix(mcp): strip trailing slash from OAuth resource parameter

## 1.0.31

### Patch Changes

- Updated dependencies [0469aed]
  - @ai-sdk/provider-utils@4.0.22

## 1.0.30

### Patch Changes

- 055cd68: fix: publish v6 to latest npm dist tag
- Updated dependencies [055cd68]
  - @ai-sdk/provider-utils@4.0.21

## 1.0.29

### Patch Changes

- cc8b506: feat(mcp): add `redirect` option to `MCPTransportConfig` for controlling HTTP redirect behavior

## 1.0.28

### Patch Changes

- 0c86a13: fix(mcp): validate state param in oauth flow

## 1.0.27

### Patch Changes

- 1920b22: fix(mcp): add MCP protocol version 2025-11-25 to supported versions

## 1.0.26

### Patch Changes

- Updated dependencies [64ac0fd]
  - @ai-sdk/provider-utils@4.0.20

## 1.0.25

### Patch Changes

- Updated dependencies [ad4cfc2]
  - @ai-sdk/provider-utils@4.0.19

## 1.0.24

### Patch Changes

- Updated dependencies [824b295]
  - @ai-sdk/provider-utils@4.0.18

## 1.0.23

### Patch Changes

- Updated dependencies [08336f1]
  - @ai-sdk/provider-utils@4.0.17

## 1.0.22

### Patch Changes

- Updated dependencies [58bc42d]
  - @ai-sdk/provider-utils@4.0.16

## 1.0.21

### Patch Changes

- Updated dependencies [4024a3a]
  - @ai-sdk/provider-utils@4.0.15

## 1.0.20

### Patch Changes

- 60ee2df: feat(mcp): expose serializable data from the server tools

## 1.0.19

### Patch Changes

- Updated dependencies [7168375]
  - @ai-sdk/provider@3.0.8
  - @ai-sdk/provider-utils@4.0.14

## 1.0.18

### Patch Changes

- Updated dependencies [53f6731]
  - @ai-sdk/provider@3.0.7
  - @ai-sdk/provider-utils@4.0.13

## 1.0.17

### Patch Changes

- Updated dependencies [96936e5]
  - @ai-sdk/provider-utils@4.0.12

## 1.0.16

### Patch Changes

- 8d022fd: fix(mcp): support image returns in tool results

## 1.0.15

### Patch Changes

- Updated dependencies [2810850]
  - @ai-sdk/provider-utils@4.0.11
  - @ai-sdk/provider@3.0.6

## 1.0.14

### Patch Changes

- Updated dependencies [462ad00]
  - @ai-sdk/provider-utils@4.0.10

## 1.0.13

### Patch Changes

- 4de5a1d: chore: excluded tests from src folder in npm package
- Updated dependencies [4de5a1d]
  - @ai-sdk/provider@3.0.5
  - @ai-sdk/provider-utils@4.0.9

## 1.0.12

### Patch Changes

- 8dc54db: chore: add src folders to package bundle

## 1.0.11

### Patch Changes

- d80fc3b: feat(mcp): capture server title from top level

## 1.0.10

### Patch Changes

- Updated dependencies [5c090e7]
  - @ai-sdk/provider@3.0.4
  - @ai-sdk/provider-utils@4.0.8

## 1.0.9

### Patch Changes

- ec84ffd: fix(mcp): lenient JSON-RPC parsing for http transport

## 1.0.8

### Patch Changes

- Updated dependencies [46f46e4]
  - @ai-sdk/provider-utils@4.0.7

## 1.0.7

### Patch Changes

- Updated dependencies [1b11dcb]
  - @ai-sdk/provider-utils@4.0.6
  - @ai-sdk/provider@3.0.3

## 1.0.6

### Patch Changes

- Updated dependencies [34d1c8a]
  - @ai-sdk/provider-utils@4.0.5

## 1.0.5

### Patch Changes

- 9cc0f88: feat(mcp): add support for structuredContent / outputSchema for typed tool outputs

## 1.0.4

### Patch Changes

- Updated dependencies [d937c8f]
  - @ai-sdk/provider@3.0.2
  - @ai-sdk/provider-utils@4.0.4

## 1.0.3

### Patch Changes

- Updated dependencies [0b429d4]
  - @ai-sdk/provider-utils@4.0.3

## 1.0.2

### Patch Changes

- 863d34f: fix: trigger release to update `@latest`
- Updated dependencies [863d34f]
  - @ai-sdk/provider@3.0.1
  - @ai-sdk/provider-utils@4.0.2

## 1.0.1

### Patch Changes

- Updated dependencies [29264a3]
  - @ai-sdk/provider-utils@4.0.1

## 1.0.0

### Major Changes

- eca63f3: feat(ai): add OAuth for MCP clients + refactor to new package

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

### Patch Changes

- 90ede04: feat(mcp): make MCPClient stable
- 6f1577e: fix(mcp): pass json header for refreshAuth
- 17c04d4: feat(mcp): expose `_meta` field from MCP tool definitions
- 1cff766: feat(packages/mcp): add support for MCP server prompts exposed
- 3ed5519: chore: rename ToolCallOptions to ToolExecutionOptions
- ba2ca2d: feat(mcp): add the possibility to define client version in mcp client definition
- f702df2: feat(mcp): add client elicitation support
- 5939b92: feat(mcp): adding resources support to MCP client
- Updated dependencies
  - @ai-sdk/provider@3.0.0
  - @ai-sdk/provider-utils@4.0.0

## 1.0.0-beta.46

### Patch Changes

- Updated dependencies [475189e]
  - @ai-sdk/provider@3.0.0-beta.32
  - @ai-sdk/provider-utils@4.0.0-beta.59

## 1.0.0-beta.45

### Patch Changes

- Updated dependencies [2625a04]
  - @ai-sdk/provider@3.0.0-beta.31
  - @ai-sdk/provider-utils@4.0.0-beta.58

## 1.0.0-beta.44

### Patch Changes

- Updated dependencies [cbf52cd]
  - @ai-sdk/provider@3.0.0-beta.30
  - @ai-sdk/provider-utils@4.0.0-beta.57

## 1.0.0-beta.43

### Patch Changes

- Updated dependencies [9549c9e]
  - @ai-sdk/provider@3.0.0-beta.29
  - @ai-sdk/provider-utils@4.0.0-beta.56

## 1.0.0-beta.42

### Patch Changes

- Updated dependencies [50b70d6]
  - @ai-sdk/provider-utils@4.0.0-beta.55

## 1.0.0-beta.41

### Patch Changes

- Updated dependencies [9061dc0]
  - @ai-sdk/provider-utils@4.0.0-beta.54
  - @ai-sdk/provider@3.0.0-beta.28

## 1.0.0-beta.40

### Patch Changes

- 90ede04: feat(mcp): make MCPClient stable

## 1.0.0-beta.39

### Patch Changes

- Updated dependencies [366f50b]
  - @ai-sdk/provider@3.0.0-beta.27
  - @ai-sdk/provider-utils@4.0.0-beta.53

## 1.0.0-beta.38

### Patch Changes

- Updated dependencies [763d04a]
  - @ai-sdk/provider-utils@4.0.0-beta.52

## 1.0.0-beta.37

### Patch Changes

- Updated dependencies [c1efac4]
  - @ai-sdk/provider-utils@4.0.0-beta.51

## 1.0.0-beta.36

### Patch Changes

- Updated dependencies [32223c8]
  - @ai-sdk/provider-utils@4.0.0-beta.50

## 1.0.0-beta.35

### Patch Changes

- Updated dependencies [83e5744]
  - @ai-sdk/provider-utils@4.0.0-beta.49

## 1.0.0-beta.34

### Patch Changes

- Updated dependencies [960ec8f]
  - @ai-sdk/provider-utils@4.0.0-beta.48

## 1.0.0-beta.33

### Patch Changes

- Updated dependencies [e9e157f]
  - @ai-sdk/provider-utils@4.0.0-beta.47

## 1.0.0-beta.32

### Patch Changes

- Updated dependencies [81e29ab]
  - @ai-sdk/provider-utils@4.0.0-beta.46

## 1.0.0-beta.31

### Patch Changes

- Updated dependencies [3bd2689]
  - @ai-sdk/provider@3.0.0-beta.26
  - @ai-sdk/provider-utils@4.0.0-beta.45

## 1.0.0-beta.30

### Patch Changes

- 6f1577e: fix(mcp): pass json header for refreshAuth

## 1.0.0-beta.29

### Patch Changes

- Updated dependencies [53f3368]
  - @ai-sdk/provider@3.0.0-beta.25
  - @ai-sdk/provider-utils@4.0.0-beta.44

## 1.0.0-beta.28

### Patch Changes

- Updated dependencies [dce03c4]
  - @ai-sdk/provider-utils@4.0.0-beta.43
  - @ai-sdk/provider@3.0.0-beta.24

## 1.0.0-beta.27

### Patch Changes

- 3ed5519: chore: rename ToolCallOptions to ToolExecutionOptions
- Updated dependencies [3ed5519]
  - @ai-sdk/provider-utils@4.0.0-beta.42

## 1.0.0-beta.26

### Patch Changes

- 17c04d4: feat(mcp): expose `_meta` field from MCP tool definitions

## 1.0.0-beta.25

### Patch Changes

- Updated dependencies [1bd7d32]
  - @ai-sdk/provider-utils@4.0.0-beta.41
  - @ai-sdk/provider@3.0.0-beta.23

## 1.0.0-beta.24

### Patch Changes

- Updated dependencies [544d4e8]
  - @ai-sdk/provider-utils@4.0.0-beta.40
  - @ai-sdk/provider@3.0.0-beta.22

## 1.0.0-beta.23

### Patch Changes

- Updated dependencies [954c356]
  - @ai-sdk/provider-utils@4.0.0-beta.39
  - @ai-sdk/provider@3.0.0-beta.21

## 1.0.0-beta.22

### Patch Changes

- Updated dependencies [03849b0]
  - @ai-sdk/provider-utils@4.0.0-beta.38

## 1.0.0-beta.21

### Patch Changes

- Updated dependencies [457318b]
  - @ai-sdk/provider@3.0.0-beta.20
  - @ai-sdk/provider-utils@4.0.0-beta.37

## 1.0.0-beta.20

### Patch Changes

- Updated dependencies [8d9e8ad]
  - @ai-sdk/provider@3.0.0-beta.19
  - @ai-sdk/provider-utils@4.0.0-beta.36

## 1.0.0-beta.19

### Patch Changes

- Updated dependencies [10d819b]
  - @ai-sdk/provider@3.0.0-beta.18
  - @ai-sdk/provider-utils@4.0.0-beta.35

## 1.0.0-beta.18

### Patch Changes

- ba2ca2d: feat(mcp): add the possibility to define client version in mcp client definition

## 1.0.0-beta.17

### Patch Changes

- f702df2: feat(mcp): add client elicitation support

## 1.0.0-beta.16

### Patch Changes

- Updated dependencies [db913bd]
  - @ai-sdk/provider@3.0.0-beta.17
  - @ai-sdk/provider-utils@4.0.0-beta.34

## 1.0.0-beta.15

### Patch Changes

- Updated dependencies [b681d7d]
  - @ai-sdk/provider@3.0.0-beta.16
  - @ai-sdk/provider-utils@4.0.0-beta.33

## 1.0.0-beta.14

### Patch Changes

- Updated dependencies [32d8dbb]
  - @ai-sdk/provider-utils@4.0.0-beta.32

## 1.0.0-beta.13

### Patch Changes

- 1cff766: feat(packages/mcp): add support for MCP server prompts exposed

## 1.0.0-beta.12

### Patch Changes

- Updated dependencies [bb36798]
  - @ai-sdk/provider@3.0.0-beta.15
  - @ai-sdk/provider-utils@4.0.0-beta.31

## 1.0.0-beta.11

### Patch Changes

- Updated dependencies [4f16c37]
  - @ai-sdk/provider-utils@4.0.0-beta.30

## 1.0.0-beta.10

### Patch Changes

- Updated dependencies [af3780b]
  - @ai-sdk/provider@3.0.0-beta.14
  - @ai-sdk/provider-utils@4.0.0-beta.29

## 1.0.0-beta.9

### Patch Changes

- Updated dependencies [016b111]
  - @ai-sdk/provider-utils@4.0.0-beta.28

## 1.0.0-beta.8

### Patch Changes

- Updated dependencies [37c58a0]
  - @ai-sdk/provider@3.0.0-beta.13
  - @ai-sdk/provider-utils@4.0.0-beta.27

## 1.0.0-beta.7

### Patch Changes

- Updated dependencies [d1bdadb]
  - @ai-sdk/provider@3.0.0-beta.12
  - @ai-sdk/provider-utils@4.0.0-beta.26

## 1.0.0-beta.6

### Patch Changes

- Updated dependencies [4c44a5b]
  - @ai-sdk/provider@3.0.0-beta.11
  - @ai-sdk/provider-utils@4.0.0-beta.25

## 1.0.0-beta.5

### Patch Changes

- Updated dependencies [0c3b58b]
  - @ai-sdk/provider@3.0.0-beta.10
  - @ai-sdk/provider-utils@4.0.0-beta.24

## 1.0.0-beta.4

### Patch Changes

- Updated dependencies [a755db5]
  - @ai-sdk/provider@3.0.0-beta.9
  - @ai-sdk/provider-utils@4.0.0-beta.23

## 1.0.0-beta.3

### Patch Changes

- 5939b92: feat(mcp): adding resources support to MCP client

## 1.0.0-beta.2

### Patch Changes

- Updated dependencies [58920e0]
  - @ai-sdk/provider-utils@4.0.0-beta.22

## 1.0.0-beta.1

### Patch Changes

- Updated dependencies [293a6b7]
  - @ai-sdk/provider-utils@4.0.0-beta.21

## 1.0.0-beta.0

### Major Changes

- eca63f3: feat(ai): add OAuth for MCP clients + refactor to new package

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
