---
'@ai-sdk/harness-ai-sdk': patch
---

fix(harness-ai-sdk): reject home-relative paths in `readFile` and `writeFile`

The built-in `readFile` and `writeFile` tools forwarded a model-supplied `~` or
`~/...` path to the scoped sandbox session unchanged, which resolves it against
the session work directory, while the HarnessV2 approval engine expands the same
path against the sandbox `$HOME`. A path such as `~/../protected.txt` was
therefore authorized as `$HOME/../protected.txt` but read or overwrote
`$WORKDIR/protected.txt`, bypassing `fileReads` and `fileEdits` path rules. Both
tools now reject home-relative paths before the sandbox runs and report the
unsupported path form to the model; workspace-relative and absolute paths are
unchanged.
