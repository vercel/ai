#!/usr/bin/env node

/*
 * Exercises mid-turn steering during tool approval waits across three parallel
 * in-browser durable HarnessV2 sessions (`fx`, `pi`, `ai-sdk`) in
 * `examples/harness-arena-in-browser`.
 */

import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import {
  BASE_URL,
  COMPOSER_SELECTOR,
  createBrowserRunner,
  EXPECTED_HARNESSES,
  fail,
  isPortInUse,
  KEEP_OPEN_AFTER_TURN_MS,
  PORT,
  readArenaState,
  reloadArena,
  respondToApproval,
  sendPrompt,
  setupThreeHarnessArena,
  startDevServer,
  stopDevServer,
  waitFor,
  type DevServer,
} from './util/arena-runner.mts';
import { createBrowserRecording } from './util/browser-recording.mts';
import { browserLaunchArgs } from './util/browser-window.mts';

const APPROVAL_TIMEOUT_MS = 180_000;
const TURN_TIMEOUT_MS = 240_000;
const COLUMN_COUNT = EXPECTED_HARNESSES.length;
const FIRST_PROMPT =
  'Use the weather tool to check the weather in Paris, then report the temperature.';
const STEERING_TEXT = 'Actually, I meant Paris, Texas.';

const browserSession = `harness-arena-in-browser-steer-${process.pid}`;
const logDir = mkdtempSync(join(tmpdir(), 'harness-arena-in-browser-steer-'));
const devServers: DevServer[] = [];
const browser = createBrowserRunner({ session: browserSession });
const recording = createBrowserRecording({ runBrowserCommand: browser, log });
let browserOpened = false;

function log(message: string): void {
  console.log(`[verify] ${message}`);
}

async function verify(): Promise<void> {
  if (await isPortInUse()) {
    fail(`Port ${PORT} is already in use. Stop the process using it first.`);
  }

  await startDevServer({ logDir, devServers, log });

  log(`Opening ${BASE_URL} in the headed browser session ${browserSession}.`);
  browser(['open', BASE_URL, ...browserLaunchArgs]);
  browserOpened = true;
  browser(['wait', '--load', 'networkidle']);
  recording.start();

  setupThreeHarnessArena({
    runBrowserCommand: browser,
    scenario: 'weather-tool-approval',
    log,
  });

  log(`Sending Paris weather prompt to all ${COLUMN_COUNT} harnesses.`);
  sendPrompt({ runBrowserCommand: browser, prompt: FIRST_PROMPT });

  const waiting = await waitFor({
    description: `all ${COLUMN_COUNT} columns to wait on Paris tool approval`,
    timeoutMs: APPROVAL_TIMEOUT_MS,
    check: () => {
      const state = readArenaState({ runBrowserCommand: browser });
      if (state == null || state.columns.length !== COLUMN_COUNT) {
        return;
      }
      const allPending = state.columns.every(column =>
        column.weatherParts.some(
          part => part.state === 'approval-requested' && part.approval != null,
        ),
      );
      return allPending ? state : undefined;
    },
  });

  log(
    `All ${COLUMN_COUNT} columns are waiting on Paris approval. Sending shared Steer.`,
  );
  browser(['fill', COMPOSER_SELECTOR, STEERING_TEXT]);
  browser(['find', 'role', 'button', 'click', '--name', 'Steer', '--exact']);

  await waitFor({
    description: `all ${COLUMN_COUNT} columns to show the pending steering pill`,
    timeoutMs: 30_000,
    check: () => {
      const state = readArenaState({ runBrowserCommand: browser });
      if (state == null || state.columns.length !== COLUMN_COUNT) {
        return;
      }
      return state.columns.every(
        column =>
          column.queuedPromptCount >= 1 ||
          column.steeringMessageTexts.includes(STEERING_TEXT),
      )
        ? state
        : undefined;
    },
  });

  const respondedIds = new Set<string>();
  for (const column of waiting.columns) {
    const paris = column.weatherParts.find(
      part => part.state === 'approval-requested',
    );
    if (paris?.approval?.id != null) {
      log(
        `${column.harness}: approving initial weather(${paris.input?.city ?? 'Paris'}).`,
      );
      respondToApproval({
        runBrowserCommand: browser,
        part: paris,
        response: 'approve',
      });
      respondedIds.add(paris.approval.id);
    }
  }

  const finished = await waitFor({
    description: `all ${COLUMN_COUNT} columns to deliver steer and finish turn`,
    timeoutMs: TURN_TIMEOUT_MS,
    check: () => {
      const state = readArenaState({ runBrowserCommand: browser });
      if (state == null || state.columns.length !== COLUMN_COUNT) {
        return;
      }

      for (const column of state.columns) {
        for (const part of column.weatherParts) {
          const approvalId = part.approval?.id;
          if (
            part.state === 'approval-requested' &&
            approvalId != null &&
            !respondedIds.has(approvalId)
          ) {
            log(
              `${column.harness}: approving follow-up weather(${part.input?.city ?? 'unknown'}).`,
            );
            respondToApproval({
              runBrowserCommand: browser,
              part,
              response: 'approve',
            });
            respondedIds.add(approvalId);
          }
        }
      }

      const allDone = state.columns.every(
        column =>
          !column.turnInProgress &&
          column.roles.at(-1) === 'assistant' &&
          column.assistantTextLength > 0 &&
          column.steeringMessageTexts.includes(STEERING_TEXT) &&
          column.weatherParts.length > 0 &&
          column.weatherParts.every(
            part =>
              part.state === 'output-available' ||
              part.state === 'output-denied',
          ),
      );
      return allDone ? state : undefined;
    },
  });

  for (const column of finished.columns) {
    if (column.alertMessage != null) {
      fail(`${column.harness}: unexpected alert: ${column.alertMessage}`);
    }
    if (column.queuedPromptCount !== 0) {
      fail(
        `${column.harness}: expected queuedPromptCount === 0 after finish, got ${column.queuedPromptCount}.`,
      );
    }
    if (column.deliveredPromptCount !== 1) {
      fail(
        `${column.harness}: expected deliveredPromptCount === 1, got ${column.deliveredPromptCount}.`,
      );
    }
    if (!column.assistantText.toLowerCase().includes('texas')) {
      fail(
        `${column.harness}: final assistant response did not mention Texas: ${column.assistantTextTail}`,
      );
    }
    log(
      `${column.harness}: steer delivered in-turn and addressed Paris, Texas (${column.weatherParts.length} weather calls).`,
    );
  }

  log('Reloading to verify delivered steering messages persist across reload.');
  reloadArena({ runBrowserCommand: browser });
  await waitFor({
    description: `all ${COLUMN_COUNT} columns to preserve steering messages after reload`,
    timeoutMs: 30_000,
    check: () => {
      const state = readArenaState({ runBrowserCommand: browser });
      if (state == null || state.columns.length !== COLUMN_COUNT) {
        return;
      }
      return state.columns.every(
        column =>
          column.steeringMessageTexts.includes(STEERING_TEXT) &&
          column.deliveredPromptCount === 1,
      )
        ? state
        : undefined;
    },
  });

  log(
    `PASS: all ${COLUMN_COUNT} in-browser harnesses steered mid-turn during tool approval and persisted cleanly.`,
  );
  log(
    `Keeping the browser open for ${KEEP_OPEN_AFTER_TURN_MS / 1000}s before cleaning up.`,
  );
  await sleep(KEEP_OPEN_AFTER_TURN_MS);
}

async function cleanUp(): Promise<void> {
  recording.stop();
  if (browserOpened) {
    try {
      browser(['close']);
    } catch {}
  }
  for (const server of devServers) {
    await stopDevServer({ server });
  }
}

try {
  await verify();
} catch (error) {
  console.error(
    `\n[verify] FAILED: ${error instanceof Error ? error.message : String(error)}`,
  );
  console.error(`\n[verify] Dev server logs: ${logDir}`);
  process.exitCode = 1;
} finally {
  await cleanUp();
}
