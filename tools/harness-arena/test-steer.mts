#!/usr/bin/env node

/*
 * Exercises mid-turn steering during tool approval waits across four parallel
 * durable HarnessV2 sessions (`fx`, `pi`, `ai-sdk`, `opencode`) in
 * `examples/harness-arena`:
 *
 * 1. Starts the app's dev server with `NEXT_PUBLIC_HARNESS_ARENA_ENABLE_CRASH=1`
 *    and a local World in a fresh temporary directory.
 * 2. Opens the app in a headed `agent-browser` session, adds the 3rd and 4th
 *    columns (`AI SDK`, `OpenCode`), and selects `Weather Tool Approval` in
 *    Settings.
 * 3. Sends `"What's the weather in Paris?"` to all 4 columns and waits for all
 *    4 to pause on a pending `weather` approval for Paris.
 * 4. While all 4 await approval (active turns), submits the steering message
 *    `"Actually, I meant Paris, Texas."` via the shared Steer button and waits
 *    for all 4 columns to record the pending steering message.
 * 5. Approves the Paris `weather` call on all 4 columns.
 * 6. Waits for all 4 columns to deliver the steering message and request
 *    approval for a second `weather` call (Paris, Texas), then approves it on
 *    all 4 columns.
 * 7. Waits for all 4 turns to finish, verifies single-turn execution
 *    (`startTurnCount === 1`), final text, reload persistence, and server
 *    stream replays for every column, then keeps the browser open for 5s.
 *
 * Usage: `./tools/harness-arena/test-steer.mts [--record [path]]`
 */

import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import {
  BASE_URL,
  COMPOSER_SELECTOR,
  countChunks,
  createBrowserRunner,
  EXPECTED_HARNESSES,
  fail,
  isPortInUse,
  KEEP_OPEN_AFTER_TURN_MS,
  PORT,
  readArenaState,
  readArenaStateOrFail,
  readServerReplay,
  reloadArena,
  respondToApproval,
  sendPrompt,
  setupFourHarnessArena,
  startDevServer,
  stopDevServer,
  waitFor,
  type DevServer,
  type WeatherPart,
} from './util/arena-runner.mts';
import { createBrowserRecording } from './util/browser-recording.mts';
import { browserLaunchArgs } from './util/browser-window.mts';

const COLUMN_COUNT = EXPECTED_HARNESSES.length;
const browserSession = `harness-arena-steer-${process.pid}`;
const logDir = mkdtempSync(join(tmpdir(), 'harness-arena-steer-'));
const scenario = 'weather-tool-approval';
const initialPrompt = "What's the weather in Paris?";
const steerMessage = 'Actually, I meant Paris, Texas.';

const APPROVAL_REQUEST_TIMEOUT_MS = 180_000;
const STEER_COMMIT_TIMEOUT_MS = 30_000;
const TURN_END_TIMEOUT_MS = 240_000;

const devServers: DevServer[] = [];
let browserOpened = false;
const browser = createBrowserRunner({ session: browserSession });
const recording = createBrowserRecording({ runBrowserCommand: browser, log });

function log(message: string): void {
  console.log(`[verify] ${message}`);
}

function isTexasWeatherPart(part: WeatherPart): boolean {
  const city = part.input?.city ?? '';
  return city.includes('Paris, Texas') || city.includes('Texas');
}

async function submitSharedSteer(message: string): Promise<void> {
  log(
    `Submitting shared steer to all ${COLUMN_COUNT} columns: ${JSON.stringify(message)}`,
  );
  browser(['fill', COMPOSER_SELECTOR, message]);
  browser(['find', 'role', 'button', 'click', '--name', 'Steer']);

  const state = await waitFor({
    description: `all ${COLUMN_COUNT} columns to record the pending steering message`,
    timeoutMs: STEER_COMMIT_TIMEOUT_MS,
    check: () => {
      const current = readArenaState({ runBrowserCommand: browser });
      if (current == null || current.columns.length !== COLUMN_COUNT) {
        return;
      }
      return current.columns.every(column => column.queuedPromptCount >= 1)
        ? current
        : undefined;
    },
  });
  for (const column of state.columns) {
    if (column.alertMessage != null) {
      fail(
        `${column.harness}: steer failed with alert: ${column.alertMessage}`,
      );
    }
  }
}

async function verify(): Promise<void> {
  if (await isPortInUse()) {
    fail(`Port ${PORT} is already in use. Stop the server listening there.`);
  }

  await startDevServer({ logDir, devServers, log });

  log(`Opening ${BASE_URL} in the headed browser session ${browserSession}.`);
  browser([...browserLaunchArgs, 'open', BASE_URL]);
  browserOpened = true;
  recording.start();

  setupFourHarnessArena({ runBrowserCommand: browser, scenario, log });

  log(
    'Sending the initial Paris weather prompt to fx, pi, ai-sdk, and opencode.',
  );
  sendPrompt({ runBrowserCommand: browser, prompt: initialPrompt });

  const waitingForParis = await waitFor({
    description: `all ${COLUMN_COUNT} columns to pause on Paris weather approval`,
    timeoutMs: APPROVAL_REQUEST_TIMEOUT_MS,
    check: () => {
      const current = readArenaState({ runBrowserCommand: browser });
      if (current == null || current.columns.length !== COLUMN_COUNT) {
        return;
      }
      return current.columns.every(
        column =>
          !column.turnInProgress &&
          column.approveButtons >= 1 &&
          column.weatherParts.some(
            part =>
              part.input?.city === 'Paris' &&
              part.state === 'approval-requested',
          ),
      )
        ? current
        : undefined;
    },
  });
  const parisPartByHarness = Object.fromEntries(
    waitingForParis.columns.map(column => [
      column.harness,
      column.weatherParts.find(
        part =>
          part.input?.city === 'Paris' && part.state === 'approval-requested',
      ) ?? fail(`${column.harness}: expected pending Paris weather call.`),
    ]),
  );
  log(`All ${COLUMN_COUNT} columns are waiting for Paris weather approval.`);

  await submitSharedSteer(steerMessage);
  log(
    `The shared steering message committed across all ${COLUMN_COUNT} columns.`,
  );

  log(`Approving the Paris weather call on all ${COLUMN_COUNT} columns.`);
  for (const column of waitingForParis.columns) {
    respondToApproval({
      runBrowserCommand: browser,
      part: parisPartByHarness[column.harness],
      response: 'approve',
    });
  }

  const waitingForTexas = await waitFor({
    description: `all ${COLUMN_COUNT} columns to deliver the steer and pause on Paris, Texas approval`,
    timeoutMs: APPROVAL_REQUEST_TIMEOUT_MS,
    check: () => {
      const current = readArenaState({ runBrowserCommand: browser });
      if (current == null || current.columns.length !== COLUMN_COUNT) {
        return;
      }
      return current.columns.every(column => {
        if (column.turnInProgress || column.approveButtons < 1) return false;
        const parisId = parisPartByHarness[column.harness].toolCallId;
        return column.weatherParts.some(
          part =>
            part.toolCallId !== parisId &&
            isTexasWeatherPart(part) &&
            part.state === 'approval-requested',
        );
      })
        ? current
        : undefined;
    },
  });

  const texasPartByHarness: Record<string, WeatherPart> = {};
  for (const column of waitingForTexas.columns) {
    const parisId = parisPartByHarness[column.harness].toolCallId;
    const texasPart =
      column.weatherParts.find(
        part =>
          part.toolCallId !== parisId &&
          isTexasWeatherPart(part) &&
          part.state === 'approval-requested',
      ) ??
      fail(`${column.harness}: expected pending Paris, Texas weather call.`);
    if (
      !column.steeringMessageTexts.some(text => text.includes(steerMessage)) ||
      column.deliveredPromptCount < 1
    ) {
      fail(
        `${column.harness}: expected delivered steering message in assistant message and DOM.`,
      );
    }
    texasPartByHarness[column.harness] = texasPart;
  }
  log(
    `All ${COLUMN_COUNT} columns delivered the steering message and requested Paris, Texas approval.`,
  );

  log(
    `Approving the Paris, Texas weather call on all ${COLUMN_COUNT} columns.`,
  );
  for (const column of waitingForTexas.columns) {
    respondToApproval({
      runBrowserCommand: browser,
      part: texasPartByHarness[column.harness],
      response: 'approve',
    });
  }

  const finished = await waitFor({
    description: `all ${COLUMN_COUNT} steered turns to finish`,
    timeoutMs: TURN_END_TIMEOUT_MS,
    check: () => {
      const current = readArenaState({ runBrowserCommand: browser });
      if (current == null || current.columns.length !== COLUMN_COUNT) {
        return;
      }
      return current.columns.every(column => {
        if (column.turnInProgress || column.approveButtons !== 0) return false;
        const texasId = texasPartByHarness[column.harness].toolCallId;
        const doneTexas = column.weatherParts.find(
          part =>
            part.toolCallId === texasId && part.state === 'output-available',
        );
        return doneTexas != null && column.assistantText.trim().length > 0;
      })
        ? current
        : undefined;
    },
  });

  for (const column of finished.columns) {
    if (column.roles.join(',') !== 'user,assistant') {
      fail(
        `${column.harness}: expected user,assistant roles, got ${column.roles.join(', ')}.`,
      );
    }
    if (column.startTurnCount !== 1) {
      fail(
        `${column.harness}: expected startTurnCount === 1, got ${column.startTurnCount}.`,
      );
    }
    if (
      !column.assistantText.includes('20') &&
      !column.assistantText.includes('Paris, Texas')
    ) {
      fail(
        `${column.harness}: expected final text to mention "20" or "Paris, Texas", got ${JSON.stringify(column.assistantText)}.`,
      );
    }
    const doneParis = column.weatherParts.find(
      part => part.toolCallId === parisPartByHarness[column.harness].toolCallId,
    );
    const doneTexas = column.weatherParts.find(
      part => part.toolCallId === texasPartByHarness[column.harness].toolCallId,
    );
    if (
      doneParis?.state !== 'output-available' ||
      doneTexas?.state !== 'output-available'
    ) {
      fail(`${column.harness}: expected both weather calls to have outputs.`);
    }
  }
  log(`All ${COLUMN_COUNT} single steered turns finished cleanly.`);

  reloadArena({ runBrowserCommand: browser });
  const reloaded = readArenaStateOrFail({ runBrowserCommand: browser });
  for (let i = 0; i < finished.columns.length; i++) {
    const column = finished.columns[i];
    const reloadedColumn = reloaded.columns[i];
    if (
      JSON.stringify(reloadedColumn.weatherParts) !==
        JSON.stringify(column.weatherParts) ||
      !reloadedColumn.steeringMessageTexts.some(text =>
        text.includes(steerMessage),
      ) ||
      reloadedColumn.deliveredPromptCount < 1 ||
      reloadedColumn.approveButtons !== 0
    ) {
      fail(
        `${column.harness}: reload did not preserve tool outputs and steering message.`,
      );
    }
    const replayChunks = await readServerReplay({
      harness: column.harness,
      scenario,
      session: column.session!,
    });
    const hasSteeringChunk = replayChunks.some(
      chunk =>
        chunk.type === 'steering-message' &&
        (chunk.parts ?? []).some(
          part =>
            part.type === 'text' && (part.text ?? '').includes(steerMessage),
        ),
    );
    if (
      !hasSteeringChunk ||
      countChunks({ chunks: replayChunks, type: 'finish' }) !== 1
    ) {
      fail(
        `${column.harness}: server replay missing steering-message or single finish chunk.`,
      );
    }
  }

  log(
    `Reload and server replays verified for all ${COLUMN_COUNT} columns. Keeping the browser open for ${KEEP_OPEN_AFTER_TURN_MS / 1000}s.`,
  );
  await sleep(KEEP_OPEN_AFTER_TURN_MS);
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
    `PASSED: mid-turn steering delivered and completed in a single turn across all ${COLUMN_COUNT} harnesses.`,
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
