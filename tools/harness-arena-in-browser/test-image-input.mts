#!/usr/bin/env node

/*
 * Verifies end to end that `examples/harness-arena-in-browser` uploads an
 * image, renders it across all three parallel in-browser durable HarnessV2
 * columns (`fx`, `pi`, `ai-sdk`), survives a mid-turn tab reload during a
 * follow-up question about the image, and retains the image after recovery.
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
  REPO_ROOT,
  sendPrompt,
  setupThreeHarnessArena,
  startDevServer,
  stopDevServer,
  waitFor,
  type DevServer,
} from './util/arena-runner.mts';
import { createBrowserRecording } from './util/browser-recording.mts';
import { browserLaunchArgs } from './util/browser-window.mts';

const COLUMN_COUNT = EXPECTED_HARNESSES.length;
const IMAGE_PATH = join(REPO_ROOT, 'examples/ai-functions/data/comic-cat.png');
const PROMPT = 'What is shown in this image? Describe it briefly.';
const FOLLOW_UP_PROMPT = "What color are the cat's eyes?";
const TURN_TIMEOUT_MS = 240_000;

const browserSession = `harness-arena-in-browser-image-input-${process.pid}`;
const logDir = mkdtempSync(
  join(tmpdir(), 'harness-arena-in-browser-image-input-'),
);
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

  log(`Uploading image ${IMAGE_PATH}.`);
  browser(['upload', 'input[type="file"]', IMAGE_PATH]);
  browser(['wait', 'img[alt="comic-cat.png"]']);

  log(`Sending image prompt to all ${COLUMN_COUNT} harnesses: ${PROMPT}`);
  sendPrompt({ runBrowserCommand: browser, prompt: PROMPT });

  const firstTurn = await waitFor({
    description: `all ${COLUMN_COUNT} columns to describe the uploaded image`,
    timeoutMs: TURN_TIMEOUT_MS,
    check: () => {
      const state = readArenaState({ runBrowserCommand: browser });
      if (state == null || state.columns.length !== COLUMN_COUNT) {
        return;
      }
      return state.columns.every(
        column =>
          !column.turnInProgress &&
          column.roles.length === 2 &&
          (column.assistantTexts[0]?.trim().length ?? 0) > 0,
      )
        ? state
        : undefined;
    },
  });

  for (const column of firstTurn.columns) {
    if (column.alertMessage != null) {
      fail(`${column.harness}: unexpected alert: ${column.alertMessage}`);
    }
    if (column.userImageCount !== 1 || column.renderedImageCount < 1) {
      fail(
        `${column.harness}: expected uploaded image in message and DOM (userImageCount=${column.userImageCount}, renderedImageCount=${column.renderedImageCount}).`,
      );
    }
    const firstAnswer = column.assistantTexts[0] ?? '';
    if (!/\b(cat|kitten|feline)\b/i.test(firstAnswer)) {
      fail(
        `${column.harness}: expected assistant description to mention a cat, got: ${firstAnswer}`,
      );
    }
    log(
      `${column.harness}: Turn 1 passed (${firstAnswer.length} chars, image rendered).`,
    );
  }

  log(`Sending follow-up prompt and reloading mid-turn: ${FOLLOW_UP_PROMPT}`);
  sendPrompt({ runBrowserCommand: browser, prompt: FOLLOW_UP_PROMPT });
  await sleep(1_000);
  reloadArena({ runBrowserCommand: browser });

  const recovered = await waitFor({
    description: `all ${COLUMN_COUNT} columns to finish the follow-up turn after reload`,
    timeoutMs: TURN_TIMEOUT_MS,
    check: () => {
      const state = readArenaState({ runBrowserCommand: browser });
      if (state == null || state.columns.length !== COLUMN_COUNT) {
        return;
      }
      return state.columns.every(
        column =>
          !column.turnInProgress &&
          !column.reconnecting &&
          column.roles.join(',') === 'user,assistant,user,assistant' &&
          (column.assistantTexts[1]?.trim().length ?? 0) > 0,
      )
        ? state
        : undefined;
    },
  });

  for (const column of recovered.columns) {
    if (column.alertMessage != null) {
      fail(`${column.harness}: unexpected alert: ${column.alertMessage}`);
    }
    const before = firstTurn.columns.find(
      item => item.columnId === column.columnId,
    );
    if (column.session?.runId !== before?.session?.runId) {
      fail(`${column.harness}: recovery did not retain the same session.`);
    }
    if (column.userImageCount !== 1 || column.renderedImageCount < 1) {
      fail(
        `${column.harness}: uploaded image did not remain rendered after recovery.`,
      );
    }
    const followUpAnswer = column.assistantTexts[1] ?? '';
    if (
      !/\b(green|teal|emerald|turquoise|blue[- ]?green)\b/i.test(followUpAnswer)
    ) {
      fail(
        `${column.harness}: expected follow-up answer to describe green/teal eyes, got: ${followUpAnswer}`,
      );
    }
    log(
      `${column.harness}: Turn 2 recovered cleanly (${followUpAnswer.length} chars).`,
    );
  }

  log(
    `PASS: all ${COLUMN_COUNT} in-browser harnesses processed the uploaded image, survived mid-turn reload, and recovered cleanly.`,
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
