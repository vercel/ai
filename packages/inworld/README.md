# AI SDK - Inworld Provider

The **[Inworld provider](https://ai-sdk.dev/providers/ai-sdk-providers/inworld)** for the [AI SDK](https://ai-sdk.dev/docs)
contains text-to-speech (`inworld-tts-2`, `inworld-tts-2-flash`) and speech-to-text (`inworld/inworld-stt-1`) model support.

## Setup

```bash
npm i ai @ai-sdk/inworld
```

## Skill for Coding Agents

If you use coding agents such as Claude Code or Cursor, we highly recommend adding the AI SDK skill to your repository:

```shell
npx skills add vercel/ai
```

## Usage

```ts
import { inworld } from '@ai-sdk/inworld';
import { experimental_generateSpeech as generateSpeech } from 'ai';

const { audio } = await generateSpeech({
  model: inworld.speech('inworld-tts-2'),
  text: 'Hello from Inworld!',
  voice: 'Ashley',
});
```

See the [Inworld Provider documentation](https://ai-sdk.dev/providers/ai-sdk-providers/inworld) for more information.
