#!/usr/bin/env node

/*
 * Verifies end to end that four parallel durable HarnessV2 sessions (`fx`,
 * `pi`, `ai-sdk`, `opencode`) in `examples/harness-arena` survive repeated
 * crashes across multi-step story + bash/shell tool calls without repeating
 * completed steps:
 *
 * 1. Starts the app's dev server with `NEXT_PUBLIC_HARNESS_ARENA_ENABLE_CRASH=1`
 *    and a local World in a fresh temporary directory.
 * 2. Opens the app in a headed `agent-browser` session and adds the 3rd and
 *    4th columns so `fx`, `pi`, `ai-sdk`, and `opencode` run in parallel on
 *    the `basic` scenario.
 * 3. Sends a shared 6-step prompt writing one paragraph per step and calling
 *    the shell/bash tool (`echo "step N done"`) after each of steps 1..5.
 * 4. Performs 2 crashes: before each crash, waits for all 4 columns to finish
 *    at least `crashNumber` tool steps, records each column's completed step
 *    texts, clicks Crash, restarts the dev server, reloads, and waits for all
 *    4 columns to pick up.
 * 5. Waits for all 4 turns to finish, keeps the browser open for 5s, and
 *    verifies for every column that completed step texts before each crash
 *    remained identical and server replays end with `finish` and at most
 *    `CRASH_COUNT` `reset-step` chunks.
 *
 * Usage: `./tools/harness-arena/test-tool-calls.mts [--record [path]]`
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
const browserSession = `harness-arena-tool-calls-${process.pid}`;
const logDir = mkdtempSync(join(tmpdir(), 'harness-arena-tool-calls-'));
const prompt =
  'You MUST complete this task in 6 separate steps. In each of steps 1 through 5: write paragraph [N] (about 150 words) of a story about a lighthouse keeper who discovers a message in a bottle, then immediately call the shell or bash tool to run `echo "step N done"`. Do NOT write the next paragraph until you receive the tool result. In step 6, write the final paragraph [6] without calling any tool. Do not use any other tools.';

const CRASH_COUNT = 2;
const RESPONSE_START_TIMEOUT_MS = 180_000;
const STEP_WAIT_TIMEOUT_MS = 240_000;
const PICKUP_TIMEOUT_MS = 180_000;
const TURN_END_TIMEOUT_MS = 600_000;

const devServers: DevServer[] = [];
let browserOpened = false;
const browser = createBrowserRunner({ session: browserSession });
const recording = createBrowserRecording({ runBrowserCommand: browser, log });

function log(message: string): void {
  console.log(`[verify] ${message}`);
}

async function crashAndRecover({
  server,
  crashNumber,
}: {
  server: DevServer;
  crashNumber: number;
}): Promise<{
  server: DevServer;
  keptStepTextsByHarness: Record<string, string[]>;
}> {
  const label = `Crash ${crashNumber} of ${CRASH_COUNT}`;

  const beforeCrash = await waitFor({
    description: `${label}: all ${COLUMN_COUNT} columns to finish at least ${crashNumber} tool step(s)`,
    timeoutMs: STEP_WAIT_TIMEOUT_MS,
    check: () => {
      const state = readArenaState({ runBrowserCommand: browser });
      if (state == null || state.columns.length !== COLUMN_COUNT) {
        return;
      }
      if (state.columns.every(column => !column.turnInProgress)) return state;
      return state.columns.every(
        column =>
          column.finishedToolSteps >= crashNumber || !column.turnInProgress,
      )
        ? state
        : undefined;
    },
  });

  if (!beforeCrash.columns.some(column => column.turnInProgress)) {
    fail(
      `${label}: all ${COLUMN_COUNT} turns finished before the crash. Parts: ${beforeCrash.columns.map(column => `${column.harness}=[${column.partSummary.join(',')}]`).join(' | ')}`,
    );
  }

  const keptStepTextsByHarness: Record<string, string[]> = {};
  for (const column of beforeCrash.columns) {
    keptStepTextsByHarness[column.harness] = column.stepTexts.slice(
      0,
      column.finishedToolSteps,
    );
  }
  log(
    `${label}: pressing Crash (${beforeCrash.columns.map(column => `${column.harness}: ${column.finishedToolSteps} tool steps`).join(', ')}).`,
  );
  clickCrashButton({ runBrowserCommand: browser });

  await waitForServerCrash({ server, label });
  log(`${label}: the dev server crashed.`);

  const afterCrash = readArenaState({ runBrowserCommand: browser });
  if (afterCrash == null) {
    fail(`${label}: could not read arena state after the crash.`);
  }
  for (const column of afterCrash.columns) {
    if (column.assistantTextLength === 0) {
      fail(`${label}: ${column.harness} lost its partial response.`);
    }
  }

  const restartedServer = await startDevServer({ logDir, devServers, log });

  log(`${label}: reloading the page.`);
  reloadArena({ runBrowserCommand: browser });

  await waitFor({
    description: `${label}: all ${COLUMN_COUNT} columns to pick up their turns again`,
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
  log(`${label}: all ${COLUMN_COUNT} columns picked up.`);

  return { server: restartedServer, keptStepTextsByHarness };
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

  log(
    'Sending the shared 6-step story + bash prompt to fx, pi, ai-sdk, and opencode.',
  );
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

  let server = firstServer;
  const restartedServers: DevServer[] = [];
  const keptStepsPerCrash: Array<Record<string, string[]>> = [];
  for (let crashNumber = 1; crashNumber <= CRASH_COUNT; crashNumber++) {
    const recovery = await crashAndRecover({ server, crashNumber });
    server = recovery.server;
    restartedServers.push(recovery.server);
    keptStepsPerCrash.push(recovery.keptStepTextsByHarness);
  }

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
        .map(
          column =>
            `${column.harness}=${column.finishedToolSteps}t/${column.assistantTextLength}c`,
        )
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

  for (const column of finished.columns) {
    if (column.roles.join(',') !== 'user,assistant') {
      fail(
        `${column.harness}: expected user,assistant roles, got ${column.roles.join(', ')}.`,
      );
    }
    if (column.assistantTextLength === 0) {
      fail(`${column.harness}: finished turn has no response text.`);
    }
    keptStepsPerCrash.forEach((keptByHarness, crashIndex) => {
      const kept = keptByHarness[column.harness] ?? [];
      kept.forEach((text, stepIndex) => {
        if (column.stepTexts[stepIndex] !== text) {
          fail(
            `${column.harness}: step ${stepIndex + 1} finished before crash ${crashIndex + 1} but its text changed.`,
          );
        }
      });
    });

    if (column.session == null) {
      fail(`${column.harness}: page holds no agent session.`);
    }
    const replayChunks = await readServerReplay({
      harness: column.harness,
      scenario: 'basic',
      session: column.session,
    });
    if (countChunks({ chunks: replayChunks, type: 'finish' }) !== 1) {
      fail(`${column.harness}: server replay does not end with finish.`);
    }
    const resetSteps = countChunks({
      chunks: replayChunks,
      type: 'reset-step',
    });
    if (resetSteps > CRASH_COUNT) {
      fail(
        `${column.harness}: server replay retracted ${resetSteps} steps (expected at most ${CRASH_COUNT}).`,
      );
    }
    const recoveryCount = restartedServers.filter(restartedServer =>
      readFileSync(restartedServer.logPath, 'utf8').includes(
        column.session!.runId,
      ),
    ).length;
    log(
      `  ${column.harness} verified (${column.stepTexts.length} steps, ${column.finishedToolSteps} tool steps, ${resetSteps} reset-step, ${recoveryCount}/${CRASH_COUNT} recovery drives logged).`,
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
  log(
    `PASSED: all ${COLUMN_COUNT} harnesses survived ${CRASH_COUNT} crashes across tool steps.`,
  );
} catch (error) {
  console.error(
    `[verify] FAILED: ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exitCode = 1;
} finally {
  await cleanUp();
  log(`Dev server logs and local World: ${logDir}`);
}
