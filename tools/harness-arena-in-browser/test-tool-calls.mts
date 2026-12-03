#!/usr/bin/env node

/*
 * Verifies end to end that three parallel in-browser durable HarnessV2
 * sessions (`fx`, `pi`, `ai-sdk`) in `examples/harness-arena-in-browser`
 * survive two mid-turn browser tab reloads while interleaving story paragraphs
 * and `unkernel` WASM shell tool calls, without re-generating completed steps.
 */

import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import {
  BASE_URL,
  createBrowserRunner,
  EXPECTED_HARNESSES,
  fail,
  isPortInUse,
  KEEP_OPEN_AFTER_TURN_MS,
  PORT,
  readArenaState,
  reloadArena,
  sendPrompt,
  setupThreeHarnessArena,
  startDevServer,
  stopDevServer,
  waitFor,
  type DevServer,
} from './util/arena-runner.mts';
import { createBrowserRecording } from './util/browser-recording.mts';
import { browserLaunchArgs } from './util/browser-window.mts';

const STEP_TIMEOUT_MS = 240_000;
const TURN_FINISH_TIMEOUT_MS = 360_000;
const RELOAD_AFTER_STEPS = [2, 4] as const;
const TOTAL_STEPS = 6;
const COLUMN_COUNT = EXPECTED_HARNESSES.length;
const PROMPT = [
  `Write a short story in ${TOTAL_STEPS} steps about a courier crossing a mountain pass.`,
  'In each step, write one short paragraph of the story (2-3 sentences), then run a shell command `echo "step N done"` where N is the step number.',
  'Always run only one shell command per step, wait for its output, and then continue to the next step.',
  'After step 6 finishes, write a final 1-sentence ending.',
].join(' ');

const browserSession = `harness-arena-in-browser-tool-calls-${process.pid}`;
const logDir = mkdtempSync(join(tmpdir(), 'harness-arena-in-browser-tools-'));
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
    scenario: 'basic',
    log,
  });

  log(
    `Sending the ${TOTAL_STEPS}-step story + shell prompt to all ${COLUMN_COUNT} in-browser harnesses.`,
  );
  sendPrompt({ runBrowserCommand: browser, prompt: PROMPT });

  const recordedByColumn = new Map<string, string[]>();

  for (const [reloadIndex, targetSteps] of RELOAD_AFTER_STEPS.entries()) {
    const beforeReload = await waitFor({
      description: `columns to complete at least ${targetSteps} tool steps before reload ${reloadIndex + 1}`,
      timeoutMs: STEP_TIMEOUT_MS,
      check: () => {
        const state = readArenaState({ runBrowserCommand: browser });
        if (state == null || state.columns.length !== COLUMN_COUNT) {
          return;
        }
        const anyReached = state.columns.some(
          column =>
            column.finishedToolSteps >= targetSteps && column.turnInProgress,
        );
        const allHaveSessions = state.columns.every(
          column => column.session?.runId != null,
        );
        return anyReached && allHaveSessions ? state : undefined;
      },
    });

    for (const column of beforeReload.columns) {
      if (column.finishedToolSteps > 0) {
        const completed = column.stepTexts.slice(0, column.finishedToolSteps);
        const previous = recordedByColumn.get(column.columnId) ?? [];
        if (completed.length > previous.length) {
          recordedByColumn.set(column.columnId, completed);
        }
      }
    }

    log(
      `Reload ${reloadIndex + 1}/${RELOAD_AFTER_STEPS.length} (${beforeReload.columns
        .map(column => `${column.harness}=${column.finishedToolSteps} steps`)
        .join(', ')}).`,
    );
    reloadArena({ runBrowserCommand: browser });
  }

  const finished = await waitFor({
    description: `all ${COLUMN_COUNT} columns to finish all ${TOTAL_STEPS} steps after reloads`,
    timeoutMs: TURN_FINISH_TIMEOUT_MS,
    check: () => {
      const state = readArenaState({ runBrowserCommand: browser });
      if (state == null || state.columns.length !== COLUMN_COUNT) {
        return;
      }
      const allDone = state.columns.every(
        column =>
          !column.turnInProgress &&
          column.roles.at(-1) === 'assistant' &&
          column.assistantTextLength > 0,
      );
      return allDone ? state : undefined;
    },
  });

  for (const column of finished.columns) {
    if (column.alertMessage != null) {
      fail(`${column.harness}: unexpected alert: ${column.alertMessage}`);
    }
    if (column.finishedToolSteps < TOTAL_STEPS) {
      fail(
        `${column.harness}: expected at least ${TOTAL_STEPS} finished tool steps, got ${column.finishedToolSteps}.`,
      );
    }

    const expectedPrefix = recordedByColumn.get(column.columnId) ?? [];
    for (let i = 0; i < expectedPrefix.length; i++) {
      if (column.stepTexts[i] !== expectedPrefix[i]) {
        fail(
          `${column.harness}: step ${i + 1} text changed across tab reload.\nBefore: ${JSON.stringify(expectedPrefix[i])}\nAfter:  ${JSON.stringify(column.stepTexts[i])}`,
        );
      }
    }

    log(
      `${column.harness}: completed ${column.finishedToolSteps} tool steps (verified ${expectedPrefix.length} pre-reload step texts unchanged).`,
    );
  }

  log(
    `PASS: all ${COLUMN_COUNT} in-browser harnesses survived ${RELOAD_AFTER_STEPS.length} tab reloads and preserved completed tool steps.`,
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
