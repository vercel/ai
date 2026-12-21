---
'@ai-sdk/harness-pi': patch
---

fix(harness-pi): expand a leading `~` in `PI_CODING_AGENT_DIR` to the home directory when resolving Pi's `auth.json`

When `PI_CODING_AGENT_DIR` contains an unexpanded leading `~` (e.g. `~/.pi-work`), Pi expands it to the user's home directory, whereas `harness-pi` previously joined the raw string as a working-directory-relative path (`./~/.pi-work/auth.json`). As a result, `hostUserStore.read()` missed Pi's `auth.json` and `hostUserStore.write()` created a literal `./~` directory in `process.cwd()`.

`resolvePiAuthFilePath` now expands a leading `~`, `~/...`, and (on `win32`) `~\...` in `PI_CODING_AGENT_DIR` against `env.HOME` / `homedir()`, matching Pi's path normalization. Relative paths and named-user paths (`~other/...`) are left unexpanded.
