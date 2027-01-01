---
'@ai-sdk/react': patch
'@ai-sdk/vue': patch
'@ai-sdk/svelte': patch
'@ai-sdk/angular': patch
---

fix(ui): report an error in `useObject` / `StructuredObject` `onFinish` when the stream ends before the JSON object is complete, instead of passing the repaired partial object as the final result
