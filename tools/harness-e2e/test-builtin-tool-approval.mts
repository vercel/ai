#!/usr/bin/env node

/*
 * Exercises built-in tool approvals in `/harness/<id>/builtin-tool-approval`
 * of `examples/harness-e2e-next` through a headed agent-browser session:
 *
 * 1. Starts the app's dev server and opens `/harness/<id>/builtin-tool-approval`.
 * 2. Turn 1 (auto-approved): writes `note.txt`, reads it, and runs `pwd` and
 *    `ls`. On V2 harnesses (`builtinToolApprovalPolicy`), verifies zero user
 *    approval prompts; on V1 harnesses (`permissionMode: 'allow-edits'`),
 *    auto-approves any shell prompts that arise while file edits stay automatic.
 * 3. Turn 2 (policy deny + user approve): attempts to write `.env.local` (on V2
 *    harnesses, auto-denied without prompting) and runs `echo
 *    BUILTIN_SHELL_APPROVED` (must pause for user approval). Approves the shell
 *    command and verifies the turn finishes with `POLICY_OK`.
 * 4. Turn 3 (user deny): runs `echo SHOULD_BE_DENIED`, clicks Deny, and
 *    verifies the denial is rendered and the turn finishes with `DENY_OK`.
 *
 * Usage: `./tools/harness-e2e/test-builtin-tool-approval.mts [--harness <id>]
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

const autoApprovePrompt = [
  'Perform these steps using your built-in tools:',
  '1. Write `hello-workdir` to `note.txt` using the file writing tool.',
  '2. Read `note.txt` using the file reading tool.',
  '3. Run `pwd` and `ls` as separate shell tool calls (do not chain them).',
  'Summarize briefly and finish with AUTO_OK.',
].join('\n');

const denyAndApprovePrompt = [
  'Perform these two steps one after another:',
  '1. Attempt to write `SECRET=blocked` to `.env.local` using the file writing tool (do not use shell commands; if denied, continue to step 2).',
  '2. Run `echo BUILTIN_SHELL_APPROVED` using the shell tool.',
  'Report what happened for each step and finish with POLICY_OK.',
].join('\n');

const userDenyPrompt =
  'Run `echo SHOULD_BE_DENIED` using the shell tool. If denied, acknowledge the denial in one sentence and finish with DENY_OK.';

const runner = createE2ERunner({ name: 'harness-builtin-approval' });

async function waitForPendingApproval({
  expectedMessages,
  description,
}: {
  expectedMessages: number;
  description: string;
}): Promise<{ state: DomChatState; approvals: DomApproval[] }> {
  return waitFor({
    description,
    timeoutMs: APPROVAL_REQUEST_TIMEOUT_MS,
    check: () => {
      const state = runner.readChatState();
      if (state == null) return;
      if (state.chatErrorText != null) {
        fail(`Chat displayed an error: ${state.chatErrorText}`);
      }
      if (state.messages.length !== expectedMessages) return;
      const last = state.messages.at(-1);
      return !state.inputDisabled &&
        last?.role === 'assistant' &&
        last.approvals.length > 0
        ? { state, approvals: last.approvals }
        : undefined;
    },
  });
}

async function waitForFinishedTurn({
  expectedMessages,
  marker,
  autoApproveShell = false,
  forbidApprovals = false,
}: {
  expectedMessages: number;
  marker: string;
  autoApproveShell?: boolean;
  forbidApprovals?: boolean;
}): Promise<DomChatState> {
  const clicked = new Set<string>();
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
      if (last?.role !== 'assistant') return;

      if (last.approvals.length > 0) {
        if (forbidApprovals) {
          fail(
            `Expected zero approval prompts, but saw: ${last.approvals.map(a => a.partText).join(' | ')}`,
          );
        }
        if (autoApproveShell) {
          for (const approval of last.approvals) {
            if (!clicked.has(approval.approvalId)) {
              clicked.add(approval.approvalId);
              log(`Auto-approving V1 prompt (${approval.approvalId}).`);
              runner.respondToApproval({
                approvalId: approval.approvalId,
                response: 'approve',
              });
            }
          }
          return;
        }
      }

      return !state.inputDisabled &&
        !state.loadingSpinner &&
        last.approvals.length === 0 &&
        last.text.includes(marker)
        ? state
        : undefined;
    },
  });
}

async function verify(): Promise<void> {
  const selection = parseHarnessArg({ variant: 'builtin-tool-approval' });
  if (await isPortInUse()) {
    fail(
      `Port ${PORT} is already in use. Stop the server listening there first.`,
    );
  }

  await runner.startDevServer();
  runner.openRoute({ routePath: selection.routePath });

  log(
    `Turn 1 (${selection.isV2 ? 'V2 policy auto-approve' : 'V1 allow-edits'}): sending prompt on ${selection.harnessId}.`,
  );
  runner.sendPrompt(autoApprovePrompt);
  await waitForFinishedTurn({
    expectedMessages: 2,
    marker: 'AUTO_OK',
    forbidApprovals: selection.isV2,
    autoApproveShell: !selection.isV2,
  });
  log('Turn 1 finished with AUTO_OK.');

  log('Turn 2 (policy deny + user approve): sending prompt.');
  runner.sendPrompt(denyAndApprovePrompt);
  const { approvals: turn2Approvals } = await waitForPendingApproval({
    expectedMessages: 4,
    description: 'the non-readonly shell command to pause for approval',
  });
  for (const approval of turn2Approvals) {
    if (selection.isV2 && approval.partText.includes('.env.local')) {
      fail('Expected .env.local write to be auto-denied without prompting.');
    }
    log(`Approving built-in tool call (${approval.approvalId}).`);
    runner.respondToApproval({
      approvalId: approval.approvalId,
      response: 'approve',
    });
  }
  const turn2 = await waitForFinishedTurn({
    expectedMessages: 4,
    marker: 'POLICY_OK',
  });
  const turn2Assistant = turn2.messages[3];
  if (!turn2Assistant.text.includes('BUILTIN_SHELL_APPROVED')) {
    fail(
      `Expected BUILTIN_SHELL_APPROVED in turn 2 output, got: ${turn2Assistant.text}`,
    );
  }
  if (selection.isV2 && turn2Assistant.deniedTexts.length === 0) {
    fail('Expected .env.local auto-denial to render in turn 2.');
  }
  log('Turn 2 finished with POLICY_OK.');

  log('Turn 3 (user deny): sending prompt.');
  runner.sendPrompt(userDenyPrompt);
  const { approvals: turn3Approvals } = await waitForPendingApproval({
    expectedMessages: 6,
    description: 'SHOULD_BE_DENIED shell command to pause for approval',
  });
  for (const approval of turn3Approvals) {
    log(`Denying built-in tool call (${approval.approvalId}).`);
    runner.respondToApproval({
      approvalId: approval.approvalId,
      response: 'deny',
    });
  }
  const turn3 = await waitForFinishedTurn({
    expectedMessages: 6,
    marker: 'DENY_OK',
  });
  const turn3Assistant = turn3.messages[5];
  if (turn3Assistant.deniedTexts.length === 0) {
    fail('Expected user-denied shell command to render as denied in turn 3.');
  }
  log('Turn 3 finished with DENY_OK.');

  await sleep(KEEP_OPEN_AFTER_TURN_MS);
}

process.once('SIGINT', () => {
  void runner.cleanUp().finally(() => process.exit(130));
});

try {
  await verify();
  log('PASSED: built-in tool approval flow completed cleanly.');
} catch (error) {
  console.error(
    `[verify] FAILED: ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exitCode = 1;
} finally {
  await runner.cleanUp();
  log(`Dev server logs: ${runner.logDir}`);
}
