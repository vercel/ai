#!/usr/bin/env node

/*
 * Exercises host tool approvals across four parallel durable HarnessV2
 * sessions (`fx`, `pi`, `ai-sdk`, `opencode`) in `examples/harness-arena`:
 *
 * 1. Starts the app's dev server with `NEXT_PUBLIC_HARNESS_ARENA_ENABLE_CRASH=1`
 *    and a local World in a fresh temporary directory.
 * 2. Opens the app in a headed `agent-browser` session, adds the 3rd and 4th
 *    columns (`AI SDK`, `OpenCode`), and selects `Weather Tool Approval` in
 *    Settings.
 * 3. Sends a shared prompt asking for the weather in Paris and Tokyo in
 *    parallel. Verifies all 4 columns pause with 2 pending `weather` approvals,
 *    verifies server replays and reload persistence across all 4 columns.
 * 4. Approves Paris on all 4 columns, confirms none continues while Tokyo
 *    waits, then denies Tokyo on all 4 columns and waits for all 4 turns to
 *    finish with `APPROVAL_OK`, verifying Paris output (12°C) and Tokyo denied
 *    in both UI and server replays, plus reload persistence.
 * 5. Sends a second prompt for Reykjavik to all 4 columns, waits for all 4 to
 *    pause on approval, forces a SIGKILL crash, restarts the server, verifies
 *    replays and reload keep the exact approval/toolCall IDs without executing
 *    the tool, approves Reykjavik on all 4 columns, waits for all 4 turns to
 *    finish with `SECOND_OK`, and keeps the browser open for 5s.
 *
 * Usage: `./tools/harness-arena/test-custom-tool-approval.mts [--record [path]]`
 */

import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import {
  BASE_URL,
  countChunks,
  crashDevServer,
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
  type ArenaState,
  type ColumnState,
  type DevServer,
  type UIChunk,
  type WeatherPart,
} from './util/arena-runner.mts';
import { createBrowserRecording } from './util/browser-recording.mts';
import { browserLaunchArgs } from './util/browser-window.mts';

const COLUMN_COUNT = EXPECTED_HARNESSES.length;
const browserSession = `harness-arena-tool-approval-${process.pid}`;
const logDir = mkdtempSync(join(tmpdir(), 'harness-arena-tool-approval-'));
const scenario = 'weather-tool-approval';
const firstPrompt =
  'What is the weather in Paris and in Tokyo? Call the `weather` tool for both cities in parallel, in a single response, and do not call any other tool. Then summarize what you learned in one sentence and finish with APPROVAL_OK.';
const secondPrompt =
  'What is the weather in Reykjavik? Call the `weather` tool once and no other tool, then answer in one sentence and finish with SECOND_OK.';

const APPROVAL_REQUEST_TIMEOUT_MS = 180_000;
const TURN_END_TIMEOUT_MS = 240_000;
const NO_CONTINUATION_CHECK_MS = 3_000;

const devServers: DevServer[] = [];
let browserOpened = false;
const browser = createBrowserRunner({ session: browserSession });
const recording = createBrowserRecording({ runBrowserCommand: browser, log });

function log(message: string): void {
  console.log(`[verify] ${message}`);
}

function findCityPart({
  column,
  city,
}: {
  column: ColumnState;
  city: string;
}): WeatherPart {
  return (
    column.weatherParts.find(part => part.input?.city === city) ??
    fail(
      `${column.harness}: expected a weather call for ${city}, got: ${column.weatherParts.map(part => part.input?.city).join(', ')}.`,
    )
  );
}

async function waitForAllApprovalRequests({
  count,
}: {
  count: number;
}): Promise<ArenaState> {
  const state = await waitFor({
    description: `all ${COLUMN_COUNT} columns to have ${count} weather call(s) waiting for approval`,
    timeoutMs: APPROVAL_REQUEST_TIMEOUT_MS,
    check: () => {
      const current = readArenaState({ runBrowserCommand: browser });
      if (current == null || current.columns.length !== COLUMN_COUNT) {
        return;
      }
      return current.columns.every(
        column =>
          !column.turnInProgress &&
          column.weatherParts.length === count &&
          column.weatherParts.every(
            part => part.state === 'approval-requested',
          ) &&
          column.approveButtons === count,
      )
        ? current
        : undefined;
    },
  });
  return state;
}

async function waitForAllFinished({
  marker,
}: {
  marker: string;
}): Promise<ArenaState> {
  return waitFor({
    description: `all ${COLUMN_COUNT} columns to finish with ${marker}`,
    timeoutMs: TURN_END_TIMEOUT_MS,
    check: () => {
      const current = readArenaState({ runBrowserCommand: browser });
      if (current == null || current.columns.length !== COLUMN_COUNT) {
        return;
      }
      return current.columns.every(
        column =>
          !column.turnInProgress && column.assistantText.includes(marker),
      )
        ? current
        : undefined;
    },
  });
}

async function verify(): Promise<void> {
  if (await isPortInUse()) {
    fail(`Port ${PORT} is already in use. Stop the server listening there.`);
  }

  const server = await startDevServer({ logDir, devServers, log });

  log(`Opening ${BASE_URL} in the headed browser session ${browserSession}.`);
  browser([...browserLaunchArgs, 'open', BASE_URL]);
  browserOpened = true;
  recording.start();

  setupFourHarnessArena({ runBrowserCommand: browser, scenario, log });

  log('Sending the Paris + Tokyo prompt to fx, pi, ai-sdk, and opencode.');
  sendPrompt({ runBrowserCommand: browser, prompt: firstPrompt });

  const waiting = await waitForAllApprovalRequests({ count: 2 });
  log(
    `All ${COLUMN_COUNT} columns paused with 2 weather approval requests each.`,
  );

  for (const column of waiting.columns) {
    findCityPart({ column, city: 'Paris' });
    findCityPart({ column, city: 'Tokyo' });
    const session =
      column.session ?? fail(`${column.harness}: missing session.`);
    const replay = await readServerReplay({
      harness: column.harness,
      scenario,
      session,
    });
    if (
      countChunks({ chunks: replay, type: 'tool-approval-request' }) !== 2 ||
      countChunks({ chunks: replay, type: 'finish' }) !== 1 ||
      countChunks({ chunks: replay, type: 'tool-output-available' }) !== 0 ||
      countChunks({ chunks: replay, type: 'tool-output-denied' }) !== 0
    ) {
      fail(
        `${column.harness}: server replay of waiting turn unexpected: ${replay.map(chunk => chunk.type).join(', ')}.`,
      );
    }
  }
  log(`Server replays verified for all ${COLUMN_COUNT} columns.`);

  reloadArena({ runBrowserCommand: browser });
  const reloadedWaiting = readArenaStateOrFail({ runBrowserCommand: browser });
  for (let i = 0; i < waiting.columns.length; i++) {
    if (
      JSON.stringify(reloadedWaiting.columns[i].weatherParts) !==
        JSON.stringify(waiting.columns[i].weatherParts) ||
      reloadedWaiting.columns[i].approveButtons !== 2
    ) {
      fail(
        `${waiting.columns[i].harness}: reload changed pending approval requests.`,
      );
    }
  }
  log(
    `Page reload preserved all pending approvals across all ${COLUMN_COUNT} columns.`,
  );

  log(`Approving Paris across all ${COLUMN_COUNT} columns.`);
  for (const column of waiting.columns) {
    respondToApproval({
      runBrowserCommand: browser,
      part: findCityPart({ column, city: 'Paris' }),
      response: 'approve',
    });
  }
  await sleep(NO_CONTINUATION_CHECK_MS);
  const partial = readArenaStateOrFail({ runBrowserCommand: browser });
  for (const column of partial.columns) {
    const states = Object.fromEntries(
      column.weatherParts.map(part => [part.input?.city, part.state]),
    );
    if (
      column.turnInProgress ||
      states.Paris !== 'approval-responded' ||
      states.Tokyo !== 'approval-requested'
    ) {
      fail(
        `${column.harness}: turn must wait while Tokyo is unresolved (${JSON.stringify(states)}).`,
      );
    }
  }
  log(`All ${COLUMN_COUNT} columns wait while Tokyo still needs a response.`);

  log(`Denying Tokyo across all ${COLUMN_COUNT} columns.`);
  for (const column of waiting.columns) {
    respondToApproval({
      runBrowserCommand: browser,
      part: findCityPart({ column, city: 'Tokyo' }),
      response: 'deny',
    });
  }

  const finished = await waitForAllFinished({ marker: 'APPROVAL_OK' });
  for (let i = 0; i < finished.columns.length; i++) {
    const column = finished.columns[i];
    const origParis = findCityPart({
      column: waiting.columns[i],
      city: 'Paris',
    });
    const origTokyo = findCityPart({
      column: waiting.columns[i],
      city: 'Tokyo',
    });
    const doneParis = findCityPart({ column, city: 'Paris' });
    const doneTokyo = findCityPart({ column, city: 'Tokyo' });
    if (
      column.roles.join(',') !== 'user,assistant' ||
      doneParis.toolCallId !== origParis.toolCallId ||
      doneParis.state !== 'output-available' ||
      doneParis.output?.celsius !== 12 ||
      doneTokyo.toolCallId !== origTokyo.toolCallId ||
      doneTokyo.state !== 'output-denied'
    ) {
      fail(
        `${column.harness}: unexpected finished weather parts: ${JSON.stringify(column.weatherParts)}.`,
      );
    }
    const replay = await readServerReplay({
      harness: column.harness,
      scenario,
      session: column.session!,
    });
    if (
      countChunks({ chunks: replay, type: 'finish' }) !== 1 ||
      countChunks({
        chunks: replay,
        type: 'tool-output-available',
        toolCallId: origParis.toolCallId,
      }) !== 1 ||
      countChunks({
        chunks: replay,
        type: 'tool-output-denied',
        toolCallId: origTokyo.toolCallId,
      }) !== 1
    ) {
      fail(`${column.harness}: finished server replay mismatch.`);
    }
  }
  log(
    `All ${COLUMN_COUNT} columns finished with Paris approved (12°C) and Tokyo denied.`,
  );

  reloadArena({ runBrowserCommand: browser });
  const reloadedFinished = readArenaStateOrFail({ runBrowserCommand: browser });
  for (let i = 0; i < finished.columns.length; i++) {
    if (
      JSON.stringify(reloadedFinished.columns[i].weatherParts) !==
        JSON.stringify(finished.columns[i].weatherParts) ||
      reloadedFinished.columns[i].approveButtons !== 0
    ) {
      fail(`${finished.columns[i].harness}: reload changed finished turn.`);
    }
  }

  log(`Sending the Reykjavik prompt to all ${COLUMN_COUNT} columns.`);
  sendPrompt({ runBrowserCommand: browser, prompt: secondPrompt });
  const secondWaiting = await waitForAllApprovalRequests({ count: 1 });
  const secondWaitingReplays = await Promise.all(
    secondWaiting.columns.map(column =>
      readServerReplay({
        harness: column.harness,
        scenario,
        session: column.session!,
      }),
    ),
  );

  log(
    `Forcing a SIGKILL crash while all ${COLUMN_COUNT} columns wait for Reykjavik approval.`,
  );
  await crashDevServer({ server });
  await startDevServer({ logDir, devServers, log });

  const approvalRequests = (chunks: UIChunk[]) =>
    chunks
      .filter(chunk => chunk.type === 'tool-approval-request')
      .map(({ approvalId, toolCallId }) => ({ approvalId, toolCallId }));

  for (let i = 0; i < secondWaiting.columns.length; i++) {
    const column = secondWaiting.columns[i];
    const recoveredReplay = await readServerReplay({
      harness: column.harness,
      scenario,
      session: column.session!,
    });
    if (
      approvalRequests(recoveredReplay).length !== 1 ||
      JSON.stringify(approvalRequests(recoveredReplay)) !==
        JSON.stringify(approvalRequests(secondWaitingReplays[i])) ||
      countChunks({
        chunks: recoveredReplay,
        type: 'tool-output-available',
      }) !== 0
    ) {
      fail(
        `${column.harness}: server replay after crash altered pending Reykjavik approval.`,
      );
    }
  }

  reloadArena({ runBrowserCommand: browser });
  const recovered = await waitForAllApprovalRequests({ count: 1 });
  for (let i = 0; i < secondWaiting.columns.length; i++) {
    if (
      JSON.stringify(recovered.columns[i].session) !==
        JSON.stringify(secondWaiting.columns[i].session) ||
      recovered.columns[i].roles.join(',') !==
        'user,assistant,user,assistant' ||
      JSON.stringify(recovered.columns[i].weatherParts) !==
        JSON.stringify(secondWaiting.columns[i].weatherParts)
    ) {
      fail(
        `${secondWaiting.columns[i].harness}: reload after crash changed pending Reykjavik approval.`,
      );
    }
  }
  log(
    `All ${COLUMN_COUNT} columns preserved pending Reykjavik approvals after crash + reload.`,
  );

  log(`Approving Reykjavik across all ${COLUMN_COUNT} columns.`);
  for (const column of recovered.columns) {
    respondToApproval({
      runBrowserCommand: browser,
      part: findCityPart({ column, city: 'Reykjavik' }),
      response: 'approve',
    });
  }

  const secondFinished = await waitForAllFinished({ marker: 'SECOND_OK' });
  for (const column of secondFinished.columns) {
    const doneReykjavik = findCityPart({ column, city: 'Reykjavik' });
    if (
      column.roles.join(',') !== 'user,assistant,user,assistant' ||
      doneReykjavik.state !== 'output-available' ||
      doneReykjavik.output?.celsius !== 3
    ) {
      fail(
        `${column.harness}: expected approved Reykjavik output (3°C), got ${JSON.stringify(column.weatherParts)}.`,
      );
    }
  }

  log(
    `All ${COLUMN_COUNT} columns completed Reykjavik approval after crash. Keeping the browser open for ${KEEP_OPEN_AFTER_TURN_MS / 1000}s.`,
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
    `PASSED: host tool approvals survived a crash and completed across all ${COLUMN_COUNT} harnesses.`,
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
