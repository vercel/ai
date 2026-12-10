---
'@ai-sdk/harness': patch
---

fix(harness): match HarnessV2 file approval rules against every path character

The built-in file approval policy compiled its recursive glob rules to
expressions that skipped line terminators, so a file or directory name
containing a line break did not match a restrictive `$WORKDIR/protected/**` or
`$HOME/.ssh/**` rule and the tool ran under the category default instead of the
rule's status. Single-segment `*` and `?` already excluded only `/`.

The policy also inserted the session's work directory and home directory into a
rule pattern as glob syntax, so a work directory such as `/workspace/[app]`
turned its own directory name into a character class and the restrictive rule no
longer covered the files inside it, while `*` and `?` in a root made the same
rule match unrelated directories.

Recursive rules now match every character a POSIX file name may contain, the
`$WORKDIR` and `$HOME` roots are matched as literal directories, and the glob
compiler understands `\` escapes for literal metacharacters. Rule syntax and the
settings types are unchanged.
