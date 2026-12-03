#!/usr/bin/env node

/*
 * Exercises the `mcp-context7` scenario across three parallel in-browser
 * durable HarnessV2 sessions (`fx`, `pi`, `ai-sdk`) in
 * `examples/harness-arena-in-browser`:
 *   1. Turn 1: resolves the React library ID and queries useEffect cleanup
 *      docs via Context7 MCP tools on `fx` and `ai-sdk` (allowing `pi`, whose
 *      MCP runtime is Node-only, to settle).
 *   2. Turn 2: resolves Next.js and queries App Router caching docs, reloads
 *      the browser tab once an in-flight `query-docs` call starts, and
 *      verifies recovery.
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

const COLUMN_COUNT = EXPECTED_HARNESSES.length;
const MCP_HARNESSES = new Set<string>(['fx', 'ai-sdk']);
const TURN_TIMEOUT_MS = 240_000;
const RELOAD_OBSERVE_TIMEOUT_MS = 90_000;
const NORMAL_PROMPT =
  'Use only Context7 MCP tools. First resolve the React library ID. After receiving its result, query the React docs for useEffect cleanup. Summarize in two sentences and finish with MCP_OK.';
const CRASH_PROMPT =
  'Use fresh Context7 MCP calls: first resolve the Next.js library ID, then after receiving its result query its docs for App Router caching. If a tool is interrupted, do not retry it or call another tool; report that it was interrupted and finish with MCP_RECOVERED.';

const browserSession = `harness-arena-in-browser-mcp-context7-${process.pid}`;
const logDir = mkdtempSync(
  join(tmpdir(), 'harness-arena-in-browser-mcp-context7-'),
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
    scenario: 'mcp-context7',
    log,
  });

  log(
    `Sending Turn 1 Context7 lookup + docs prompt to all ${COLUMN_COUNT} harnesses.`,
  );
  sendPrompt({ runBrowserCommand: browser, prompt: NORMAL_PROMPT });

  const normal = await waitFor({
    description: 'MCP-capable columns to finish Turn 1 with MCP_OK',
    timeoutMs: TURN_TIMEOUT_MS,
    check: () => {
      const state = readArenaState({ runBrowserCommand: browser });
      if (state == null || state.columns.length !== COLUMN_COUNT) {
        return;
      }
      return state.columns.every(column => {
        if (MCP_HARNESSES.has(column.harness)) {
          return (
            !column.turnInProgress &&
            column.roles.at(-1) === 'assistant' &&
            column.assistantText.includes('MCP_OK')
          );
        }
        return !column.turnInProgress;
      })
        ? state
        : undefined;
    },
  });

  for (const column of normal.columns) {
    if (!MCP_HARNESSES.has(column.harness)) {
      log(
        `${column.harness}: Turn 1 settled without MCP (expected browser constraint; alert=${column.alertMessage ?? 'none'}).`,
      );
      continue;
    }
    if (column.alertMessage != null) {
      fail(`${column.harness}: unexpected alert: ${column.alertMessage}`);
    }
    if (column.tools.some(part => part.type !== 'dynamic-tool')) {
      fail(
        `${column.harness}: MCP tools must render as dynamic tools without static duplicates.`,
      );
    }
    if (
      !column.tools.some(part =>
        /resolve[-_]library[-_]id/.test(part.toolName ?? ''),
      ) ||
      !column.tools.some(part => /query[-_]docs/.test(part.toolName ?? '')) ||
      column.tools.some(
        part => part.state !== 'output-available' || part.output == null,
      )
    ) {
      fail(
        `${column.harness}: expected completed resolve-library-id and query-docs MCP tool calls, got ${JSON.stringify(column.tools)}.`,
      );
    }
    log(
      `${column.harness}: Turn 1 passed with ${column.tools.length} dynamic MCP tool calls.`,
    );
  }

  log('Reloading to verify completed Context7 MCP results persist.');
  reloadArena({ runBrowserCommand: browser });
  const reloaded = await waitFor({
    description: 'Turn 1 MCP results to restore after reload',
    timeoutMs: 30_000,
    check: () => {
      const state = readArenaState({ runBrowserCommand: browser });
      if (state == null || state.columns.length !== COLUMN_COUNT) {
        return;
      }
      return state.columns.every(
        column =>
          !MCP_HARNESSES.has(column.harness) ||
          column.assistantText.includes('MCP_OK'),
      )
        ? state
        : undefined;
    },
  });

  for (const column of reloaded.columns) {
    if (!MCP_HARNESSES.has(column.harness)) continue;
    const before = normal.columns.find(
      item => item.columnId === column.columnId,
    );
    if (JSON.stringify(column.tools) !== JSON.stringify(before?.tools)) {
      fail(`${column.harness}: reload changed the completed MCP tool results.`);
    }
  }

  log(`Sending Turn 2 Context7 crash prompt to all ${COLUMN_COUNT} harnesses.`);
  sendPrompt({ runBrowserCommand: browser, prompt: CRASH_PROMPT });

  await waitFor({
    description:
      'at least one MCP column to start an in-flight query-docs call',
    timeoutMs: RELOAD_OBSERVE_TIMEOUT_MS,
    pollIntervalMs: 100,
    check: () => {
      const state = readArenaState({ runBrowserCommand: browser });
      if (state == null || state.columns.length !== COLUMN_COUNT) {
        return;
      }
      const hasInFlightDocs = state.columns.some(
        column =>
          MCP_HARNESSES.has(column.harness) &&
          column.tools.some(
            part =>
              /query[-_]docs/.test(part.toolName ?? '') &&
              part.state === 'input-available',
          ),
      );
      return hasInFlightDocs ? state : undefined;
    },
  });

  await sleep(150);
  log('Reloading the browser tab while Context7 query-docs is in flight.');
  reloadArena({ runBrowserCommand: browser });

  const recovered = await waitFor({
    description: 'MCP-capable columns to recover and finish Turn 2',
    timeoutMs: TURN_TIMEOUT_MS,
    check: () => {
      const state = readArenaState({ runBrowserCommand: browser });
      if (state == null || state.columns.length !== COLUMN_COUNT) {
        return;
      }
      return state.columns.every(column => {
        if (MCP_HARNESSES.has(column.harness)) {
          return (
            !column.turnInProgress &&
            column.roles.join(',') === 'user,assistant,user,assistant' &&
            column.assistantTextLength > 0
          );
        }
        return !column.turnInProgress;
      })
        ? state
        : undefined;
    },
  });

  for (const column of recovered.columns) {
    if (!MCP_HARNESSES.has(column.harness)) {
      log(`${column.harness}: Turn 2 settled (expected browser constraint).`);
      continue;
    }
    if (column.alertMessage != null) {
      fail(`${column.harness}: unexpected alert: ${column.alertMessage}`);
    }
    const before = normal.columns.find(
      item => item.columnId === column.columnId,
    );
    if (column.session?.runId !== before?.session?.runId) {
      fail(`${column.harness}: recovery did not retain the same session.`);
    }
    log(
      `${column.harness}: Turn 2 recovered cleanly (${column.tools.length} tool call(s)).`,
    );
  }

  log(
    'PASS: in-browser MCP-capable harnesses completed Context7 calls and recovered from mid-turn tab reload.',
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
