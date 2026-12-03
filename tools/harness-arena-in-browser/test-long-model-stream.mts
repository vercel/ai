#!/usr/bin/env node

/*
 * Verifies end to end that three parallel in-browser durable HarnessV2
 * sessions (`fx`, `pi`, `ai-sdk`) in `examples/harness-arena-in-browser`
 * survive a mid-turn browser tab reload while streaming a long response.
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

const STREAM_START_TIMEOUT_MS = 180_000;
const TURN_FINISH_TIMEOUT_MS = 300_000;
const MIN_CHARS_BEFORE_RELOAD = 60;
const MIN_STORY_CHARS = 1500;
const COLUMN_COUNT = EXPECTED_HARNESSES.length;
const PROMPT =
  'Write an original 800-word short story about a lighthouse keeper who receives a mysterious radio message during a winter storm. Do not use any tools. Do not ask follow-up questions; write the complete story in one response.';

const browserSession = `harness-arena-in-browser-long-stream-${process.pid}`;
const logDir = mkdtempSync(join(tmpdir(), 'harness-arena-in-browser-long-'));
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
    `Sending the long-story prompt to all ${COLUMN_COUNT} in-browser harnesses.`,
  );
  sendPrompt({ runBrowserCommand: browser, prompt: PROMPT });

  const beforeReload = await waitFor({
    description: `at least ${MIN_CHARS_BEFORE_RELOAD} streamed characters while turns are running`,
    timeoutMs: STREAM_START_TIMEOUT_MS,
    check: () => {
      const state = readArenaState({ runBrowserCommand: browser });
      if (state == null || state.columns.length !== COLUMN_COUNT) {
        return;
      }
      const anyStreamingEnough = state.columns.some(
        column =>
          column.turnInProgress &&
          column.assistantTextLength >= MIN_CHARS_BEFORE_RELOAD,
      );
      const allHaveSessions = state.columns.every(
        column => column.session?.runId != null,
      );
      return anyStreamingEnough && allHaveSessions ? state : undefined;
    },
  });

  log(
    `Reloading the browser tab mid-turn (${beforeReload.columns
      .map(column => `${column.harness}=${column.assistantTextLength}ch`)
      .join(', ')}).`,
  );
  reloadArena({ runBrowserCommand: browser });

  const finished = await waitFor({
    description: `all ${COLUMN_COUNT} columns to recover and finish after reload`,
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
    const before = beforeReload.columns.find(
      item => item.columnId === column.columnId,
    );
    if (column.alertMessage != null) {
      fail(`${column.harness}: unexpected alert: ${column.alertMessage}`);
    }
    if (column.assistantTextLength < MIN_STORY_CHARS) {
      fail(
        `${column.harness}: expected at least ${MIN_STORY_CHARS} characters, got ${column.assistantTextLength}.`,
      );
    }
    if (
      before != null &&
      before.turnInProgress &&
      column.assistantTextLength <= before.assistantTextLength
    ) {
      fail(
        `${column.harness}: text did not grow after reload (${before.assistantTextLength} -> ${column.assistantTextLength}).`,
      );
    }
    log(
      `${column.harness}: finished with ${column.assistantTextLength} characters (before reload: ${before?.assistantTextLength ?? 0}).`,
    );
  }

  log(
    `PASS: all ${COLUMN_COUNT} in-browser harnesses survived the mid-turn tab reload and completed cleanly.`,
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
