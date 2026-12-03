#!/usr/bin/env node

/*
 * Exercises host tool approvals across three parallel in-browser durable
 * HarnessV2 sessions (`fx`, `pi`, `ai-sdk`) in
 * `examples/harness-arena-in-browser`:
 *   1. Approving Paris and denying Tokyo across all 3 columns.
 *   2. Verifying history survives reload.
 *   3. Reloading the browser tab while all 3 columns wait for Reykjavik
 *      approval, then approving Reykjavik after recovery.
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
  respondToApproval,
  sendPrompt,
  setupThreeHarnessArena,
  startDevServer,
  stopDevServer,
  waitFor,
  type DevServer,
  type WeatherPart,
} from './util/arena-runner.mts';
import { createBrowserRecording } from './util/browser-recording.mts';
import { browserLaunchArgs } from './util/browser-window.mts';

const APPROVAL_TIMEOUT_MS = 180_000;
const TURN_TIMEOUT_MS = 240_000;
const COLUMN_COUNT = EXPECTED_HARNESSES.length;
const FIRST_PROMPT =
  'Use the weather tool to check the weather in Paris and Tokyo, then report the results.';
const SECOND_PROMPT =
  'Now use the weather tool to check the weather in Reykjavik and report the result.';

const browserSession = `harness-arena-in-browser-tool-approval-${process.pid}`;
const logDir = mkdtempSync(
  join(tmpdir(), 'harness-arena-in-browser-tool-approval-'),
);
const devServers: DevServer[] = [];
const browser = createBrowserRunner({ session: browserSession });
const recording = createBrowserRecording({ runBrowserCommand: browser, log });
let browserOpened = false;

function log(message: string): void {
  console.log(`[verify] ${message}`);
}

function findWeatherByCity({
  parts,
  city,
}: {
  parts: WeatherPart[];
  city: string;
}): WeatherPart | undefined {
  const needle = city.toLowerCase();
  return parts.find(part => part.input?.city?.toLowerCase().includes(needle));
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

  log(`Sending Paris + Tokyo prompt to all ${COLUMN_COUNT} harnesses.`);
  sendPrompt({ runBrowserCommand: browser, prompt: FIRST_PROMPT });

  const respondedIds = new Set<string>();
  const firstCompleted = await waitFor({
    description: `all ${COLUMN_COUNT} columns to finish Turn 1 after Paris/Tokyo approvals`,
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
            part.state !== 'approval-requested' ||
            approvalId == null ||
            respondedIds.has(approvalId)
          ) {
            continue;
          }
          const city = part.input?.city?.toLowerCase() ?? '';
          const response: 'approve' | 'deny' = city.includes('tokyo')
            ? 'deny'
            : 'approve';
          log(
            `${column.harness}: ${response === 'approve' ? 'approving' : 'denying'} weather(${part.input?.city ?? 'unknown'}).`,
          );
          respondToApproval({ runBrowserCommand: browser, part, response });
          respondedIds.add(approvalId);
        }
      }

      const allDone = state.columns.every(
        column =>
          !column.turnInProgress &&
          column.roles.at(-1) === 'assistant' &&
          findWeatherByCity({ parts: column.weatherParts, city: 'paris' })
            ?.state === 'output-available' &&
          findWeatherByCity({ parts: column.weatherParts, city: 'tokyo' })
            ?.state === 'output-denied',
      );
      return allDone ? state : undefined;
    },
  });

  for (const column of firstCompleted.columns) {
    if (column.alertMessage != null) {
      fail(`${column.harness}: unexpected alert: ${column.alertMessage}`);
    }
    const paris = findWeatherByCity({
      parts: column.weatherParts,
      city: 'paris',
    });
    if (paris?.output?.celsius !== 14) {
      fail(
        `${column.harness}: expected Paris 14°C, got ${JSON.stringify(paris?.output)}.`,
      );
    }
    log(
      `${column.harness}: Turn 1 passed (Paris=${paris.output.celsius}°C, Tokyo=denied).`,
    );
  }

  log('Reloading to verify Turn 1 history persists across reload.');
  reloadArena({ runBrowserCommand: browser });
  await waitFor({
    description: 'Turn 1 state to restore after reload',
    timeoutMs: 30_000,
    check: () => {
      const state = readArenaState({ runBrowserCommand: browser });
      if (state == null || state.columns.length !== COLUMN_COUNT) {
        return;
      }
      return state.columns.every(
        column =>
          findWeatherByCity({ parts: column.weatherParts, city: 'paris' })
            ?.state === 'output-available',
      )
        ? state
        : undefined;
    },
  });

  log(`Sending Reykjavik follow-up to all ${COLUMN_COUNT} harnesses.`);
  sendPrompt({ runBrowserCommand: browser, prompt: SECOND_PROMPT });

  await waitFor({
    description: `all ${COLUMN_COUNT} columns to request Reykjavik approval`,
    timeoutMs: APPROVAL_TIMEOUT_MS,
    check: () => {
      const state = readArenaState({ runBrowserCommand: browser });
      if (state == null || state.columns.length !== COLUMN_COUNT) {
        return;
      }
      const allPending = state.columns.every(
        column =>
          findWeatherByCity({ parts: column.weatherParts, city: 'reykjavik' })
            ?.state === 'approval-requested',
      );
      return allPending ? state : undefined;
    },
  });

  log(
    `Reloading the browser tab while all ${COLUMN_COUNT} columns wait for Reykjavik approval.`,
  );
  reloadArena({ runBrowserCommand: browser });

  const afterReload = await waitFor({
    description: `all ${COLUMN_COUNT} columns to restore pending Reykjavik approval after reload`,
    timeoutMs: APPROVAL_TIMEOUT_MS,
    check: () => {
      const state = readArenaState({ runBrowserCommand: browser });
      if (state == null || state.columns.length !== COLUMN_COUNT) {
        return;
      }
      const allPending = state.columns.every(column => {
        const reykjavik = findWeatherByCity({
          parts: column.weatherParts,
          city: 'reykjavik',
        });
        return (
          reykjavik?.state === 'approval-requested' && column.approveButtons > 0
        );
      });
      return allPending ? state : undefined;
    },
  });

  for (const column of afterReload.columns) {
    const reykjavik = findWeatherByCity({
      parts: column.weatherParts,
      city: 'reykjavik',
    });
    if (reykjavik == null) {
      fail(`${column.harness}: missing Reykjavik approval after reload.`);
    }
    log(`${column.harness}: approving Reykjavik after tab reload.`);
    respondToApproval({
      runBrowserCommand: browser,
      part: reykjavik,
      response: 'approve',
    });
  }

  const finalState = await waitFor({
    description: `all ${COLUMN_COUNT} columns to finish Turn 2 with Reykjavik result`,
    timeoutMs: TURN_TIMEOUT_MS,
    check: () => {
      const state = readArenaState({ runBrowserCommand: browser });
      if (state == null || state.columns.length !== COLUMN_COUNT) {
        return;
      }
      const allDone = state.columns.every(column => {
        const reykjavik = findWeatherByCity({
          parts: column.weatherParts,
          city: 'reykjavik',
        });
        return (
          !column.turnInProgress &&
          reykjavik?.state === 'output-available' &&
          column.roles.at(-1) === 'assistant'
        );
      });
      return allDone ? state : undefined;
    },
  });

  for (const column of finalState.columns) {
    if (column.alertMessage != null) {
      fail(`${column.harness}: unexpected alert: ${column.alertMessage}`);
    }
    const reykjavik = findWeatherByCity({
      parts: column.weatherParts,
      city: 'reykjavik',
    });
    if (reykjavik?.output?.celsius !== 4) {
      fail(
        `${column.harness}: expected Reykjavik 4°C, got ${JSON.stringify(reykjavik?.output)}.`,
      );
    }
    log(`${column.harness}: Turn 2 passed (Reykjavik=4°C).`);
  }

  log(
    `PASS: all ${COLUMN_COUNT} in-browser harnesses completed Paris/Tokyo approvals and Reykjavik approval-across-reload.`,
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
