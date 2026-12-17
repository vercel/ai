---
'ai': patch
---

fix(ai): avoid re-entrant `pipeTo` abort during early `fullStream` cancellation on Node.js 26.15.1+
