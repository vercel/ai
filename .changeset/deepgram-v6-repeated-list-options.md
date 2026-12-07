---
'@ai-sdk/deepgram': patch
---

fix(deepgram): send each `redact` entry as its own query parameter

A `redact` list such as `['pci', 'ssn']` was sent comma-joined (`redact=pci%2Cssn`), which Deepgram rejects with `Invalid 'redact' value of 'pci,ssn'.`. Each entry is now sent as its own parameter (`redact=pci&redact=ssn`), as Deepgram's pre-recorded API expects. A single string is sent as before, and an empty list now sends no `redact` parameter instead of an empty one.
