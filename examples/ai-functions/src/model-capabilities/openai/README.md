# OpenAI model capability audit

Checks every field of `openaiModelCatalog` (`packages/openai/src/openai-model-catalog.ts`) against the live OpenAI API, for every model ID in the catalog, through public AI SDK calls. Every case runs whatever the model's catalog value is (`true`, `false`, `'unknown'`, or a `{ condition }` cell). The audit never edits the catalog.

## Layout

- `capabilities.ts`: case types and the merged mapping.
- `capabilities/<operation>.ts`: one file per catalog section (`language`, `embedding`, `image`, `transcription`, `speech-translation`, `speech`, `realtime`). Each entry is `catalog field → named case → { expected, sources, run }`, and each `run` contains its complete SDK call plus its request and behavior checks.
- `observations.ts`: recording fetch and WebSocket, status classification.
- `report.ts`: `results.json` and `review.json` formatting.
- `audit.ts`: CLI and runner (models → capabilities → named cases).
- `audit.test.ts`: offline checks with mocked provider responses.

A model runs the fields of the catalog sections it has: `capabilities.<operation>.*` and `requestConfig.<operation>.*` run for models whose entry declares `capabilities.<operation>`. The runner throws, listing every field, when a catalog field has no mapping or a mapping has no catalog field.

## Setup

From the repository root, build the packages the audit imports. The runner refuses to start when the built catalog differs from the source:

```sh
pnpm install
pnpm turbo build --filter=ai --filter=@ai-sdk/openai
cd examples/ai-functions
```

Credentials and prerequisites (in `examples/ai-functions/.env` or the environment):

- `OPENAI_API_KEY`: required for a run, but not for previews. It is redacted from reports.
- `AUDIT_PCM_FILE`: raw 24 kHz, 16-bit, mono PCM of `data/galileo.mp3`, for streaming transcription and speech translation cases. Create it with `ffmpeg -i data/galileo.mp3 -f s16le -ac 1 -ar 24000 galileo-24k.pcm`. Without it those cases are `blocked`.
- `AUDIT_OPENAI_CONVERSATION_ID`: an existing OpenAI Conversation (created through the OpenAI API, outside the AI SDK) for `providerOptions.language.conversation`. Without it that case is `blocked`.

## Commands

```sh
# Run the full audit (the default; --run is an optional alias)
pnpm tsx src/model-capabilities/openai/audit.ts

# Offline previews: no provider requests
pnpm tsx src/model-capabilities/openai/audit.ts --list
pnpm tsx src/model-capabilities/openai/audit.ts --dry-run
pnpm tsx src/model-capabilities/openai/audit.ts --show-code --model gpt-4o --capability inputs.image

# Selection (each flag is repeatable)
pnpm tsx src/model-capabilities/openai/audit.ts --model gpt-5.4 --capability reasoning.efforts --case high
pnpm tsx src/model-capabilities/openai/audit.ts --capability providerOptions.language.serviceTier --out /tmp/openai-audit
```

`--capability` takes a full catalog path or a prefix after `capabilities.` or `capabilities.language.`. Each finished case prints `<model-id> | <capability-path> | <case-name>: <status>`.

## Fixtures

- `data/comic-cat.png` (512×512 PNG of a cat): image input and image edit cases.
- `data/galileo.mp3` (MP3 about the Galileo space probe): audio input and transcription cases. Its PCM conversion feeds the streaming cases.
- `data/sample.csv` (March revenue 15200): `passThroughUnsupportedFiles`.
- `data/sunlit_lounge.png` and `data/sunlit_lounge_mask.png` (1024×1024): masked image edit.
- `data/compaction-data.txt`: the documented `contextManagement` example corpus.

## Output

```
.model-capabilities-audit/      (ignored by Git)
  YYYY-MM-DDTHH:mm:ss/          (local time; --out replaces this folder)
    <model-id>/
      results.json              one entry per capability/case
      review.json               only cases that need attention
```

Both files are rewritten after every case. `results.json` holds `model`, `capability`, `case`, `status`, a `reason` when attention is needed, the initial `request` (JSON body, multipart fields, or WebSocket client events), the assembled `response`, and `followUps` only when a case sent more than one request. Base64 data, data URLs, uploaded files, audio frames, encrypted reasoning, and signatures are replaced by labels.

Statuses: `supported` (request and behavior checks passed), `accepted` (the setting reached the API and was accepted, but no behavior was checked), `sdk-interference` (an SDK warning, a changed or omitted setting, or an SDK refusal before sending), `inconclusive` (the expected behavior was not observed, or a transport or case error), `review-required` (the provider rejected the request; read its error), `blocked` (missing prerequisite, access, model availability, rate limit, or service failure), and `manual` (cannot be exercised honestly through the public SDK). Only `supported` is left out of `review.json`.

## Limitations

- Manual: WebRTC transports and connections need a browser peer connection, and continuous Live conversation needs live microphone audio.
- Acceptance only: many provider options (metadata, cache keys and TTLs, verbosity, truncation, reasoning effort and mode, speech instructions) have no machine-checkable effect.
- `requestConfig.image.responseFormat` is chosen by the SDK from the catalog, and no public option selects another format. The case records what was sent.
- The SDK applies catalog rules before sending (for example, it drops temperature for reasoning models or blocks streaming transcription). These show up as `sdk-interference`, not as provider results.
- Each case has a 300-second limit. Flex processing and 10-image requests can come close to it.
- Verification was offline only: mocked provider responses in `audit.test.ts` (`pnpm vitest run src/model-capabilities/openai`) and the preview flags.
