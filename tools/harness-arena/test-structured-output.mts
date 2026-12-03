#!/usr/bin/env node

/*
 * Exercises the `recipe-structured-output` scenario across four parallel
 * durable HarnessV2 sessions (`fx`, `pi`, `ai-sdk`, `opencode`) in
 * `examples/harness-arena` with a mid-turn server crash:
 *
 * 1. Prompts "Give me a German Gulasch recipe." to all 4 harnesses and waits
 *    for every column to finish streaming a valid recipe JSON rendered in a
 *    `RecipeCard` component (`[data-recipe-card="true"]`).
 * 2. Prompts "Replace the beef with ostrich meat." to all 4 harnesses.
 * 3. Forces a server crash 1 second after submitting the second prompt, then
 *    restarts the dev server, reloads the page, and verifies all 4 columns
 *    recover and finish Turn 2 with a valid recipe JSON mentioning ostrich
 *    meat, rendered in a second `RecipeCard`, and server replays ending with
 *    `finish`.
 * 4. Keeps the browser open for 5s at the end before cleanup.
 *
 * Usage: `./tools/harness-arena/test-structured-output.mts [--record [path]]`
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
const STRUCTURED_OUTPUT_HARNESSES = new Set(['fx', 'ai-sdk']);
const browserSession = `harness-arena-structured-output-${process.pid}`;
const logDir = mkdtempSync(join(tmpdir(), 'harness-arena-structured-output-'));
const scenario = 'recipe-structured-output';
const firstPrompt = 'Give me a German Gulasch recipe.';
const secondPrompt = 'Replace the beef with ostrich meat.';
const CRASH_AFTER_MS = 1_000;
const TURN_TIMEOUT_MS = 240_000;

type RecipeOutput = {
  recipe: {
    name: string;
    ingredients: Array<{
      name: string;
      amount: number;
      unit: 'oz' | 'fl oz' | 'cup' | 'gallon';
    }>;
    steps: string[];
  };
};

const VALID_UNITS = new Set(['oz', 'fl oz', 'cup', 'gallon']);

const devServers: DevServer[] = [];
let browserOpened = false;
const browser = createBrowserRunner({ session: browserSession });
const recording = createBrowserRecording({ runBrowserCommand: browser, log });

function log(message: string): void {
  console.log(`[verify] ${message}`);
}

function parseAndValidateRecipe({
  label,
  text,
}: {
  label: string;
  text: string;
}): RecipeOutput {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    fail(`${label}: expected valid JSON, got: ${text} (${String(error)})`);
  }
  const record = parsed as Partial<RecipeOutput>;
  const recipe = record?.recipe;
  if (
    recipe == null ||
    typeof recipe !== 'object' ||
    typeof recipe.name !== 'string' ||
    recipe.name.trim().length === 0 ||
    !Array.isArray(recipe.ingredients) ||
    recipe.ingredients.length === 0 ||
    !Array.isArray(recipe.steps) ||
    recipe.steps.length === 0
  ) {
    fail(`${label}: JSON did not match the recipe schema: ${text}`);
  }
  for (const ingredient of recipe.ingredients) {
    if (
      typeof ingredient?.name !== 'string' ||
      typeof ingredient?.amount !== 'number' ||
      !VALID_UNITS.has(ingredient?.unit)
    ) {
      fail(
        `${label}: invalid ingredient in recipe JSON: ${JSON.stringify(ingredient)}`,
      );
    }
  }
  return record as RecipeOutput;
}

async function verify(): Promise<void> {
  if (await isPortInUse()) {
    fail(`Port ${PORT} is already in use. Stop that server before running.`);
  }

  const firstServer = await startDevServer({ logDir, devServers, log });

  log(`Opening ${BASE_URL} in the headed browser session ${browserSession}.`);
  browser([...browserLaunchArgs, 'open', BASE_URL]);
  browserOpened = true;
  recording.start();

  setupFourHarnessArena({ runBrowserCommand: browser, scenario, log });

  log(
    `Sending first prompt to all ${COLUMN_COUNT} harnesses: "${firstPrompt}"`,
  );
  sendPrompt({ runBrowserCommand: browser, prompt: firstPrompt });

  const firstCompleted = await waitFor({
    description: `structured-output columns to finish Turn 1 and all ${COLUMN_COUNT} columns to settle`,
    timeoutMs: TURN_TIMEOUT_MS,
    check: () => {
      const state = readArenaState({ runBrowserCommand: browser });
      if (state == null || state.columns.length !== COLUMN_COUNT) {
        return;
      }
      const allSettled = state.columns.every(
        column => !column.turnInProgress && !column.reconnecting,
      );
      if (!allSettled) return;
      const supportedDone = state.columns
        .filter(column => STRUCTURED_OUTPUT_HARNESSES.has(column.harness))
        .every(
          column =>
            column.roles.join(',') === 'user,assistant' &&
            (column.assistantTexts[0]?.trim().length ?? 0) > 0,
        );
      return supportedDone ? state : undefined;
    },
  });

  for (const column of firstCompleted.columns) {
    if (!STRUCTURED_OUTPUT_HARNESSES.has(column.harness)) {
      log(
        `  ${column.harness} Turn 1 settled (structured output not supported${column.alertMessage ? `: ${column.alertMessage}` : ''}).`,
      );
      continue;
    }
    const recipe = parseAndValidateRecipe({
      label: `${column.harness} Turn 1`,
      text: column.assistantTexts[0],
    });
    if (column.recipeCardCount < 1) {
      fail(
        `${column.harness}: expected Turn 1 recipe to render in a RecipeCard.`,
      );
    }
    log(
      `  ${column.harness} Turn 1: "${recipe.recipe.name}" (${recipe.recipe.ingredients.length} ingredients, ${column.recipeCardCount} card(s)).`,
    );
  }

  log(
    `Sending second prompt to all ${COLUMN_COUNT} harnesses: "${secondPrompt}"`,
  );
  sendPrompt({ runBrowserCommand: browser, prompt: secondPrompt });

  log(`Waiting ${CRASH_AFTER_MS}ms before forcing a server crash.`);
  await sleep(CRASH_AFTER_MS);

  log('Clicking Crash.');
  clickCrashButton({ runBrowserCommand: browser });
  await waitForServerCrash({ server: firstServer, label: 'Turn 2 crash' });
  log('The dev server crashed.');

  const secondServer = await startDevServer({ logDir, devServers, log });

  log('Reloading the page.');
  reloadArena({ runBrowserCommand: browser });

  const secondCompleted = await waitFor({
    description: 'structured-output columns to recover and finish Turn 2',
    timeoutMs: TURN_TIMEOUT_MS,
    check: () => {
      const state = readArenaState({ runBrowserCommand: browser });
      if (state == null || state.columns.length !== COLUMN_COUNT) {
        return;
      }
      const allSettled = state.columns.every(
        column => !column.turnInProgress && !column.reconnecting,
      );
      if (!allSettled) return;
      const supportedDone = state.columns
        .filter(column => STRUCTURED_OUTPUT_HARNESSES.has(column.harness))
        .every(
          column =>
            column.roles.join(',') === 'user,assistant,user,assistant' &&
            (column.assistantTexts[1]?.trim().length ?? 0) > 0,
        );
      return supportedDone ? state : undefined;
    },
  });

  const serverLog = readFileSync(secondServer.logPath, 'utf8');
  for (const column of secondCompleted.columns) {
    if (!STRUCTURED_OUTPUT_HARNESSES.has(column.harness)) {
      log(
        `  ${column.harness} Turn 2 settled (structured output not supported${column.alertMessage ? `: ${column.alertMessage}` : ''}).`,
      );
      continue;
    }
    const recipe = parseAndValidateRecipe({
      label: `${column.harness} Turn 2`,
      text: column.assistantTexts[1],
    });
    if (!JSON.stringify(recipe).toLowerCase().includes('ostrich')) {
      fail(
        `${column.harness}: expected Turn 2 recipe to mention ostrich meat, got: ${column.assistantTexts[1]}`,
      );
    }
    if (column.recipeCardCount < 2) {
      fail(
        `${column.harness}: expected both recipes to render in RecipeCard components, found ${column.recipeCardCount}.`,
      );
    }
    if (column.session == null) {
      fail(`${column.harness}: page holds no agent session.`);
    }
    const replayChunks = await readServerReplay({
      harness: column.harness,
      scenario,
      session: column.session,
    });
    if (countChunks({ chunks: replayChunks, type: 'finish' }) !== 1) {
      fail(
        `${column.harness}: durable server replay does not end with finish.`,
      );
    }
    log(
      `  ${column.harness} Turn 2: "${recipe.recipe.name}" (${recipe.recipe.ingredients.length} ingredients, ${column.recipeCardCount} card(s), recovery logged: ${serverLog.includes(column.session.runId)}).`,
    );
  }

  log(
    `Leaving the browser open for ${KEEP_OPEN_AFTER_TURN_MS / 1000}s before closing.`,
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
    `PASSED: recipe-structured-output completed Turn 1, survived a crash during Turn 2, and recovered with ostrich meat across all ${COLUMN_COUNT} harnesses.`,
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
