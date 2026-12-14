# xAI capability audit

An operator-run audit for the catalog in this checkout, not a claim of live
provider support. It maps **75 catalog fields** across language (Responses),
image, speech, transcription and realtime. All **20 catalog IDs** participate,
including the empty ID shared by the default speech and transcription operations.
Video factories exist but video IDs are not entries in `xaiModelCatalog`; embedding
is not declared either. Neither is silently added to the audit.

## Setup and commands

Use the repository's installed/built workspace packages and the Node/pnpm versions
required by the checkout. From `examples/ai-functions`:

```sh
# Offline previews: no credentials needed, no provider connections opened.
pnpm tsx src/model-capabilities/xai/audit.ts --list
pnpm tsx src/model-capabilities/xai/audit.ts --dry-run \
  --out src/model-capabilities/xai/.model-capabilities-audit/plan
pnpm tsx src/model-capabilities/xai/audit.ts --show-code \
  --case responses-native-json-schema

# LIVE: set XAI_API_KEY in .env or export it in your environment first.
pnpm tsx src/model-capabilities/xai/audit.ts
pnpm tsx src/model-capabilities/xai/audit.ts --model grok-4.7 \
  --capability capabilities.language.objectGeneration
pnpm tsx src/model-capabilities/xai/audit.ts --model '' \
  --capability providerOptions.speech.withTimestamps --out ./my-xai-run
```

Default execution is live; `--run` is an optional alias. Any preview flag prevents
live execution, even alongside `--run`. `--model`, `--capability` and `--case` are
repeatable; selectors are ORed within a category and ANDed between categories.
Capabilities accept exact paths or prefixes. Unknown and empty selections fail
before requests. The plan lists model IDs in catalog order and each named case's
applicable models, expected behavior and catalog cells.

**Cost:** the full audit currently schedules 123 named configurations and 788
model/case executions, plus SDK retries and prerequisite/follow-up requests.
It generates many images, exercises priority processing, runs a server-side code
tool, and creates image Files API output with a one-hour expiration. Use previews
and selectors first. Access failures and ZDR-related storage restrictions are
evidence to review, not proof of unsupported capabilities.

The audit loads `.env` from the working directory through `dotenv/config`, like
the other AI Functions examples. Existing environment variables take precedence.
Credentials are read by `createXai` normally from `XAI_API_KEY`, without a
pre-check. The recorder does not retain headers. STT uses the installed
header-capable `ws` transport; its query parameters are recorded without
authentication headers. Stream probes have a two-minute abort deadline and do
not print events/errors to the terminal.

## Organization and methodology

- `audit.ts`: source/built metadata comparison, two-way mapping validation,
  source-path validation, CLI, model → capability → case loop.
- `capabilities.ts`: literal language and realtime mapping, with the literal
  operation mappings in `capabilities-image.ts`, `capabilities-speech.ts` and
  `capabilities-transcription.ts`. Each executable case owns its entire public
  SDK call and explicit wire/behavior checks. There is no settings dispatcher.
- `observations.ts`: recording HTTP/WebSocket transport, readers and status rules.
- `audio-fixtures.ts`: fixture packet reading and PCM channel interleaving only.
- `report.ts`: redaction, text wrapping, timestamping and per-model reports.
- `audit.test.ts`: offline public-SDK tests with mocked responses and transports.

The package has no `internal` catalog export at this checkout. The runner imports
the source catalog dynamically and compares each operation and option support
cell with the built public `xaiModelCapabilities` projection before proceeding.
Request defaults are researched directly in source because the public projection
deliberately excludes them. Arrays and `{ condition }`/`{ description }` objects
are single cells; even present `undefined` cells receive probes.

Catalog support values never select cases. False, unknown, conditional, empty
effort lists and different supported-value lists are all exercised. Effort and
portable effort levels are independent named cases, as are sampling with default,
disabled and enabled reasoning. A deprecated ignored reasoning summary,
omitted `store: true`, unsupported image size/mask, speech instructions and the
non-MP3 bitrate combination are deliberate negative probes. They must not be
misreported as provider unsupported when the SDK warns, changes or omits them.
Audio URL input has a separate acceptance-only case with the public download
override: default URL support excludes audio and would download it into the
inline-byte converter's refusal. The override retains a commit-pinned fixture URL.

Native structured output checks `text.format.type = json_schema`, strict
encoding and schema-valid values. Tool calls check input schemas, execution
results and, for streams, tool-input events. Token probabilities are read through
the public `response.body` with `include.responseBody` explicitly enabled; text
success alone is not evidence. Tier checks require applied-tier metadata.
Image bytes are decoded with `sharp` for format/dimensions; documented square
resolution expectations use 1024, approximately 1408, and 2048 with rounding
tolerance. Visual editing quality is not inferred from a decodable image.

Backend attribution, sampling distributions, processing latency, pronunciation,
raw companding codecs, speaker-separation accuracy and similar effects are
`accepted` when only setting acceptance can be established. Diarization metadata
is retained, but a one-speaker recording cannot prove speaker separation.
Realtime conversation, transports and its two connection modes are explicit
manual cases: this runner supplies STT transport, not a realtime voice-session
client/audio-device lifecycle. A handshake or client-secret creation alone would
not verify those catalog claims.

## Fixtures

Existing fixtures are loaded relative to the audit, independently of the working
directory:

- `data/comic-cat.png` and `data/comic-cat-mask-1.png`: decoded PNGs with matching
  dimensions; visual input asks for the pictured cat. Editing asks for a red hat,
  but is acceptance-only because no visual evaluator is supplied.
- `data/galileo.mp3`: the repository's standard transcription fixture. MP3 header
  validation is offline; live checks require transcript/timing/language evidence,
  not an invented reference transcript.
- `data/galileo-opus.ogg`: Ogg page/lacing and Opus headers are validated and
  removed; raw packets are paced into streaming STT, never container byte chunks.
- Raw PCM checks synthesize the known phrase “The audit number is seven.” through
  xAI's public `generateSpeech`, then transcribe it with matching sample-rate
  settings. Stereo checks duplicate samples into two interleaved channels and
  remain acceptance-only; identical channels cannot establish separation.

No hand-written base64 media or runnable example imports are used. Binary/image
contents are omitted from reports with labels; generated outputs have short
decoded summaries rather than files on disk.

## Output and interpretation

Default output is local to this audit directory:

```text
.model-capabilities-audit/
  YYYY-MM-DDTHH:mm:ss/
    grok-4.7/
      results.json
      review.json
    _default/
      results.json
      review.json
```

Timestamps use local time without milliseconds or `Z`. A same-second default
directory collision fails rather than merging runs. `--out` replaces the run
directory, not the model folders. Other unsafe model-ID characters become `_`;
the empty ID needs the explicit `_default` folder so it cannot collapse into the
run root. Reports always retain its original `model: ""`.

Both model reports are rewritten after every completed case. Live terminal output
is exactly one progress line per finished case. `results.json` contains the initial
request body and assembled output/summary; retries, downloads and additional turns
appear only in `followUps`. WebSocket requests have no JSON body, so STT records
their query parameter object. Uploaded files, large fixtures, opaque signatures
and credentials are redacted/labelled; debug metadata is excluded. Long response
text is represented as short line arrays; long reasons remain strings. No report
contains transport headers, token usage, stack traces or raw stream event dumps.

Statuses: `supported` requires request and effect evidence; `accepted` means
parameter acceptance only; `sdk-interference` means warnings/refusal/changed
encoding; `inconclusive` means missing behavior or transport/case failure;
`review-required` retains provider rejection errors; `blocked` covers access,
availability, rate/quota/service and credential failures; `manual` states a
runner limitation. Provider errors are classified conservatively for human review,
not automatically promoted to `unsupported` from generic “unsupported parameter”
messages. `unsupported` is a preserved report status but not guessed by probes.
`review.json` includes every status except `supported` and `unsupported`.

## Offline verification

From `examples/ai-functions`:

```sh
pnpm type-check
pnpm tsx --test src/model-capabilities/xai/audit.test.ts
```

From the repository root:

```sh
pnpm exec oxlint examples/ai-functions/src/model-capabilities/xai
pnpm exec oxfmt --check examples/ai-functions/src/model-capabilities/xai/*.ts \
  examples/ai-functions/src/model-capabilities/xai/README.md
```

Tests use an HTTP network barrier, explicit mocked `fetch`, mocked WebSocket
events, and existing media bytes. They verify representative native schema,
tool, SSE streaming, STT multipart/WebSocket, speech timestamp and image encoding
paths, negative SDK transformations, complete scheduling, source existence,
error/status preservation, preview safety, report redaction and folder isolation.
Temporary test/plan outputs remain under the ignored audit output directory.
These checks validate the audit against the installed SDK; they do **not** verify
live model availability, account access, real audio semantics or provider support.
No credentialed audit execution is part of offline validation.
