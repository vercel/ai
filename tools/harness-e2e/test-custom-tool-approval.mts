#!/usr/bin/env node

/*
 * Exercises host tool approvals in `/harness/<id>/weather-approval` of
 * `examples/harness-e2e-next` through a headed agent-browser session:
 *
 * 1. Starts the app's dev server and opens `/harness/<id>/weather-approval`.
 * 2. Sends a prompt asking for the weather in Paris and Tokyo with two parallel
 *    `get_weather` calls, and checks that both calls wait for approval.
 * 3. Approves Paris and verifies the turn does not continue while Tokyo still
 *    waits. Then denies Tokyo and verifies Paris completes with its output and
 *    Tokyo renders as denied in the same assistant message.
 * 4. Sends a second prompt for Reykjavik, approves the single call, and verifies
 *    the turn finishes normally with Reykjavik's temperature.
 *
 * Usage: `./tools/harness-e2e/test-custom-tool-approval.mts [--harness <id>]
 * [--record [path]]`. Must run outside of any sandbox.
 */

import { setTimeout as sleep } from 'node:timers/promises';
import { parseHarnessArg } from './util/harness.mts';
import {
  APPROVAL_REQUEST_TIMEOUT_MS,
  KEEP_OPEN_AFTER_TURN_MS,
  PORT,
  TURN_END_TIMEOUT_MS,
  createE2ERunner,
  fail,
  isPortInUse,
  log,
  waitFor,
  type DomApproval,
  type DomChatState,
} from './util/runner.mts';

const firstPrompt =
  'What is the weather in Paris and in Tokyo? Call the `get_weather` tool for both cities in parallel, in a single response, and do not call any other tool. Then summarize what you learned in one sentence and finish with APPROVAL_OK.';
const secondPrompt =
  'What is the weather in Reykjavik? Call the `get_weather` tool once and no other tool, then answer in one sentence and finish with SECOND_OK.';

const NO_CONTINUATION_CHECK_MS = 3_000;

const runner = createE2ERunner({ name: 'harness-tool-approval' });

function findCityApproval({
  approvals,
  city,
}: {
  approvals: DomApproval[];
  city: string;
}): DomApproval {
  return (
    approvals.find(approval => approval.partText.includes(`(${city})`)) ??
    fail(
      `Expected a pending approval for ${city}, got: ${approvals.map(a => a.partText).join(' | ')}.`,
    )
  );
}

async function waitForApprovals({
  expectedMessages,
  count,
}: {
  expectedMessages: number;
  count: number;
}): Promise<{ state: DomChatState; approvals: DomApproval[] }> {
  return waitFor({
    description: `${count} weather call(s) to wait for approval`,
    timeoutMs: APPROVAL_REQUEST_TIMEOUT_MS,
    check: () => {
      const state = runner.readChatState();
      if (state == null) return;
      if (state.chatErrorText != null) {
        fail(`Chat displayed an error: ${state.chatErrorText}`);
      }
      if (state.messages.length !== expectedMessages) return;
      const last = state.messages.at(-1);
      if (last?.role !== 'assistant') return;
      return !state.inputDisabled && last.approvals.length === count
        ? { state, approvals: last.approvals }
        : undefined;
    },
  });
}

async function waitForFinishedTurn({
  expectedMessages,
  marker,
}: {
  expectedMessages: number;
  marker: string;
}): Promise<DomChatState> {
  return waitFor({
    description: `the turn to finish with ${marker}`,
    timeoutMs: TURN_END_TIMEOUT_MS,
    check: () => {
      const state = runner.readChatState();
      if (state == null) return;
      if (state.chatErrorText != null) {
        fail(`Chat displayed an error: ${state.chatErrorText}`);
      }
      if (state.messages.length !== expectedMessages) return;
      const last = state.messages.at(-1);
      return !state.inputDisabled &&
        !state.loadingSpinner &&
        last?.role === 'assistant' &&
        last.approvals.length === 0 &&
        last.text.includes(marker)
        ? state
        : undefined;
    },
  });
}

async function verify(): Promise<void> {
  const selection = parseHarnessArg({ variant: 'weather-approval' });
  if (await isPortInUse()) {
    fail(
      `Port ${PORT} is already in use. Stop the server listening there first.`,
    );
  }

  await runner.startDevServer();
  runner.openRoute({ routePath: selection.routePath });

  log(`Sending turn 1 prompt on ${selection.harnessId}.`);
  runner.sendPrompt(firstPrompt);

  const { approvals: firstApprovals } = await waitForApprovals({
    expectedMessages: 2,
    count: 2,
  });
  const paris = findCityApproval({ approvals: firstApprovals, city: 'Paris' });
  const tokyo = findCityApproval({ approvals: firstApprovals, city: 'Tokyo' });
  log(
    `Both calls are waiting for approval (Paris=${paris.approvalId}, Tokyo=${tokyo.approvalId}).`,
  );

  log('Approving Paris while Tokyo still waits.');
  runner.respondToApproval({
    approvalId: paris.approvalId,
    response: 'approve',
  });

  await sleep(NO_CONTINUATION_CHECK_MS);
  const midState = runner.readChatState();
  const midLast = midState?.messages.at(-1);
  if (
    midLast == null ||
    midLast.approvals.length !== 1 ||
    midLast.approvals[0]?.approvalId !== tokyo.approvalId
  ) {
    fail(
      `Expected Tokyo (${tokyo.approvalId}) to remain the only pending approval while waiting, got: ${JSON.stringify(midLast?.approvals)}.`,
    );
  }
  log('Turn remained paused while Tokyo awaited a decision.');

  log('Denying Tokyo.');
  runner.respondToApproval({ approvalId: tokyo.approvalId, response: 'deny' });

  const turn1 = await waitForFinishedTurn({
    expectedMessages: 2,
    marker: 'APPROVAL_OK',
  });
  const turn1Assistant = turn1.messages[1];
  if (
    !turn1Assistant.text.includes('Weather in Paris: 12°C') ||
    turn1Assistant.deniedTexts.length === 0
  ) {
    fail(
      `Expected Paris weather output and Tokyo denial in turn 1, got text="${turn1Assistant.text}", denied=${JSON.stringify(turn1Assistant.deniedTexts)}.`,
    );
  }
  log('Turn 1 finished with Paris approved and Tokyo denied.');

  log('Sending turn 2 prompt for Reykjavik.');
  runner.sendPrompt(secondPrompt);

  const { approvals: secondApprovals } = await waitForApprovals({
    expectedMessages: 4,
    count: 1,
  });
  const reykjavik = findCityApproval({
    approvals: secondApprovals,
    city: 'Reykjavik',
  });
  log(`Approving Reykjavik (${reykjavik.approvalId}).`);
  runner.respondToApproval({
    approvalId: reykjavik.approvalId,
    response: 'approve',
  });

  const turn2 = await waitForFinishedTurn({
    expectedMessages: 4,
    marker: 'SECOND_OK',
  });
  const turn2Assistant = turn2.messages[3];
  if (!turn2Assistant.text.includes('Weather in Reykjavik: 3°C')) {
    fail(
      `Expected Reykjavik weather output in turn 2, got: ${turn2Assistant.text}`,
    );
  }
  log('Turn 2 finished with Reykjavik weather output.');

  await sleep(KEEP_OPEN_AFTER_TURN_MS);
}

process.once('SIGINT', () => {
  void runner.cleanUp().finally(() => process.exit(130));
});

try {
  await verify();
  log('PASSED: custom tool approval flow completed cleanly.');
} catch (error) {
  console.error(
    `[verify] FAILED: ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exitCode = 1;
} finally {
  await runner.cleanUp();
  log(`Dev server logs: ${runner.logDir}`);
}
