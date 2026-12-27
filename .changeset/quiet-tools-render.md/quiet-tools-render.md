---
'@ai-sdk/code-mode': patch
---

fix(code-mode): render tool input types before output types in the catalog

The code-mode tool catalog now renders every tool's input type before allocating the remaining catalog budget to output types, so a large `outputSchema` on an early tool can no longer push later tools' input types to `unknown`.
