---
'@ai-sdk/openai': patch
---

fix(openai): leave prompt cache breakpoints out of requests to models that do not support them. OpenAI rejects `prompt_cache_breakpoint` on models before GPT-5.6, so a prompt with a `promptCacheBreakpoint` failed with a 400 error on those models. The breakpoints are now removed and a warning is returned. Model IDs that are not recognized as OpenAI models, such as custom deployment names, are not affected.
