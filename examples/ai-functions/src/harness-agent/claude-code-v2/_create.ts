import {
  createClaudeCode as createClaudeCodeHarness,
  type ClaudeCodeSettings,
} from '@ai-sdk/harness-claude-code-v2';

export function createClaudeCode(
  settings: ClaudeCodeSettings = {},
): ReturnType<typeof createClaudeCodeHarness> {
  return createClaudeCodeHarness(settings);
}
