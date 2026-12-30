---
'ai': patch
---

Reject `generateText` with the active abort reason instead of invoking finish callbacks when a tool cancels the terminal step. Also stop before `onStepStart` and the model request when `prepareStep` cancels the next step.