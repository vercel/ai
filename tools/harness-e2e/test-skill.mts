#!/usr/bin/env node

/*
 * Exercises `/harness/<id>/stock-price-skill` in `examples/harness-e2e-next`
 * through a headed agent-browser session. Asks "What is the current stock
 * price of GOOG?" and verifies the agent answers with the fictional price from
 * the `stock-price-lookup` skill's reference file (`123.45 USD`).
 *
 * Usage: `./tools/harness-e2e/test-skill.mts [--harness <id>]
 * [--record [path]]`. Must run outside of any sandbox.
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

const prompt = 'What is the current stock price of GOOG?';
const expectedPrice = '123.45';

const runner = createE2ERunner({ name: 'harness-skill' });

async function verify(): Promise<void> {
  const selection = parseHarnessArg({ variant: 'stock-price-skill' });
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
    description: 'the skill lookup turn to finish',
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
        last.text.trim().length > 0
        ? state
        : undefined;
    },
  });

  if (!completed.heading.includes('Stock Price Skill')) {
    fail(`Unexpected page heading: ${completed.heading}`);
  }
  const assistant = completed.messages.at(-1);
  if (assistant == null || !assistant.text.includes(expectedPrice)) {
    fail(
      `Expected assistant response to contain ${expectedPrice}, got: ${assistant?.text ?? ''}`,
    );
  }
  if (assistant.errorTexts.length > 0) {
    fail(
      `Expected no tool errors during skill lookup, got: ${assistant.errorTexts.join('; ')}`,
    );
  }
  log(`Received expected stock price (${expectedPrice}).`);

  await sleep(KEEP_OPEN_AFTER_TURN_MS);
}

process.once('SIGINT', () => {
  void runner.cleanUp().finally(() => process.exit(130));
});

try {
  await verify();
  log('PASSED: stock-price-skill answered GOOG from skill reference data.');
} catch (error) {
  console.error(
    `[verify] FAILED: ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exitCode = 1;
} finally {
  await runner.cleanUp();
  log(`Dev server logs: ${runner.logDir}`);
}
