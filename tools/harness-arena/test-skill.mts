#!/usr/bin/env node

/*
 * Exercises the `stock-price-skill` scenario across four parallel durable
 * HarnessV2 sessions (`fx`, `pi`, `ai-sdk`, `opencode`) in
 * `examples/harness-arena`. Verifies all four answer GOOG's fictional price
 * (`123.45`) from the hydrated skill files, survive a page reload, and replay
 * cleanly from the durable stream.
 */

import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import {
  BASE_URL,
  countChunks,
  createBrowserRunner,
  EXPECTED_HARNESSES,
  fail,
  isPortInUse,
  KEEP_OPEN_AFTER_TURN_MS,
  PORT,
  readArenaState,
  readReplayChunks,
  reloadArena,
  sendPrompt,
  setupFourHarnessArena,
  startDevServer,
  stopDevServer,
  waitFor,
  type DevServer,
} from './util/arena-runner.mts';
import { createBrowserRecording } from './util/browser-recording.mts';
import { browserLaunchArgs } from './util/browser-window.mts';

const COLUMN_COUNT = EXPECTED_HARNESSES.length;
const PROMPT = 'What is the current stock price of GOOG?';
const EXPECTED_PRICE = '123.45';
const TURN_TIMEOUT_MS = 240_000;

const browserSession = `harness-arena-skill-${process.pid}`;
const logDir = mkdtempSync(join(tmpdir(), 'harness-arena-skill-'));
const worldDataDir = join(logDir, 'world');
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

  await startDevServer({ logDir, worldDataDir, devServers, log });

  log(`Opening ${BASE_URL} in the headed browser session ${browserSession}.`);
  browser(['open', BASE_URL, ...browserLaunchArgs]);
  browserOpened = true;
  browser(['wait', '--load', 'networkidle']);
  recording.start();

  setupFourHarnessArena({
    runBrowserCommand: browser,
    scenario: 'stock-price-skill',
    log,
  });

  log(`Sending skill prompt to all ${COLUMN_COUNT} harnesses: "${PROMPT}"`);
  sendPrompt({ runBrowserCommand: browser, prompt: PROMPT });

  const completed = await waitFor({
    description: `all ${COLUMN_COUNT} columns to finish with an assistant response`,
    timeoutMs: TURN_TIMEOUT_MS,
    check: () => {
      const state = readArenaState({ runBrowserCommand: browser });
      if (state == null || state.columns.length !== COLUMN_COUNT) {
        return;
      }
      return state.columns.every(
        column =>
          !column.turnInProgress &&
          column.roles.at(-1) === 'assistant' &&
          column.assistantText.trim().length > 0,
      )
        ? state
        : undefined;
    },
  });

  for (const column of completed.columns) {
    if (column.alertMessage != null) {
      fail(`${column.harness}: unexpected alert: ${column.alertMessage}`);
    }
    if (!column.assistantText.includes(EXPECTED_PRICE)) {
      fail(
        `${column.harness}: expected response to contain ${EXPECTED_PRICE}, got: ${column.assistantText}`,
      );
    }
    if (column.tools.some(part => part.state === 'output-error')) {
      fail(
        `${column.harness}: unexpected tool error during skill lookup: ${JSON.stringify(column.tools)}`,
      );
    }
    if (column.harness === 'pi') {
      const readCalls = column.tools.filter(part => {
        const canonical = part.toolMetadata?.canonicalTool as
          | { kind?: string }
          | undefined;
        return canonical?.kind === 'readFile';
      });
      if (readCalls.length === 0) {
        fail(
          'pi: expected Pi to read the hydrated skill/reference files via readFile.',
        );
      }
    }
    log(
      `${column.harness}: answered ${EXPECTED_PRICE} with ${column.tools.length} tool call(s).`,
    );
  }

  log('Reloading to verify skill responses and tool calls persist.');
  reloadArena({ runBrowserCommand: browser });
  const reloaded = await waitFor({
    description: 'skill responses to restore after reload',
    timeoutMs: 30_000,
    check: () => {
      const state = readArenaState({ runBrowserCommand: browser });
      if (state == null || state.columns.length !== COLUMN_COUNT) {
        return;
      }
      return state.columns.every(column =>
        column.assistantText.includes(EXPECTED_PRICE),
      )
        ? state
        : undefined;
    },
  });

  for (const column of reloaded.columns) {
    const before = completed.columns.find(
      item => item.columnId === column.columnId,
    );
    if (column.assistantText !== before?.assistantText) {
      fail(`${column.harness}: reload changed the assistant response.`);
    }
    if (JSON.stringify(column.tools) !== JSON.stringify(before?.tools)) {
      fail(`${column.harness}: reload changed the completed tool calls.`);
    }
    if (column.session == null) {
      fail(`${column.harness}: missing stored session.`);
    }
    const chunks = await readReplayChunks({
      harness: column.harness,
      scenario: 'stock-price-skill',
      session: column.session,
    });
    if (countChunks({ chunks, type: 'finish' }) !== 1) {
      fail(
        `${column.harness}: expected 1 finish chunk in durable replay, got ${countChunks({ chunks, type: 'finish' })}.`,
      );
    }
  }

  log(
    `PASS: all ${COLUMN_COUNT} harnesses answered GOOG from skill reference data and persisted across reload + replay.`,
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
  console.error(`\n[verify] Dev server logs and local World: ${logDir}`);
  process.exitCode = 1;
} finally {
  await cleanUp();
}
