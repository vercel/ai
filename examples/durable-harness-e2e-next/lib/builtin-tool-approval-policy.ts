import type { BuiltinToolApprovalPolicy } from '@ai-sdk/harness/agent';

/**
 * Interactive built-in tool approval policy used by the
 * `builtin-tool-approval` scenario across all harnesses.
 */
export const builtinToolApprovalPolicy: BuiltinToolApprovalPolicy = {
  status: 'user-approval',
  overrides: {
    fileReads: {
      status: 'approved',
      rules: [{ path: '/**/.env*', status: 'user-approval' }],
    },
    fileEdits: {
      status: 'user-approval',
      rules: [
        { path: '$WORKDIR/**', status: 'approved' },
        { path: '/**/.env*', status: 'denied' },
      ],
    },
    /*
     * Only auto-approve shell commands that cannot read or write arbitrary file
     * contents. `fileReads` and `fileEdits` rules (such as `/**\/.env*`) only
     * apply to dedicated file tools, so file-reading commands and unrestricted
     * `git` flag prefixes (e.g. `git log -p`, `git log --output=...`) must
     * remain under `user-approval`.
     */
    bashCommands: {
      status: 'user-approval',
      rules: [
        { prefix: ['ls'], status: 'approved' },
        { exact: ['pwd'], status: 'approved' },
        { prefix: ['which'], status: 'approved' },
        { exact: ['git', 'status'], status: 'approved' },
      ],
    },
  },
};
