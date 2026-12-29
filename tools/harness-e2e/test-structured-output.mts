#!/usr/bin/env node

/*
 * Exercises `/harness/<id>/recipe-structured-output` in
 * `examples/harness-e2e-next` through a headed agent-browser session:
 *
 * 1. Prompts "Give me a German Gulasch recipe." and validates the structured
 *    JSON recipe rendered inside a code block.
 * 2. Prompts "Replace the beef with ostrich meat." and validates the updated
 *    structured JSON recipe mentions ostrich meat.
 *
 * Usage: `./tools/harness-e2e/test-structured-output.mts [--harness <id>]
 * [--record [path]]`. Must run outside of any sandbox.
 */

import { setTimeout as sleep } from 'node:timers/promises';
import { parseHarnessArg } from './util/harness.mts';
import {
  KEEP_OPEN_AFTER_TURN_MS,
  PORT,
  TURN_END_TIMEOUT_MS,
  createE2ERunner,
  fail,
  isPortInUse,
  log,
  waitFor,
} from './util/runner.mts';

const firstPrompt = 'Give me a German Gulasch recipe.';
const secondPrompt = 'Replace the beef with ostrich meat.';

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

const runner = createE2ERunner({ name: 'harness-structured-output' });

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

async function waitForTurn({
  expectedMessages,
  description,
}: {
  expectedMessages: number;
  description: string;
}) {
  return waitFor({
    description,
    timeoutMs: TURN_END_TIMEOUT_MS,
    check: () => {
      const state = runner.readChatState();
      if (state == null) return;
      if (state.chatErrorText != null) {
        fail(`Chat displayed an error: ${state.chatErrorText}`);
      }
      const last = state.messages.at(-1);
      return !state.inputDisabled &&
        !state.loadingSpinner &&
        state.messages.length === expectedMessages &&
        last?.role === 'assistant' &&
        last.codeBlocks.length > 0
        ? state
        : undefined;
    },
  });
}

async function verify(): Promise<void> {
  const selection = parseHarnessArg({ variant: 'recipe-structured-output' });
  if (await isPortInUse()) {
    fail(
      `Port ${PORT} is already in use. Stop the server listening there first.`,
    );
  }

  await runner.startDevServer();
  runner.openRoute({ routePath: selection.routePath });

  log(`Sending first prompt on ${selection.harnessId}: "${firstPrompt}"`);
  runner.sendPrompt(firstPrompt);

  const firstCompleted = await waitForTurn({
    expectedMessages: 2,
    description: 'the first structured output turn to finish',
  });
  if (!firstCompleted.heading.includes('Recipe Structured Output')) {
    fail(`Unexpected page heading: ${firstCompleted.heading}`);
  }
  const firstJson = firstCompleted.messages[1].codeBlocks.at(-1) ?? '';
  const firstRecipe = parseAndValidateRecipe({
    label: 'Turn 1',
    text: firstJson,
  });
  log(
    `Turn 1 completed with recipe "${firstRecipe.recipe.name}" (${firstRecipe.recipe.ingredients.length} ingredients).`,
  );

  log(`Sending second prompt: "${secondPrompt}"`);
  runner.sendPrompt(secondPrompt);

  const secondCompleted = await waitForTurn({
    expectedMessages: 4,
    description: 'the second structured output turn to finish',
  });
  const secondJson = secondCompleted.messages[3].codeBlocks.at(-1) ?? '';
  const secondRecipe = parseAndValidateRecipe({
    label: 'Turn 2',
    text: secondJson,
  });
  if (!/ostrich/i.test(secondJson)) {
    fail(`Expected Turn 2 recipe to mention ostrich meat, got: ${secondJson}`);
  }
  log(
    `Turn 2 completed with recipe "${secondRecipe.recipe.name}" (${secondRecipe.recipe.ingredients.length} ingredients).`,
  );

  await sleep(KEEP_OPEN_AFTER_TURN_MS);
}

process.once('SIGINT', () => {
  void runner.cleanUp().finally(() => process.exit(130));
});

try {
  await verify();
  log(
    'PASSED: recipe-structured-output returned valid JSON recipes across both turns.',
  );
} catch (error) {
  console.error(
    `[verify] FAILED: ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exitCode = 1;
} finally {
  await runner.cleanUp();
  log(`Dev server logs: ${runner.logDir}`);
}
