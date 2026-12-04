# Google model capability audit

This audit targets the exported catalog at revision
`2052b77ab22e6a6f86389752557e260db939d152`. It has 43 field mappings
across `capabilities.language`, `providerOptions.language`, and
`requestConfig.language`. The catalog exports 21 documented language models.
Other IDs in the source's suggested-type registry (embeddings, images, speech,
Interactions-only models, etc.) are **not catalog entries** at this revision;
the audit does not invent operation sections for them.

The internal package entry point exports `getGoogleLanguageModelEntry`, not the
catalog itself. Startup dynamically imports the source's `googleModelCatalog`,
compares every entry with the installed package resolver, checks mapping
completeness in both directions, and verifies every case's source paths exist.
Arrays, `undefined` cells, and condition/description objects are single cells.
No capability value filters a case: false, unknown, and conditional cells run too.

## Setup and commands

Use the already-built workspace and its installed dependencies. Commands below
run from `examples/ai-functions`. The normal `createGoogle` factory reads
`GOOGLE_GENERATIVE_AI_API_KEY`; `dotenv/config` also loads the usual local `.env`.
Credentials are never pre-checked, printed, or included in request recordings.

```sh
# Offline previews: never send provider requests.
pnpm tsx src/model-capabilities/google/audit.ts --list
pnpm tsx src/model-capabilities/google/audit.ts --dry-run \
  --out src/model-capabilities/google/.model-capabilities-audit/preview
pnpm tsx src/model-capabilities/google/audit.ts --show-code \
  --capability capabilities.language.objectGeneration

# Live, billable execution: run only in an authorized credentialed environment.
pnpm tsx src/model-capabilities/google/audit.ts
pnpm tsx src/model-capabilities/google/audit.ts --run \
  --model gemini-4-hydrogen \
  --capability capabilities.language.objectGeneration \
  --case generate-native-json
```

`--model`, `--capability` (full field path), and `--case` (named case) accept
repeatable exact-match selections. Different selectors intersect; repeated values
within a selector are alternatives. `--out <directory>` chooses a run directory.
The default is live execution; `--run` is just an optional alias.
`--list`, `--dry-run`, and `--show-code` always take precedence over live execution,
even with `--run`. Dry-run with `--out` writes only `plan.json`, whose `expected`
includes the check description and the advisory catalog cell for each model.
`null` in that preview means the catalog cell was `undefined`.

Full execution intentionally includes many incompatible combinations and can
make well over a thousand billable calls, including additional turns and SDK
default retries. Use selections first. No blanket retry or token limit overrides
are applied. Only the continuation-token case sets output limits, specifically
to obtain and resume a truncated response.

### Optional case prerequisites

- `GOOGLE_AUDIT_FILE_SEARCH_STORE`: an existing populated
  `fileSearchStores/...` resource the selected model can access.
- `GOOGLE_AUDIT_CACHED_CONTENT`: an existing compatible `cachedContents/...`
  resource. Caches are model-specific: select that model when supplying a cache.

Missing resources produce `blocked` observations, not skips or invented resource
IDs. Creating caches and File Search stores is outside the public language-model
API. No resources are provisioned by the audit.

## Evidence and limitations

`capabilities.ts` is the literal field → named case → `{ expected, sources, run }`
mapping. Every live case owns its full public SDK call, settings, wire checks,
behavior checks, and recording. Sampling with default, zero-budget, and
nonzero-budget reasoning is tested independently. Explicit thinking levels
minimal/low/medium/high/xhigh run independently of each model's declared list.
Minimum and maximum budgets use that model's numeric catalog cells.

Google-specific probes include native JSON versus the synthetic JSON response
tool, generated and streamed structured output, native Search/URL context/code
execution/File Search, mixed tools, image and CSV function responses, real
thought-signature replay, generated image geometry, Gemini service tiers, and
real continuation tokens. Native JSON must actually use `responseJsonSchema`;
JSON text alone does not qualify. Parameter-only evidence (sampling, safety
thresholds, cache selection, media resolution, tiers, etc.) is `accepted`, not
`supported`. Reasoning visibility does not establish the exact amount of
reasoning performed.

At this revision, core's required-tool enforcement can reject a synthetic JSON
tool response after the provider adapter converts it into text. The forced
synthetic-tool case records that as `sdk-interference`, retaining the wire
encoding and provider output; it does not pretend the provider rejected JSON.
The mocked checks explicitly reproduce this SDK limitation.

Six manual cases cover the absent public logprobs surface; Vertex-only billing
labels, argument streaming, and the two routing headers; and the
`reasoningMaxOutputTokens` SDK guidance field. This is an `@ai-sdk/google` audit,
not a substitute Vertex audit. Image configuration probes use the Gemini API's
aspect ratio and image size options, not Vertex-only people/output-format options.

The recorder keeps JSON request bodies, assembled output, tool calls and local
tool results, and separate follow-up requests (including default retries and
automatic continuation). Stream bytes pass through unchanged while SSE content
is assembled per HTTP request. Warnings and explicit changed/omitted settings
are `sdk-interference`; missing behavior or transport/case errors are
`inconclusive`. Access/model/quota/rate/service failures are `blocked`. Other
provider rejections are `review-required` with their error retained. The audit
does not infer `unsupported` from rejection wording: that reserved status requires
an unambiguous, model-and-capability-specific provider determination, not a
generic invalid-argument error. Every non-supported/non-unsupported status is
included in the review report.

Fixtures are reused, never hand-encoded:

- `data/comic-cat.png`: PNG cat illustration; checked against a cat-identification
  prompt. Offline verification fully decodes the PNG with `sharp`.
- `data/galileo.mp3`: ID3-tagged Galileo/Jupiter narration. The transcript is
  corroborated by `packages/mistral/src/__fixtures__/mistral-transcription.json`.
  Offline verification checks its ID3 signature and nontrivial size, not an
  auditory decode or live transcription.
- `data/sample.csv`: January revenue is `12500`, checked from the actual fixture;
  this tests file function responses independently of image responses.

The HTTPS image case pins the same cat fixture to the requested commit. It checks
that the SDK sends `fileData.fileUri` instead of downloading/substituting inline
bytes. Access to that public URL at execution time remains a live prerequisite.

## Reports

Default output is local to this audit directory:

```text
.model-capabilities-audit/
  YYYY-MM-DDTHH:mm:ss/
    <sanitized-model-id>/
      results.json
      review.json
```

Timestamps are local time with no milliseconds or suffix. Model folders replace
each character outside `[A-Za-z0-9._-]` with `_`; reports retain the original ID.
Each model's two files are rewritten after every finished case. The terminal
prints exactly one short line per finished case. Reports omit headers, request
IDs, token usage, SDK internals, signatures, and binary contents. Large fixtures
have explicit omission labels; long strings are wrapped into arrays of short
lines. Keep output private: prompts, provider error details, model output, and
operator-owned resource names can still contain sensitive application data.

## Offline verification

```sh
# From examples/ai-functions:
pnpm tsx --test src/model-capabilities/google/audit.test.ts
pnpm type-check

# From the repository root:
pnpm exec oxlint examples/ai-functions/src/model-capabilities/google/*.ts
pnpm exec oxfmt --check examples/ai-functions/src/model-capabilities/google
```

The test uses a placeholder key and mocked provider fetches; an unexpected global
fetch throws. It covers completeness, scheduling, representative native/tool
encodings, stream assembly, fixture validation, real-signature replay across
mocked turns, status decisions, redaction, and model-folder/report separation.
Previews check startup and source availability but do not establish provider
support. No live provider calls were made while developing this audit; only a
later credentialed run can establish actual model availability and behavior.
