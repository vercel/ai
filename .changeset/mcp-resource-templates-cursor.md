---
'@ai-sdk/mcp': patch
---

fix(mcp): accept `params` (including `cursor`) in `listResourceTemplates` so callers can page through `resources/templates/list` like `listResources` and `listPrompts`
