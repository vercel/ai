---
'@ai-sdk/react': patch
'@ai-sdk/vue': patch
'@ai-sdk/svelte': patch
'@ai-sdk/angular': patch
---

Parse the final streamed JSON strictly before calling `onFinish`, so incomplete responses report an error instead of returning a repaired partial object.
