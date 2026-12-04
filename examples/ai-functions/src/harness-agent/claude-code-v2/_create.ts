import {
  createClaudeCode as createClaudeCodeHarness,
  type ClaudeCodeSettings,
} from '@ai-sdk/harness-claude-code-v2';

export function createClaudeCode(
  settings: ClaudeCodeSettings = {},
): ReturnType<typeof createClaudeCodeHarness> {
  const forceAuth = process.env.HARNESS_FORCE_AUTH;

  if (forceAuth == null) {
    return createClaudeCodeHarness(settings);
  }

  return createClaudeCodeHarness({
    ...settings,
    auth: forceAuth === 'ai-gateway' ? 'ai-gateway' : 'anthropic',
  });
}
