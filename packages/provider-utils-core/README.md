# AI SDK - Provider Implementation Utilities Core

Provides the zero-Zod base utilities, schema helpers, and shared types used by `@ai-sdk/core` and `@ai-sdk/provider-utils`. Applications rarely need to depend on this package directly.

> **Note**: `@ai-sdk/provider-utils` builds on this package and adds Zod adapters (`zodSchema()`) for `ai` and provider packages.

## Setup

```bash
npm i @ai-sdk/provider-utils-core
```

## Usage

```ts
import { jsonSchema, tool } from '@ai-sdk/provider-utils-core';

export const weatherTool = tool({
  description: 'Get the current weather for a city.',
  // Pass `{ validate }` as a second argument for runtime validation.
  inputSchema: jsonSchema<{ city: string }>({
    type: 'object',
    properties: { city: { type: 'string' } },
    required: ['city'],
  }),
  execute: async ({ city }) => ({ city, temperatureF: 72 }),
});
```

See the [Core Package documentation](https://ai-sdk.dev/docs/ai-sdk-core/core-package) for more information.
