# AI SDK - Core

The **core execution package** for the [AI SDK](https://ai-sdk.dev/docs) provides the AI SDK v7 core engine without `zod`, `@ai-sdk/gateway`, UI helpers, or realtime APIs. Pass a model instance directly (or set `globalThis.AI_SDK_DEFAULT_PROVIDER`) and define schemas with `jsonSchema()` or a Standard Schema library that supports JSON Schema conversion.

> **Note**: Use [`ai`](https://www.npmjs.com/package/ai) if you want Vercel AI Gateway string-model defaults, `zodSchema()`, UI helpers, or realtime APIs.

## Setup

```bash
npm i @ai-sdk/core
```

## Usage

```ts
import { generateText, isStepCount, jsonSchema, tool } from '@ai-sdk/core';
import type { LanguageModel } from '@ai-sdk/core';

export async function askWeather(model: Exclude<LanguageModel, string>) {
  const { text } = await generateText({
    model,
    tools: {
      weather: tool({
        description: 'Get the current weather for a city.',
        // Without `validate`, `jsonSchema()` only describes the schema for the model.
        inputSchema: jsonSchema<{ city: string }>(
          {
            type: 'object',
            properties: { city: { type: 'string' } },
            required: ['city'],
          },
          {
            validate: value =>
              typeof value === 'object' &&
              value !== null &&
              'city' in value &&
              typeof value.city === 'string'
                ? { success: true, value: { city: value.city } }
                : { success: false, error: new Error('city must be a string') },
          },
        ),
        execute: async ({ city }) => ({ city, temperatureF: 72 }),
      }),
    },
    stopWhen: isStepCount(2),
    prompt: 'What is the weather in San Francisco?',
  });

  return text;
}
```

See the [Core Package documentation](https://ai-sdk.dev/docs/ai-sdk-core/core-package) for more information.
