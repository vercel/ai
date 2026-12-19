#!/usr/bin/env node

/*
 * Exercises `/harness/<id>/ai-sdk-coding` in `examples/harness-e2e-next`
 * through a headed agent-browser session. Sends the coding prompt asking the
 * agent to add `gemini-5-neon` using the `update-provider-models` skill and
 * verifies the turn finishes cleanly without errors.
 *
 * Usage: `./tools/harness-e2e/test-coding.mts [--harness <id>]
 * [--record [path]]`. Must run outside of any sandbox.
 */

import { setTimeout as sleep } from 'node:timers/promises';
import { parseHarnessArg } from './util/harness.mts';
import {
  KEEP_OPEN_AFTER_TURN_MS,
  PORT,
  createE2ERunner,
  fail,
  isPortInUse,
  log,
  waitFor,
} from './util/runner.mts';

const prompt =
  'Using the `update-provider-models` skill, add the new `gemini-5-neon` model.';

const CODING_TURN_TIMEOUT_MS = 600_000;

const runner = createE2ERunner({ name: 'harness-coding' });

async function verify(): Promise<void> {
  const selection = parseHarnessArg({ variant: 'ai-sdk-coding' });
  if (await isPortInUse()) {
    fail(
      `Port ${PORT} is already in use. Stop the server listening there first.`,
    );
  }

  await runner.startDevServer();
  runner.openRoute({ routePath: selection.routePath });

  log(`Sending prompt on ${selection.harnessId}: "${prompt}"`);
  runner.sendPrompt(prompt);

  const completed = await waitFor({
    description: 'the coding turn to finish',
    timeoutMs: CODING_TURN_TIMEOUT_MS,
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
        last.text.trim().length > 0
        ? state
        : undefined;
    },
  });

  if (!completed.heading.includes('AI SDK Coding')) {
    fail(`Unexpected page heading: ${completed.heading}`);
  }
  const assistant = completed.messages.at(-1);
  if (assistant == null || !/gemini-5-neon/i.test(assistant.text)) {
    fail(
      `Expected assistant response to reference gemini-5-neon, got: ${assistant?.text ?? ''}`,
    );
  }
  log(`Coding turn finished (${assistant.text.length} chars).`);

  await sleep(KEEP_OPEN_AFTER_TURN_MS);
}

process.once('SIGINT', () => {
  void runner.cleanUp().finally(() => process.exit(130));
});

try {
  await verify();
  log('PASSED: ai-sdk-coding completed cleanly.');
} catch (error) {
  console.error(
    `[verify] FAILED: ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exitCode = 1;
} finally {
  await runner.cleanUp();
  log(`Dev server logs: ${runner.logDir}`);
}
