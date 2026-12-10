import { weatherApprovalClaudeCodeHarnessAgent } from '../../agents/claude-code/weather-approval-agent';
import { runTUI } from '../../lib/run-tui';

await runTUI({
  agent: weatherApprovalClaudeCodeHarnessAgent,
  entrypointUrl: import.meta.url,
  ports: [4319],
  title: 'Claude Code — Weather Approval',
});
