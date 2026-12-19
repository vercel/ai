#!/usr/bin/env node

/*
 * Exercises `/harness/<id>/mcp-context7` in `examples/harness-e2e-next`
 * through a headed agent-browser session. Verifies a Context7 library ID
 * lookup and documentation query complete cleanly and render as dynamic tools.
 *
 * Usage: `./tools/harness-e2e/test-mcp-context7.mts [--harness <id>]
 * [--record [path]]`. Must run outside of any sandbox. Calls the real Context7
 * HTTP server.
 */

import { setTimeout as sleep } from 'node:timers/promises';
import { parseHarnessArg } from './util/harness.mts';
import {
  KEEP_OPEN_AFTER_TURN_MS,
  PORT,
  TURN_END_TIMEOUT_MS,
  createE2ERunner,
  fail,
  isPortInUse,
  log,
  waitFor,
} from './util/runner.mts';

const normalPrompt =
  'Use only Context7 MCP tools. First resolve the React library ID. After receiving its result, query the React docs for useEffect cleanup. Summarize in two sentences and finish with MCP_OK.';

const runner = createE2ERunner({ name: 'harness-mcp-context7' });

async function verify(): Promise<void> {
  const selection = parseHarnessArg({ variant: 'mcp-context7' });
  if (await isPortInUse()) {
    fail(
      `Port ${PORT} is already in use. Stop the server listening there first.`,
    );
  }

  await runner.startDevServer();
  runner.openRoute({ routePath: selection.routePath });

  log(
    `Running Context7 lookup and documentation query on ${selection.harnessId}.`,
  );
  runner.sendPrompt(normalPrompt);

  const completed = await waitFor({
    description: 'the turn to finish with MCP_OK',
    timeoutMs: TURN_END_TIMEOUT_MS,
    check: () => {
      const state = runner.readChatState();
      if (state == null) return;
      if (state.chatErrorText != null) {
        fail(`Chat displayed an error: ${state.chatErrorText}`);
      }
      const last = state.messages.at(-1);
      return !state.inputDisabled &&
        !state.loadingSpinner &&
        last?.role === 'assistant' &&
        last.text.includes('MCP_OK')
        ? state
        : undefined;
    },
  });

  if (!completed.heading.includes('MCP (context7)')) {
    fail(`Unexpected page heading: ${completed.heading}`);
  }
  const assistant = completed.messages.at(-1);
  if (assistant == null) {
    fail('Missing assistant message.');
  }
  if (
    !/resolve[-_]library[-_]id/i.test(assistant.text) ||
    !/query[-_]docs/i.test(assistant.text)
  ) {
    fail(
      `Expected both Context7 MCP tool calls in rendered output, got: ${assistant.text}`,
    );
  }
  if (assistant.errorTexts.length > 0) {
    fail(
      `Expected no tool errors during MCP calls, got: ${assistant.errorTexts.join('; ')}`,
    );
  }
  log('Both Context7 MCP calls completed cleanly.');

  await sleep(KEEP_OPEN_AFTER_TURN_MS);
}

process.once('SIGINT', () => {
  void runner.cleanUp().finally(() => process.exit(130));
});

try {
  await verify();
  log('PASSED: mcp-context7 lookup and documentation query succeeded.');
} catch (error) {
  console.error(
    `[verify] FAILED: ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exitCode = 1;
} finally {
  await runner.cleanUp();
  log(`Dev server logs: ${runner.logDir}`);
}
