# AI SDK - Meta Provider

The **[Meta provider](https://ai-sdk.dev/providers/ai-sdk-providers/meta)** for the [AI SDK](https://ai-sdk.dev/docs)
contains language model support for the Meta Model API Responses API, image model support for the Meta Model API images API, and video model support for the Meta Model API videos API.

> **Deploying to Vercel?** With Vercel's AI Gateway you can access Meta (and hundreds of models from other providers) — no additional packages, API keys, or extra cost. [Get started with AI Gateway](https://vercel.com/ai-gateway).

## Setup

```bash
npm i ai @ai-sdk/meta
```

## Skill for Coding Agents

If you use coding agents such as Claude Code or Cursor, we highly recommend adding the AI SDK skill to your repository:

```shell
npx skills add vercel/ai
```

## Usage

```ts
import { meta } from '@ai-sdk/meta';
import { generateText } from 'ai';

const { text } = await generateText({
  model: meta('muse-spark-1.3'),
  prompt: 'Write a vegetarian lasagna recipe for 4 people.',
});
```

See the [Meta provider documentation](https://ai-sdk.dev/providers/ai-sdk-providers/meta) for more information.
