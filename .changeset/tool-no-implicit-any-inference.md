---
'@ai-sdk/provider-utils': patch
---

fix(provider-utils): infer `tool()` execute parameter types when `noImplicitAny` is disabled

If you pass two explicit type arguments to `tool()` for a context type in one of these edge cases, pass all three type arguments instead:

- Input-only tool without `contextSchema`: change `tool<Input, Context>` to `tool<Input, never, Context>`.
- Executable tool with `inputSchema: FlexibleSchema<never>` (for example `z.never()`) and without `outputSchema`: change `tool<Output, Context>` to `tool<never, Output, Context>`.
