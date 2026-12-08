---
'@ai-sdk/cohere': patch
---

feat(cohere): update chat model IDs

Added the chat model IDs `command-a-plus-05-2026`, `command-a-translate-08-2025`, `command-r7b-arabic-02-2025`, `command-r-plus-08-2024`, `north-mini-code-1.0`, `north-small-translate-1.0`, `c4ai-aya-expanse-32b`, `c4ai-aya-vision-32b`, `tiny-aya-global`, `tiny-aya-earth`, `tiny-aya-fire`, and `tiny-aya-water`.

Removed the model IDs that Cohere no longer serves: `command`, `command-light`, `command-light-nightly`, `command-r`, `command-r-03-2024`, `command-r-plus`, and `command-r-plus-04-2024`. They can still be passed as strings, but the Cohere API rejects them.

Corrected the declared capabilities of `command-a-vision-07-2025` (no tool calls) and `command-nightly` (object generation and tool calls).
