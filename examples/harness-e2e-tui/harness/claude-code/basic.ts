import { claudeCodeHarnessAgent } from '../../agents/claude-code/basic-agent';
import { runTUI } from '../../lib/run-tui';

await runTUI({
  agent: claudeCodeHarnessAgent,
  entrypointUrl: import.meta.url,
  ports: [4319],
  title: 'Claude Code — Basic',
});
