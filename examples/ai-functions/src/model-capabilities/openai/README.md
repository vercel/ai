# OpenAI model capability audit

Checks every field of `openaiModelCatalog` (`packages/openai/src/openai-model-catalog.ts`) against the live OpenAI API, for every model ID in the catalog, through public AI SDK calls. Every case runs whatever the model's catalog value is (`true`, `false`, `'unknown'`, or a `{ condition }` cell). The audit never edits the catalog.

## Layout

- `capabilities.ts`: case types and the merged mapping.
- `capabilities/<operation>.ts`: one file per catalog section (`language`, `embedding`, `image`, `transcription`, `speech-translation`, `speech`, `realtime`). Each entry is `catalog field → named case → { expected, sources, run }`, and each `run` contains its complete SDK call plus its request and behavior checks.
- `observations.ts`: recording fetch and status classification.
- `report.ts`: `results.json` and `review.json` formatting.
- `rate-limit.ts`: shared request pacing and HTTP 429 cooldowns.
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

# Increase spacing for an account with low rate limits (milliseconds)
pnpm tsx src/model-capabilities/openai/audit.ts --model gpt-5-pro --request-interval-ms 3000
```

`--capability` takes a full catalog path or a prefix after `capabilities.` or `capabilities.language.`. Each finished case prints `<model-id> | <capability-path> | <case-name>: <status>`.

HTTP requests start at least 1 second apart by default, including follow-ups and retries. HTTP 429 responses are retried up to 6 times before advancing, using `Retry-After` / `retry-after-ms`, OpenAI's "Please try again in …" message, or exponential backoff when no hint is present. Cooldowns include a small safety margin and jitter, are shared across cases, and print progress while waiting. Exhausted request/token reset headers on successful responses also delay the next request. All waiting remains within the case's 300-second limit.

Insufficient quota and requests that exceed the entire rate-limit allowance ("Request too large") are reported as `blocked` immediately; waiting cannot make those requests fit. Other exhausted rate limits are also `blocked`, including those wrapped in SDK retry errors. Every HTTP attempt remains in `results.json`; a recovered rate limit does not make a successful case inconclusive. Capability rejections such as unsupported reasoning efforts or endpoints still appear in the review.

## Fixtures

- `data/comic-cat.png` (512×512 PNG of a cat): image input and image edit cases.
- `data/galileo.mp3` (MP3 about the Galileo space probe): audio input and transcription cases.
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

Both files are rewritten after every case. `results.json` holds `model`, `capability`, `case`, `status`, a `reason` when attention is needed, the initial `request` (JSON body or multipart fields), the assembled `response`, and `followUps` only when a case sent more than one request. Base64 data, data URLs, uploaded files, encrypted reasoning, and signatures are replaced by labels.

Statuses: `supported` (request and behavior checks passed), `accepted` (the setting reached the API and was accepted, but no behavior was checked), `sdk-interference` (an SDK warning, a changed or omitted setting, or an SDK refusal before sending), `inconclusive` (the expected behavior was not observed, or a transport or case error), `review-required` (the provider rejected the request; read its error), `blocked` (missing prerequisite, access, model availability, rate limit, or service failure), and `manual` (cannot be exercised honestly through the public SDK). Only `supported` is left out of `review.json`.

## Limitations

- Manual: the audit makes HTTP requests only. Fields that need a WebSocket are manual entries: streaming transcription (`streaming`, `streamingDelay`), all `speechTranslation` fields, and all `realtime` fields.
- Acceptance only: many provider options (metadata, cache keys and TTLs, verbosity, truncation, reasoning effort and mode, speech instructions) have no machine-checkable effect.
- `requestConfig.image.responseFormat` is chosen by the SDK from the catalog, and no public option selects another format. The case records what was sent.
- The SDK applies catalog rules before sending (for example, it drops temperature for reasoning models). These show up as `sdk-interference`, not as provider results.
- Each case has a 300-second limit. Flex processing and 10-image requests can come close to it.
- Offline regression checks: mocked provider responses in `audit.test.ts` and `rate-limit.test.ts` (`pnpm vitest run src/model-capabilities/openai`), plus the preview flags.
