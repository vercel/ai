#!/usr/bin/env node

/*
 * Verifies end to end that `examples/harness-e2e-next` uploads an image,
 * renders it in the chat content area, sends it to the harness, and answers a
 * follow-up question about the image in the same session:
 *
 * 1. Starts the app's dev server in the background and opens `/harness/<id>/basic`.
 * 2. Uploads `examples/ai-functions/data/comic-cat.png` via the file input and
 *    waits for the upload preview to appear.
 * 3. Sends a prompt asking the harness to describe what is shown in the image.
 * 4. Verifies the image renders in the chat content area (`img[alt="Image
 *    attachment"]`) and the assistant describes the cat.
 * 5. Sends a follow-up question ("What color are the cat's eyes?") and verifies
 *    the agent answers it while the uploaded image remains rendered.
 * 6. Keeps the browser open for 5s before closing it and stopping the dev server.
 *
 * Usage: `./tools/harness-e2e/test-image-input.mts [--harness <id>]
 * [--record [path]]`. Must run outside of any sandbox.
 */

import { join } from 'node:path';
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
  repoRoot,
  waitFor,
} from './util/runner.mts';

const imagePath = join(repoRoot, 'examples/ai-functions/data/comic-cat.png');
const prompt = 'What is shown in this image? Describe it briefly.';
const followUpPrompt = "What color are the cat's eyes?";

const runner = createE2ERunner({ name: 'harness-image-input' });

async function verify(): Promise<void> {
  const selection = parseHarnessArg({ variant: 'basic' });
  if (await isPortInUse()) {
    fail(
      `Port ${PORT} is already in use. Stop the server listening there first.`,
    );
  }

  await runner.startDevServer();
  runner.openRoute({ routePath: selection.routePath });

  log(`Uploading image ${imagePath}.`);
  runner.browser(['upload', 'input[type="file"]', imagePath]);
  runner.browser(['wait', 'img[alt="comic-cat.png"]']);

  log(`Sending prompt on ${selection.harnessId}: ${prompt}`);
  runner.sendPrompt(prompt);

  const firstTurn = await waitFor({
    description: 'the image description turn to finish',
    timeoutMs: TURN_END_TIMEOUT_MS,
    check: () => {
      const state = runner.readChatState();
      if (state == null) return;
      if (state.chatErrorText != null) {
        fail(`Chat displayed an error: ${state.chatErrorText}`);
      }
      const roles = state.messages.map(message => message.role);
      const last = state.messages.at(-1);
      return !state.inputDisabled &&
        !state.loadingSpinner &&
        roles.join(',') === 'user,assistant' &&
        (last?.text.trim().length ?? 0) > 0
        ? state
        : undefined;
    },
  });

  const firstAnswer = firstTurn.messages[1]?.text ?? '';
  if (firstTurn.renderedImageCount < 1) {
    fail('Expected the uploaded image to be rendered in the content area.');
  }
  if (!/\b(cat|kitten|feline)\b/i.test(firstAnswer)) {
    fail(
      `Expected assistant description to mention a cat, got: ${firstAnswer}`,
    );
  }
  log(
    `Received image description (${firstAnswer.length} chars): ${firstAnswer.slice(0, 160)}`,
  );

  log(`Sending follow-up prompt: ${followUpPrompt}`);
  runner.sendPrompt(followUpPrompt);

  const secondTurn = await waitFor({
    description: 'the follow-up turn to finish',
    timeoutMs: TURN_END_TIMEOUT_MS,
    check: () => {
      const state = runner.readChatState();
      if (state == null) return;
      if (state.chatErrorText != null) {
        fail(`Chat displayed an error: ${state.chatErrorText}`);
      }
      const roles = state.messages.map(message => message.role);
      const last = state.messages.at(-1);
      return !state.inputDisabled &&
        !state.loadingSpinner &&
        roles.join(',') === 'user,assistant,user,assistant' &&
        (last?.text.trim().length ?? 0) > 0
        ? state
        : undefined;
    },
  });

  if (secondTurn.renderedImageCount < 1) {
    fail('Expected the uploaded image to remain rendered on turn 2.');
  }
  const followUpAnswer = secondTurn.messages[3]?.text ?? '';
  if (
    !/\b(green|yellow|amber|gold|blue|brown|orange|black)\b/i.test(
      followUpAnswer,
    )
  ) {
    fail(
      `Expected follow-up answer to mention an eye color, got: ${followUpAnswer}`,
    );
  }
  log(
    `Received follow-up answer (${followUpAnswer.length} chars): ${followUpAnswer.slice(0, 160)}`,
  );

  await sleep(KEEP_OPEN_AFTER_TURN_MS);
}

process.once('SIGINT', () => {
  void runner.cleanUp().finally(() => process.exit(130));
});

try {
  await verify();
  log('PASSED: image upload and follow-up question completed cleanly.');
} catch (error) {
  console.error(
    `[verify] FAILED: ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exitCode = 1;
} finally {
  await runner.cleanUp();
  log(`Dev server logs: ${runner.logDir}`);
}
