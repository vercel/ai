---
'@ai-sdk/alibaba': patch
---

fix(alibaba): send the top-level `reasoning` option as `reasoning_effort`

The top-level `reasoning` option is now sent as `reasoning_effort` instead of `enable_thinking` and `thinking_budget`, so it works on newer models such as `qwen4-max`, Qwen 3.8, and the DeepSeek, Kimi, and GLM models on Model Studio. Some of these ignore `thinking_budget` or reject it. Models with known effort levels map an unsupported value to the nearest accepted one with a warning. Older Qwen models that ignore `reasoning_effort` (such as `qwen-plus`, `qwen-flash`, `qwen3-*`, and `qwq-*`) still receive a thinking budget.
