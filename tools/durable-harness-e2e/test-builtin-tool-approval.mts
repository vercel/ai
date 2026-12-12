#!/usr/bin/env node

/*
 * Exercises built-in tool approvals in the `builtin-tool-approval`
 * configuration of `examples/durable-harness-e2e-next` through a headed
 * agent-browser session:
 *
 * 1. Starts the app's dev server in the background on a local World in a fresh
 *    temporary directory, and starts a new `builtin-tool-approval` session.
 * 2. Turn 1 (auto-approved): writes `note.txt` inside `$WORKDIR`, reads it,
 *    and runs read-only bash commands (`pwd`, `ls`). Verifies the turn finishes
 *    with zero user-approval prompts.
 * 3. Turn 2 (auto-deny + user-approve): attempts to write `.env.local` (must
 *    be auto-denied by `fileEdits` without prompting) and runs a non-readonly
 *    bash command (`echo BUILTIN_SHELL_APPROVED`, which must pause for user
 *    approval). Reloads the page while waiting, approves the command, and
 *    verifies the turn finishes with `.env.local` denied and `echo` executed.
 * 4. Turn 3 (crash recovery while waiting for built-in approval): runs a
 *    non-readonly bash command (`printf AFTER_CRASH_OK`), SIGKILLs the dev
 *    server while the approval waits, restarts on the same local World,
 *    verifies the pending approval survives reload with the same IDs, approves
 *    it, and verifies the turn finishes normally.
 * 5. Turn 4 (user-deny): runs a non-readonly bash command
 *    (`echo SHOULD_BE_DENIED`), clicks Deny, and verifies the call ends in
 *    `output-denied` and the turn finishes normally.
 *
 * Usage: `./tools/durable-harness-e2e/test-builtin-tool-approval.mts
 * [--harness <id>] [--record [path]]`. Must run outside of any sandbox.
 */

import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { closeSync, mkdtempSync, openSync } from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { createBrowserRecording } from './util/browser-recording.mts';
import { browserLaunchArgs } from './util/browser-window.mts';
import { parseHarnessArg, startNewSession } from './util/new-session.mts';

const repoRoot = fileURLToPath(new URL('../../', import.meta.url));
const appPackage = '@example/durable-harness-e2e-next';
const port = 3000;
const baseUrl = `http://localhost:${port}`;
const browserSession = `durable-builtin-approval-${process.pid}`;
const logDir = mkdtempSync(join(tmpdir(), 'durable-builtin-approval-'));
const configuration = 'builtin-tool-approval';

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

const crashRecoveryPrompt =
  'Run `printf AFTER_CRASH_OK` using the shell tool, then report its output in one sentence and finish with CRASH_OK.';

const userDenyPrompt =
  'Run `echo SHOULD_BE_DENIED` using the shell tool. If denied, acknowledge the denial in one sentence and finish with DENY_OK.';

const SERVER_READY_TIMEOUT_MS = 120_000;
const SERVER_EXIT_TIMEOUT_MS = 30_000;
const APPROVAL_REQUEST_TIMEOUT_MS = 120_000;
const TURN_END_TIMEOUT_MS = 180_000;
const KEEP_OPEN_AFTER_TURN_MS = 5_000;
const POLL_INTERVAL_MS = 500;
const BROWSER_COMMAND_TIMEOUT_MS = 60_000;
const CHAT_INPUT = '[placeholder="Say something..."]';

/**
 * A dev server started by this script, running in its own process group.
 */
type DevServer = {
  child: ChildProcess;
  logPath: string;
  exited: Promise<void>;
  hasExited: () => boolean;
};

/**
 * A built-in tool UI part from the last assistant message.
 */
type BuiltinToolPart = {
  type: string;
  toolCallId: string;
  state: string;
  input?: Record<string, unknown>;
  output?: unknown;
  approval?: {
    id: string;
    approved?: boolean;
    reason?: string;
    isAutomatic?: boolean;
  };
  toolMetadata?: {
    canonicalTool?: {
      kind?: string;
      filePath?: string;
      command?: string;
    };
  };
};

/**
 * The chat state read from browser session storage and DOM.
 */
type ChatState = {
  session?: {
    sessionId: string;
    runId: string;
    sandboxId: string;
    configuration: string;
  };
  heading: string;
  turnInProgress: boolean;
  roles: string[];
  assistantText: string;
  toolParts: BuiltinToolPart[];
  approveButtons: number;
};

const devServers: DevServer[] = [];
let browserOpened = false;
const recording = createBrowserRecording({ runBrowserCommand: browser, log });

/**
 * Prints a prefixed progress line for this verification script.
 */
function log(message: string): void {
  console.log(`[verify] ${message}`);
}

/**
 * Throws an Error to abort the verification run.
 */
function fail(message: string): never {
  throw new Error(message);
}

/**
 * Checks whether a process is currently listening on the app's port.
 */
function isPortInUse(): Promise<boolean> {
  return new Promise(resolve => {
    const socket = connect({ port, host: '127.0.0.1' });
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', () => resolve(false));
  });
}

/**
 * Polls `check` until it returns a defined value or `timeoutMs` elapses.
 */
async function waitFor<T>({
  description,
  timeoutMs,
  check,
}: {
  description: string;
  timeoutMs: number;
  check: () => T | undefined | Promise<T | undefined>;
}): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const result = await check();
    if (result !== undefined) return result;
    if (Date.now() > deadline) {
      fail(`Timed out after ${timeoutMs / 1000}s waiting for ${description}.`);
    }
    await sleep(POLL_INTERVAL_MS);
  }
}

/**
 * Starts the Next.js dev server on a local World in `logDir/world`.
 */
async function startDevServer(): Promise<DevServer> {
  const logPath = join(logDir, `dev-server-${devServers.length + 1}.log`);
  const logFd = openSync(logPath, 'a');
  const child = spawn('pnpm', ['--filter', appPackage, 'dev'], {
    cwd: repoRoot,
    detached: true,
    stdio: ['ignore', logFd, logFd],
    env: {
      ...process.env,
      HARNESS_WORLD: 'local',
      WORKFLOW_LOCAL_DATA_DIR: join(logDir, 'world'),
    },
  });
  closeSync(logFd);
  let exited = false;
  const server: DevServer = {
    child,
    logPath,
    exited: new Promise(resolve => {
      child.once('exit', () => {
        exited = true;
        resolve();
      });
    }),
    hasExited: () => exited,
  };
  devServers.push(server);
  log(`Started the dev server (pid ${child.pid}), logging to ${logPath}.`);
  await waitFor({
    description: 'the dev server to serve the app',
    timeoutMs: SERVER_READY_TIMEOUT_MS,
    check: async () => {
      if (server.hasExited()) {
        fail(`The dev server exited while starting. See ${logPath}.`);
      }
      try {
        const response = await fetch(baseUrl, {
          signal: AbortSignal.timeout(2000),
        });
        await response.body?.cancel();
        return response.ok ? true : undefined;
      } catch {}
    },
  });
  log('The dev server is ready.');
  return server;
}

/**
 * Gracefully stops a dev server process group started by this script.
 */
async function stopDevServer(server: DevServer): Promise<void> {
  const { pid } = server.child;
  if (server.hasExited() || pid == null) return;
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGKILL'] as const) {
    try {
      process.kill(-pid, signal);
    } catch {
      return;
    }
    const stopped = await Promise.race([
      server.exited.then(() => true),
      sleep(5000).then(() => false),
    ]);
    if (stopped) return;
  }
}

/**
 * Sends SIGKILL to the dev server process group to simulate an abrupt crash.
 */
async function crashDevServer(server: DevServer): Promise<void> {
  const { pid } = server.child;
  if (pid == null || server.hasExited()) {
    fail('The dev server exited before the forced crash.');
  }
  process.kill(-pid, 'SIGKILL');
  await waitFor({
    description: 'the dev server to exit after SIGKILL',
    timeoutMs: SERVER_EXIT_TIMEOUT_MS,
    check: () => (server.hasExited() ? true : undefined),
  });
  await waitFor({
    description: `port ${port} to be released after the crash`,
    timeoutMs: SERVER_EXIT_TIMEOUT_MS,
    check: async () => ((await isPortInUse()) ? undefined : true),
  });
}

/**
 * Executes an `agent-browser` CLI command against this script's session.
 */
function browser(args: string[], options: { input?: string } = {}): string {
  return execFileSync('agent-browser', ['--session', browserSession, ...args], {
    encoding: 'utf8',
    input: options.input,
    stdio: ['pipe', 'pipe', 'pipe'],
    timeout: BROWSER_COMMAND_TIMEOUT_MS,
  }).trim();
}

const readChatStateScript = `(() => {
  const chatId = sessionStorage.getItem('durable-harness-basic-chat-id');
  const session = JSON.parse(sessionStorage.getItem('durable-harness-agent-session:' + chatId));
  const chat = JSON.parse(sessionStorage.getItem('durable-harness-chat-state:' + chatId));
  const messages = chat?.messages ?? [];
  const last = messages.at(-1);
  const parts = last?.role === 'assistant' ? last.parts : [];
  return JSON.stringify({
    session,
    heading: document.querySelector('h1')?.textContent ?? '',
    turnInProgress: chat?.turnInProgress ?? false,
    roles: messages.map(message => message.role),
    assistantText: parts.filter(part => part.type === 'text').map(part => part.text).join(''),
    toolParts: parts.filter(part => typeof part.type === 'string' && part.type.startsWith('tool-')),
    approveButtons: document.querySelectorAll('[data-approval-response="approve"]').length,
  });
})()`;

/**
 * Reads the current chat state from browser session storage.
 */
function readChatState(): ChatState | undefined {
  try {
    let value: unknown = JSON.parse(
      browser(['eval', '--stdin'], { input: readChatStateScript }),
    );
    if (typeof value === 'string') value = JSON.parse(value);
    return value as ChatState;
  } catch {
    return undefined;
  }
}

/**
 * Types a prompt into the chat input and submits it.
 */
function sendPrompt(prompt: string): void {
  browser(['find', 'placeholder', 'Say something...', 'fill', prompt]);
  browser(['press', 'Enter']);
}

/**
 * Reloads the page and waits until the chat input is interactive again.
 */
function reloadPage(): void {
  browser(['reload']);
  browser(['wait', CHAT_INPUT]);
}

/**
 * Clicks the Approve or Deny button for a pending tool approval part.
 */
function respondToApproval({
  part,
  response,
}: {
  part: BuiltinToolPart;
  response: 'approve' | 'deny';
}): void {
  const approvalId =
    part.approval?.id ?? fail(`Tool call ${part.toolCallId} has no approval.`);
  const selector = `[data-approval-id="${approvalId}"][data-approval-response="${response}"]`;
  browser(['eval', '--stdin'], {
    input: `document.querySelector(${JSON.stringify(selector)})?.scrollIntoView({ block: 'center' })`,
  });
  browser(['click', selector]);
}

/**
 * Returns all tool parts in `state` that are currently waiting for user
 * approval.
 */
function getPendingApprovalParts(state: ChatState): BuiltinToolPart[] {
  return state.toolParts.filter(part => part.state === 'approval-requested');
}

/**
 * Waits until the turn pauses with at least one pending approval request.
 */
async function waitForPendingApproval(options: {
  description: string;
}): Promise<ChatState> {
  return waitFor({
    description: options.description,
    timeoutMs: APPROVAL_REQUEST_TIMEOUT_MS,
    check: () => {
      const current = readChatState();
      return current != null &&
        !current.turnInProgress &&
        getPendingApprovalParts(current).length > 0 &&
        current.approveButtons > 0
        ? current
        : undefined;
    },
  });
}

/**
 * Waits until the turn settles and the last assistant message contains
 * `marker`.
 */
async function waitForFinishedTurn({
  marker,
}: {
  marker: string;
}): Promise<ChatState> {
  return waitFor({
    description: `the turn to finish with ${marker}`,
    timeoutMs: TURN_END_TIMEOUT_MS,
    check: () => {
      const state = readChatState();
      return state != null &&
        !state.turnInProgress &&
        state.assistantText.includes(marker)
        ? state
        : undefined;
    },
  });
}

/**
 * Runs the full multi-turn built-in tool approval verification flow.
 */
async function main(): Promise<void> {
  const harness = parseHarnessArg();
  if (await isPortInUse()) {
    fail(
      `Port ${port} is already in use. Stop the server listening on it first.`,
    );
  }

  const server = await startDevServer();

  log(`Opening ${baseUrl} in the headed browser session ${browserSession}.`);
  browser([...browserLaunchArgs, 'open', baseUrl]);
  browserOpened = true;
  recording.start();
  browser(['wait', CHAT_INPUT]);

  const harnessId = await startNewSession({
    runBrowserCommand: browser,
    harness,
    configuration,
    log,
  });
  log(`Started a new ${configuration} session on harness '${harnessId}'.`);

  log(
    'Turn 1: exercising auto-approved workDir write, read, and readonly bash.',
  );
  sendPrompt(autoApprovePrompt);
  const turn1 = await waitForFinishedTurn({ marker: 'AUTO_OK' });
  if (turn1.approveButtons !== 0) {
    fail(
      `Expected 0 approve buttons after auto-approved turn, got ${turn1.approveButtons}.`,
    );
  }
  const turn1Kinds = new Set(
    turn1.toolParts.map(part => part.toolMetadata?.canonicalTool?.kind),
  );
  for (const kinds of [
    ['writeFile', 'patchFiles'],
    ['readFile', 'shell'],
    ['shell'],
  ]) {
    if (!kinds.some(kind => turn1Kinds.has(kind))) {
      fail(
        `Expected Turn 1 to execute '${kinds.join("' or '")}', saw: ${[...turn1Kinds].join(', ')}.`,
      );
    }
  }
  log('Turn 1 finished with zero user-approval prompts.');

  log(
    'Turn 2: exercising auto-denied .env.local write and user-approved bash command.',
  );
  sendPrompt(denyAndApprovePrompt);
  let turn2State = await waitForPendingApproval({
    description: 'a pending built-in tool approval in Turn 2',
  });

  /*
   * Some harnesses read an existing file before attempting to write it.
   * Tolerate and approve a `readFile` request on `.env.local` if one arrives
   * before the `shell` approval request.
   */
  for (;;) {
    const pending = getPendingApprovalParts(turn2State);
    const shellPending = pending.find(
      part => part.toolMetadata?.canonicalTool?.kind === 'shell',
    );
    if (shellPending != null) {
      break;
    }
    const envReadPending = pending.find(
      part =>
        part.toolMetadata?.canonicalTool?.kind === 'readFile' &&
        JSON.stringify(part.input ?? {}).includes('.env.local'),
    );
    if (envReadPending == null) {
      fail(
        `Unexpected pending approval in Turn 2: ${JSON.stringify(pending)}.`,
      );
    }
    log('Approving pre-write readFile on .env.local.');
    respondToApproval({ part: envReadPending, response: 'approve' });
    turn2State = await waitForPendingApproval({
      description: 'the shell approval request in Turn 2',
    });
  }

  const shellPending = getPendingApprovalParts(turn2State).find(
    part => part.toolMetadata?.canonicalTool?.kind === 'shell',
  );
  if (shellPending == null) {
    fail('Expected a pending shell approval in Turn 2.');
  }

  const envEditPart = turn2State.toolParts.find(part => {
    const kind = part.toolMetadata?.canonicalTool?.kind;
    return (
      (kind === 'writeFile' || kind === 'editFile' || kind === 'patchFiles') &&
      JSON.stringify(part.input ?? {}).includes('.env.local')
    );
  });
  if (envEditPart != null && envEditPart.state !== 'output-denied') {
    fail(
      `Expected .env.local write to be auto-denied, got state '${envEditPart.state}'.`,
    );
  }

  reloadPage();
  const reloadedTurn2 = await waitForPendingApproval({
    description: 'the pending shell approval after reload',
  });
  const reloadedShell = getPendingApprovalParts(reloadedTurn2).find(
    part => part.toolCallId === shellPending.toolCallId,
  );
  if (
    reloadedShell == null ||
    reloadedShell.approval?.id !== shellPending.approval?.id
  ) {
    fail('Reloading the page did not preserve the pending shell approval.');
  }
  log('Reload preserved the pending shell approval. Approving it now.');
  respondToApproval({ part: reloadedShell, response: 'approve' });

  const turn2Finished = await waitForFinishedTurn({ marker: 'POLICY_OK' });
  const finishedShell = turn2Finished.toolParts.find(
    part => part.toolCallId === shellPending.toolCallId,
  );
  if (finishedShell?.state !== 'output-available') {
    fail(
      `Expected approved shell call to succeed, got state '${finishedShell?.state}'.`,
    );
  }
  const finishedEnvEdit = turn2Finished.toolParts.find(part => {
    const kind = part.toolMetadata?.canonicalTool?.kind;
    return (
      (kind === 'writeFile' || kind === 'editFile' || kind === 'patchFiles') &&
      JSON.stringify(part.input ?? {}).includes('.env.local')
    );
  });
  if (finishedEnvEdit?.state !== 'output-denied') {
    fail(
      `Expected .env.local write to end in output-denied, got '${finishedEnvEdit?.state}'.`,
    );
  }
  log(
    'Turn 2 finished with .env.local auto-denied and shell command approved.',
  );

  log(
    'Turn 3: testing SIGKILL crash recovery while a built-in approval waits.',
  );
  sendPrompt(crashRecoveryPrompt);
  const turn3Waiting = await waitForPendingApproval({
    description: 'the shell approval request in Turn 3',
  });
  const turn3Shell = getPendingApprovalParts(turn3Waiting).find(
    part => part.toolMetadata?.canonicalTool?.kind === 'shell',
  );
  if (turn3Shell == null) {
    fail('Expected a pending shell approval in Turn 3.');
  }

  await crashDevServer(server);
  await startDevServer();
  reloadPage();

  const turn3Recovered = await waitForPendingApproval({
    description: 'the pending shell approval after crash recovery',
  });
  const recoveredShell = getPendingApprovalParts(turn3Recovered).find(
    part => part.toolCallId === turn3Shell.toolCallId,
  );
  if (
    recoveredShell == null ||
    recoveredShell.approval?.id !== turn3Shell.approval?.id
  ) {
    fail(
      'Crash recovery did not preserve the same pending approval and toolCallId.',
    );
  }
  log('Crash recovery preserved the pending approval. Approving it now.');
  respondToApproval({ part: recoveredShell, response: 'approve' });
  const turn3Finished = await waitForFinishedTurn({ marker: 'CRASH_OK' });
  const finishedTurn3Shell = turn3Finished.toolParts.find(
    part => part.toolCallId === turn3Shell.toolCallId,
  );
  if (finishedTurn3Shell?.state !== 'output-available') {
    fail(
      `Expected recovered shell call to succeed, got '${finishedTurn3Shell?.state}'.`,
    );
  }
  log('Turn 3 finished after crash recovery.');

  log('Turn 4: testing user denial of a built-in shell command.');
  sendPrompt(userDenyPrompt);
  const turn4Waiting = await waitForPendingApproval({
    description: 'the shell approval request in Turn 4',
  });
  const turn4Shell = getPendingApprovalParts(turn4Waiting).find(
    part => part.toolMetadata?.canonicalTool?.kind === 'shell',
  );
  if (turn4Shell == null) {
    fail('Expected a pending shell approval in Turn 4.');
  }
  respondToApproval({ part: turn4Shell, response: 'deny' });
  const turn4Finished = await waitForFinishedTurn({ marker: 'DENY_OK' });
  const deniedShell = turn4Finished.toolParts.find(
    part => part.toolCallId === turn4Shell.toolCallId,
  );
  if (deniedShell?.state !== 'output-denied') {
    fail(
      `Expected denied shell call to end in output-denied, got '${deniedShell?.state}'.`,
    );
  }
  log(
    `Turn 4 finished with user-denied shell call. Keeping the page open for ${KEEP_OPEN_AFTER_TURN_MS / 1000}s.`,
  );
  await sleep(KEEP_OPEN_AFTER_TURN_MS);
}

/**
 * Closes the browser session and stops any dev servers started by this script.
 */
async function cleanUp(): Promise<void> {
  if (browserOpened) {
    recording.stop();
    try {
      browser(['close']);
    } catch {}
  }
  for (const server of devServers) {
    await stopDevServer(server);
  }
}

try {
  await main();
  log('All checks passed.');
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  await cleanUp();
}
