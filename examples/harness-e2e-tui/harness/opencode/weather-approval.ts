import { weatherApprovalOpenCodeHarnessAgent } from '../../agents/opencode/weather-approval-agent';
import { runTUI } from '../../lib/run-tui';

await runTUI({
  agent: weatherApprovalOpenCodeHarnessAgent,
  entrypointUrl: import.meta.url,
  ports: [4319],
  title: 'OpenCode — Weather Approval',
});
