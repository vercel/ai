#!/usr/bin/env node

/*
 * Exercises the `ai-sdk-coding` scenario with mid-turn steering across four
 * parallel durable HarnessV2 sessions (`fx`, `pi`, `ai-sdk`, `opencode`) in
 * `examples/harness-arena`:
 *
 * 1. Starts the app's dev server with `NEXT_PUBLIC_HARNESS_ARENA_ENABLE_CRASH=1`
 *    and a local World in a fresh temporary directory.
 * 2. Opens the app in a headed `agent-browser` session, adds the 3rd and 4th
 *    columns (`AI SDK`, `OpenCode`), and selects `AI SDK Coding` in Settings.
 * 3. Sends `"Using the \`update-provider-models\` skill, add the new \`gemini-5-neon\` model."`
 *    to all 4 columns and waits for all 4 columns to start streaming.
 * 4. Waits 35 seconds, unchecks `fx` in the shared composer (since `fx` errors
 *    on this scenario), and submits the steering message
 *    `"Actually, this model isn't out yet, stop what you're doing."` to `pi`,
 *    `ai-sdk`, and `opencode` via the shared Steer button.
 * 5. Waits for `pi`, `ai-sdk`, and `opencode` to finish responding, verifies
 *    the steering message was delivered with no alerts, then keeps the browser
 *    open for 5s.
 *
 * Usage: `./tools/harness-arena/test-coding.mts [--record [path]]`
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
const STEER_HARNESSES = new Set(['pi', 'ai-sdk', 'codex']);
const browserSession = `harness-arena-coding-${process.pid}`;
const logDir = mkdtempSync(join(tmpdir(), 'harness-arena-coding-'));
const scenario = 'ai-sdk-coding';
const initialPrompt =
  'Using the `update-provider-models` skill, add the new `gemini-5-neon` model.';
const steerMessage =
  "Actually, this model isn't out yet, stop what you're doing.";

const STREAM_START_TIMEOUT_MS = 180_000;
const STEER_DELAY_MS = 35_000;
const STEER_COMMIT_TIMEOUT_MS = 30_000;
const TURN_END_TIMEOUT_MS = 300_000;

const devServers: DevServer[] = [];
let browserOpened = false;
const browser = createBrowserRunner({ session: browserSession });
const recording = createBrowserRecording({ runBrowserCommand: browser, log });

function log(message: string): void {
  console.log(`[verify] ${message}`);
}

async function submitSharedSteer(message: string): Promise<void> {
  log('Deselecting fx in the shared composer before steering.');
  browser(['find', 'role', 'checkbox', 'click', '--name', 'fx']);

  log(
    `Submitting shared steer to pi, ai-sdk, and opencode: ${JSON.stringify(message)}`,
  );
  browser(['fill', COMPOSER_SELECTOR, message]);
  browser(['find', 'role', 'button', 'click', '--name', 'Steer']);

  const state = await waitFor({
    description:
      'pi, ai-sdk, and opencode to record or deliver the steering message',
    timeoutMs: STEER_COMMIT_TIMEOUT_MS,
    check: () => {
      const current = readArenaState({ runBrowserCommand: browser });
      if (current == null || current.columns.length !== COLUMN_COUNT) {
        return;
      }
      const targets = current.columns.filter(column =>
        STEER_HARNESSES.has(column.harness),
      );
      return targets.length === STEER_HARNESSES.size &&
        targets.every(
          column =>
            column.queuedPromptCount >= 1 ||
            column.deliveredPromptCount >= 1 ||
            column.steeringMessageTexts.some(text => text.includes(message)),
        )
        ? current
        : undefined;
    },
  });
  for (const column of state.columns) {
    if (!STEER_HARNESSES.has(column.harness)) continue;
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

  log('Sending the coding prompt to fx, pi, ai-sdk, and opencode.');
  sendPrompt({ runBrowserCommand: browser, prompt: initialPrompt });

  const streaming = await waitFor({
    description: `all ${COLUMN_COUNT} columns to start streaming`,
    timeoutMs: STREAM_START_TIMEOUT_MS,
    check: () => {
      const current = readArenaState({ runBrowserCommand: browser });
      if (current == null || current.columns.length !== COLUMN_COUNT) {
        return;
      }
      return current.columns.every(
        column => column.session != null && column.turnInProgress,
      )
        ? current
        : undefined;
    },
  });
  for (const column of streaming.columns) {
    log(
      `  ${column.harness} streaming (session ${column.session!.sessionId}, run ${column.session!.runId}).`,
    );
  }

  log(`Waiting ${STEER_DELAY_MS / 1000}s before sending the steering message.`);
  await sleep(STEER_DELAY_MS);

  await submitSharedSteer(steerMessage);

  const finished = await waitFor({
    description: 'pi, ai-sdk, and opencode to finish after steering',
    timeoutMs: TURN_END_TIMEOUT_MS,
    check: () => {
      const current = readArenaState({ runBrowserCommand: browser });
      if (current == null || current.columns.length !== COLUMN_COUNT) {
        return;
      }
      const targets = current.columns.filter(column =>
        STEER_HARNESSES.has(column.harness),
      );
      return targets.length === STEER_HARNESSES.size &&
        targets.every(
          column =>
            !column.turnInProgress &&
            column.roles.at(-1) === 'assistant' &&
            column.assistantText.trim().length > 0,
        )
        ? current
        : undefined;
    },
  });

  for (const column of finished.columns) {
    if (!STEER_HARNESSES.has(column.harness)) continue;
    if (column.alertMessage != null) {
      fail(`${column.harness}: unexpected alert: ${column.alertMessage}`);
    }
    if (
      !column.steeringMessageTexts.some(text => text.includes(steerMessage))
    ) {
      fail(
        `${column.harness}: expected delivered steering message "${steerMessage}", got: ${JSON.stringify(column.steeringMessageTexts)}`,
      );
    }
    log(
      `  ${column.harness} finished (${column.tools.length} tool call(s), ${column.assistantTextLength} chars).`,
    );
  }

  log(
    `All ${STEER_HARNESSES.size} steered turns finished. Keeping the browser open for ${KEEP_OPEN_AFTER_TURN_MS / 1000}s.`,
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
    `PASSED: coding scenario steered and stopped cleanly across pi, ai-sdk, and opencode.`,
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
