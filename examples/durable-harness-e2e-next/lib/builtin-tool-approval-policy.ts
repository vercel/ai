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
    bashCommands: {
      status: 'user-approval',
      rules: [
        { prefix: ['ls'], status: 'approved' },
        { prefix: ['pwd'], status: 'approved' },
        { prefix: ['cat'], status: 'approved' },
        { prefix: ['head'], status: 'approved' },
        { prefix: ['tail'], status: 'approved' },
        { prefix: ['wc'], status: 'approved' },
        { prefix: ['find'], status: 'approved' },
        { prefix: ['rg'], status: 'approved' },
        { prefix: ['grep'], status: 'approved' },
        { prefix: ['which'], status: 'approved' },
        {
          prefix: ['git', ['status', 'diff', 'log', 'branch', 'show']],
          status: 'approved',
        },
      ],
    },
  },
};
