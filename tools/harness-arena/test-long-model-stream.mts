#!/usr/bin/env node

/*
 * Verifies end to end that four parallel durable HarnessV2 sessions (`fx`,
 * `pi`, `ai-sdk`, `opencode`) in `examples/harness-arena` survive a forced
 * server crash mid-turn:
 *
 * 1. Starts the app's dev server with `NEXT_PUBLIC_HARNESS_ARENA_ENABLE_CRASH=1`
 *    and a local World in a fresh temporary directory.
 * 2. Opens the app in a headed `agent-browser` session and adds the 3rd and
 *    4th columns so `fx`, `pi`, `ai-sdk`, and `opencode` run in parallel on
 *    the `basic` scenario.
 * 3. Sends a shared prompt asking for a long story (~800 words) without tools.
 * 4. Once all 4 columns are streaming, waits 5s, clicks the Crash button to
 *    kill the dev server, and checks that the server died and partial text is
 *    kept in all 4 columns.
 * 5. Restarts the dev server, reloads the page, waits for all 4 columns to
 *    pick up and finish their turns, keeps the browser open for 5s, and
 *    verifies both UI state and server stream replay for every column.
 *
 * Usage: `./tools/harness-arena/test-long-model-stream.mts [--record [path]]`
 */

import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import {
  BASE_URL,
  clickCrashButton,
  countChunks,
  createBrowserRunner,
  EXPECTED_HARNESSES,
  fail,
  isPortInUse,
  KEEP_OPEN_AFTER_TURN_MS,
  PORT,
  readArenaState,
  readServerReplay,
  reloadArena,
  sendPrompt,
  setupFourHarnessArena,
  startDevServer,
  stopDevServer,
  waitFor,
  waitForServerCrash,
  type DevServer,
} from './util/arena-runner.mts';
import { createBrowserRecording } from './util/browser-recording.mts';
import { browserLaunchArgs } from './util/browser-window.mts';

const COLUMN_COUNT = EXPECTED_HARNESSES.length;
const browserSession = `harness-arena-long-stream-${process.pid}`;
const logDir = mkdtempSync(join(tmpdir(), 'harness-arena-long-stream-'));
const prompt =
  'Without using any tools, write a story (about 800 words) about a lighthouse keeper who discovers a message in a bottle. Number every paragraph like [1], [2], ...';

const CRASH_AFTER_MS = 5_000;
const RESPONSE_START_TIMEOUT_MS = 180_000;
const PICKUP_TIMEOUT_MS = 180_000;
const TURN_END_TIMEOUT_MS = 600_000;

const devServers: DevServer[] = [];
let browserOpened = false;
const browser = createBrowserRunner({ session: browserSession });
const recording = createBrowserRecording({ runBrowserCommand: browser, log });

function log(message: string): void {
  console.log(`[verify] ${message}`);
}

async function verify(): Promise<void> {
  if (await isPortInUse()) {
    fail(
      `Port ${PORT} is already in use. Stop the server listening there first.`,
    );
  }

  const firstServer = await startDevServer({ logDir, devServers, log });

  log(`Opening ${BASE_URL} in the headed browser session ${browserSession}.`);
  browser([...browserLaunchArgs, 'open', BASE_URL]);
  browserOpened = true;
  recording.start();

  setupFourHarnessArena({ runBrowserCommand: browser, scenario: 'basic', log });

  log('Sending the shared long-story prompt to fx, pi, ai-sdk, and opencode.');
  sendPrompt({ runBrowserCommand: browser, prompt });

  const started = await waitFor({
    description: `all ${COLUMN_COUNT} columns to start streaming`,
    timeoutMs: RESPONSE_START_TIMEOUT_MS,
    check: () => {
      const state = readArenaState({ runBrowserCommand: browser });
      if (state == null || state.columns.length !== COLUMN_COUNT) {
        return;
      }
      return state.columns.every(column => column.assistantTextLength > 0)
        ? state
        : undefined;
    },
  });
  for (const column of started.columns) {
    log(
      `  ${column.harness} streaming (session ${column.session?.sessionId}, run ${column.session?.runId}).`,
    );
  }

  await sleep(CRASH_AFTER_MS);
  const beforeCrash = readArenaState({ runBrowserCommand: browser });
  if (
    beforeCrash == null ||
    !beforeCrash.columns.some(column => column.turnInProgress)
  ) {
    fail('All turns finished before the crash. Use a longer prompt.');
  }
  log(
    `Pressing Crash (${beforeCrash.columns.map(column => `${column.harness}: ${column.assistantTextLength} chars`).join(', ')}).`,
  );
  clickCrashButton({ runBrowserCommand: browser });

  await waitForServerCrash({ server: firstServer, label: 'Crash' });
  log('The dev server crashed.');

  const afterCrash = readArenaState({ runBrowserCommand: browser });
  if (afterCrash == null) {
    fail('Could not read arena state after the crash.');
  }
  for (const column of afterCrash.columns) {
    if (column.assistantTextLength === 0) {
      fail(`${column.harness} lost its partial response after the crash.`);
    }
    log(
      `  ${column.harness} keeps ${column.assistantTextLength} chars${column.reconnecting ? ' (reconnecting)' : ''}.`,
    );
  }

  const secondServer = await startDevServer({ logDir, devServers, log });

  log('Reloading the page.');
  reloadArena({ runBrowserCommand: browser });

  const pickedUp = await waitFor({
    description: `all ${COLUMN_COUNT} columns to pick up their turns again`,
    timeoutMs: PICKUP_TIMEOUT_MS,
    check: () => {
      const state = readArenaState({ runBrowserCommand: browser });
      if (state == null || state.columns.length !== COLUMN_COUNT) {
        return;
      }
      return state.columns.every(column => column.assistantTextLength > 0)
        ? state
        : undefined;
    },
  });
  log(
    `All ${COLUMN_COUNT} columns picked up (${pickedUp.columns.map(column => `${column.harness}: ${column.assistantTextLength} chars`).join(', ')}).`,
  );

  let lastSummary = '';
  const finished = await waitFor({
    description: `all ${COLUMN_COUNT} turns to finish`,
    timeoutMs: TURN_END_TIMEOUT_MS,
    check: () => {
      const state = readArenaState({ runBrowserCommand: browser });
      if (state == null || state.columns.length !== COLUMN_COUNT) {
        return;
      }
      const summary = state.columns
        .map(column => `${column.harness}=${column.assistantTextLength}`)
        .join(', ');
      if (summary !== lastSummary) {
        lastSummary = summary;
        log(`  ... ${summary}`);
      }
      return state.columns.every(
        column => !column.turnInProgress && !column.reconnecting,
      )
        ? state
        : undefined;
    },
  });

  log(
    `All ${COLUMN_COUNT} turns finished. Keeping the browser open for ${KEEP_OPEN_AFTER_TURN_MS / 1000}s.`,
  );
  await sleep(KEEP_OPEN_AFTER_TURN_MS);

  const serverLog = readFileSync(secondServer.logPath, 'utf8');
  for (const column of finished.columns) {
    if (column.roles.join(',') !== 'user,assistant') {
      fail(
        `${column.harness}: expected user,assistant roles, got ${column.roles.join(', ')}.`,
      );
    }
    if (column.assistantTextLength === 0) {
      fail(`${column.harness}: finished turn has no response text.`);
    }
    if (column.session == null) {
      fail(`${column.harness}: page holds no agent session.`);
    }
    const replayChunks = await readServerReplay({
      harness: column.harness,
      scenario: 'basic',
      session: column.session,
    });
    if (countChunks({ chunks: replayChunks, type: 'finish' }) !== 1) {
      fail(
        `${column.harness}: server replay does not end with a single finish chunk.`,
      );
    }
    log(
      `  ${column.harness} verified (${column.assistantTextLength} chars, ${countChunks({ chunks: replayChunks, type: 'reset-step' })} reset-step, recovery logged: ${serverLog.includes(column.session.runId)}).`,
    );
  }
}

async function cleanUp(): Promise<void> {
  if (browserOpened) {
    recording.stop();
    try {
      browser(['close']);
    } catch {}
    browserOpened = false;
  }
  for (const server of devServers) await stopDevServer({ server });
}

process.once('SIGINT', () => {
  void cleanUp().finally(() => process.exit(130));
});

try {
  await verify();
  log(`PASSED: all ${COLUMN_COUNT} harnesses survived the mid-turn crash.`);
} catch (error) {
  console.error(
    `[verify] FAILED: ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exitCode = 1;
} finally {
  await cleanUp();
  log(`Dev server logs and local World: ${logDir}`);
}
