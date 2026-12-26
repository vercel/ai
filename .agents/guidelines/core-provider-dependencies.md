---
fileMatcher:
  - 'packages/*/package.json'
---

# Core and provider dependencies

## CPD-1: Keep Core and model providers independent

- **Severity**: blocker
- **Sources**: [Provider abstraction](../../architecture/provider-abstraction.md), [integration tests](../../tools/integration-tests)

Keep dependencies between `ai` and model providers out of both packages, including development dependencies. Core depends on `@ai-sdk/gateway` at runtime to resolve model IDs, which is the only exception.

Use the provider specification for unit tests. Put tests that need both packages in `tools/integration-tests` and import their public APIs. Turborepo follows workspace development dependencies when building packages, so adding one for a test also invalidates unrelated builds and tests.
