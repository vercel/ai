---
'@ai-sdk/otel': patch
---

fix(otel): record Anthropic compaction summaries as marked text parts

`@ai-sdk/anthropic` returns a context-compaction block as a text part with `providerMetadata: { anthropic: { type: 'compaction' } }`. The OpenTelemetry integration dropped that marker, so `gen_ai.output.messages` and `gen_ai.input.messages` recorded the summary as an ordinary assistant reply and trace consumers could not tell where the context window was replaced.

Text parts that carry the Anthropic compaction discriminator now keep their `{ type: 'text', content }` shape and gain `providerMetadata: { anthropic: { type: 'compaction' } }`. Only the discriminator is recorded; signatures, cache control, and other provider metadata remain excluded, and all other parts are unchanged.
