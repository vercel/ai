#!/usr/bin/env node

/*
 * Exercises the `recipe-structured-output` scenario across three parallel
 * in-browser durable HarnessV2 sessions (`fx`, `pi`, `ai-sdk`) in
 * `examples/harness-arena-in-browser`:
 *   1. Turn 1: asks for a German Gulasch recipe and validates structured JSON
 *      + RecipeCard rendering on `fx` and `ai-sdk` (allowing `pi`, which does
 *      not support structured output, to settle).
 *   2. Turn 2: asks to replace beef with ostrich meat, reloads the browser tab
 *      1 second into the turn, and verifies recovery and updated RecipeCard
 *      rendering.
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

const TURN_TIMEOUT_MS = 240_000;
const RELOAD_DELAY_MS = 1_000;
const COLUMN_COUNT = EXPECTED_HARNESSES.length;
const STRUCTURED_OUTPUT_HARNESSES = new Set<string>(['fx', 'ai-sdk']);
const VALID_UNITS = new Set(['oz', 'fl oz', 'cup', 'gallon']);

const FIRST_PROMPT = 'Give me a German Gulasch recipe.';
const SECOND_PROMPT = 'Replace the beef with ostrich meat.';

const browserSession = `harness-arena-in-browser-structured-output-${process.pid}`;
const logDir = mkdtempSync(
  join(tmpdir(), 'harness-arena-in-browser-structured-output-'),
);
const devServers: DevServer[] = [];
const browser = createBrowserRunner({ session: browserSession });
const recording = createBrowserRecording({ runBrowserCommand: browser, log });
let browserOpened = false;

function log(message: string): void {
  console.log(`[verify] ${message}`);
}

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

function parseAndValidateRecipe({
  text,
  label,
}: {
  text: string;
  label: string;
}): RecipeOutput {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    fail(
      `${label}: assistant text is not valid JSON (${error instanceof Error ? error.message : String(error)}).\nText: ${text.slice(0, 300)}`,
    );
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
      ingredient.name.trim().length === 0 ||
      typeof ingredient?.amount !== 'number' ||
      !Number.isFinite(ingredient.amount) ||
      typeof ingredient?.unit !== 'string' ||
      !VALID_UNITS.has(ingredient.unit)
    ) {
      fail(`${label}: invalid ingredient ${JSON.stringify(ingredient)}.`);
    }
  }
  if (
    recipe.steps.some(
      step => typeof step !== 'string' || step.trim().length === 0,
    )
  ) {
    fail(`${label}: recipe.steps must contain non-empty strings.`);
  }
  return record as RecipeOutput;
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
    scenario: 'recipe-structured-output',
    log,
  });

  log(`Sending Turn 1 recipe prompt to all ${COLUMN_COUNT} harnesses.`);
  sendPrompt({ runBrowserCommand: browser, prompt: FIRST_PROMPT });

  const firstCompleted = await waitFor({
    description: `structured-output columns to finish Turn 1 with a recipe card`,
    timeoutMs: TURN_TIMEOUT_MS,
    check: () => {
      const state = readArenaState({ runBrowserCommand: browser });
      if (state == null || state.columns.length !== COLUMN_COUNT) {
        return;
      }
      const allSettled = state.columns.every(column => {
        if (STRUCTURED_OUTPUT_HARNESSES.has(column.harness)) {
          return (
            !column.turnInProgress &&
            column.roles.at(-1) === 'assistant' &&
            column.assistantTextLength > 0 &&
            column.recipeCardCount >= 1
          );
        }
        return !column.turnInProgress;
      });
      return allSettled ? state : undefined;
    },
  });

  for (const column of firstCompleted.columns) {
    if (!STRUCTURED_OUTPUT_HARNESSES.has(column.harness)) {
      log(
        `${column.harness}: Turn 1 settled without structured output (expected constraint; alert=${column.alertMessage ?? 'none'}).`,
      );
      continue;
    }
    if (column.alertMessage != null) {
      fail(`${column.harness}: unexpected alert: ${column.alertMessage}`);
    }
    const parsed = parseAndValidateRecipe({
      text: column.assistantText,
      label: `${column.harness} Turn 1`,
    });
    log(
      `${column.harness}: Turn 1 passed ("${parsed.recipe.name}", ${parsed.recipe.ingredients.length} ingredients, ${parsed.recipe.steps.length} steps, ${column.recipeCardCount} card).`,
    );
  }

  log(`Sending Turn 2 follow-up prompt ("${SECOND_PROMPT}").`);
  sendPrompt({ runBrowserCommand: browser, prompt: SECOND_PROMPT });

  await sleep(RELOAD_DELAY_MS);
  log('Reloading the browser tab mid-turn during Turn 2.');
  reloadArena({ runBrowserCommand: browser });

  const secondCompleted = await waitFor({
    description: `structured-output columns to recover and finish Turn 2`,
    timeoutMs: TURN_TIMEOUT_MS,
    check: () => {
      const state = readArenaState({ runBrowserCommand: browser });
      if (state == null || state.columns.length !== COLUMN_COUNT) {
        return;
      }
      const allSettled = state.columns.every(column => {
        if (STRUCTURED_OUTPUT_HARNESSES.has(column.harness)) {
          return (
            !column.turnInProgress &&
            column.assistantTexts.length >= 2 &&
            column.assistantTexts[1].length > 0 &&
            column.recipeCardCount >= 2
          );
        }
        return !column.turnInProgress;
      });
      return allSettled ? state : undefined;
    },
  });

  for (const column of secondCompleted.columns) {
    if (!STRUCTURED_OUTPUT_HARNESSES.has(column.harness)) {
      log(`${column.harness}: Turn 2 settled (expected constraint).`);
      continue;
    }
    if (column.alertMessage != null) {
      fail(`${column.harness}: unexpected alert: ${column.alertMessage}`);
    }
    const secondRecipe = parseAndValidateRecipe({
      text: column.assistantTexts[1],
      label: `${column.harness} Turn 2`,
    });
    const combined = JSON.stringify(secondRecipe).toLowerCase();
    if (!combined.includes('ostrich')) {
      fail(
        `${column.harness}: Turn 2 recipe did not include ostrich: ${JSON.stringify(secondRecipe)}`,
      );
    }
    log(
      `${column.harness}: Turn 2 passed ("${secondRecipe.recipe.name}", ${secondRecipe.recipe.ingredients.length} ingredients, ${column.recipeCardCount} cards).`,
    );
  }

  log(
    'PASS: in-browser structured output harnesses rendered RecipeCards across Turn 1 and Turn 2 with mid-turn tab reload recovery.',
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
