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
     * Only auto-approve shell commands that cannot read arbitrary file contents.
     * `fileReads` rules (such as `/**\/.env*`) only apply to dedicated file
     * tools, so file-reading commands like `cat`, `head`, `tail`, `grep`, `rg`,
     * and `git diff` must remain under `user-approval`.
     */
    bashCommands: {
      status: 'user-approval',
      rules: [
        { prefix: ['ls'], status: 'approved' },
        { prefix: ['pwd'], status: 'approved' },
        { prefix: ['which'], status: 'approved' },
        {
          prefix: ['git', ['status', 'log', 'branch']],
          status: 'approved',
        },
      ],
    },
  },
};
