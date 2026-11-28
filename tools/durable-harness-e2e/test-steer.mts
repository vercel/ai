#!/usr/bin/env node

/*
 * Exercises mid-turn steering in the weather-tool-approval configuration of
 * `examples/durable-harness-e2e-next` through a headed agent-browser session:
 *
 * 1. Starts the app's dev server in the background, on a local World in a
 *    fresh temporary directory, and starts a new weather-tool-approval session.
 * 2. Sends a prompt asking for the weather in Paris with the `weather` tool.
 * 3. Waits for the `weather` call for Paris to reach `approval-requested`.
 * 4. While awaiting approval, submits a steering message ("Actually, I meant
 *    Paris, Texas.") via the Steer button and waits for it to commit.
 * 5. Approves the Paris `weather` call.
 * 6. Waits for the turn to inject the steering message and request approval
 *    for a second `weather` call (for Paris, Texas). Verifies the steering
 *    message appears in the assistant message and DOM.
 * 7. Approves the Paris, Texas `weather` call and waits for the turn to
 *    finish.
 * 8. Verifies a single turn (`startTurnCount === 1`), final assistant text
 *    mentioning `20` or `Paris, Texas`, page reload preserving both tool
 *    outputs and the steering message, and server stream replay including the
 *    steering message and `finish`.
 *
 * It closes the browser session and stops every dev server it started, also
 * when a check fails. It refuses to run while something else listens on the
 * app's port.
 *
 * Usage: `./tools/durable-harness-e2e/test-steer.mts [--harness <id>]
 * [--record [path]]`. Must run outside of any sandbox, since it starts a
 * server, a browser, and Vercel Sandboxes. With `--harness`, it starts the
 * session on the harness of `packages/harness-<id>-v2` (e.g. `pi` or `fx`),
 * and otherwise on the harness the new session dialog preselects. With
 * `--record`, it records the browser session as a video until it closes the
 * browser, saved to `path` (resolved against the current directory) or to
 * `recording.mp4` in the current directory. Build @ai-sdk/harness,
 * @ai-sdk/harness-pi-v2 and @ai-sdk/harness-fx-v2 before running.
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
const browserSession = `durable-steer-${process.pid}`;
const logDir = mkdtempSync(join(tmpdir(), 'durable-steer-'));
const configuration = 'weather-tool-approval';
const initialPrompt = "What's the weather in Paris?";
const steerMessage = 'Actually, I meant Paris, Texas.';

const SERVER_READY_TIMEOUT_MS = 120_000;
const APPROVAL_REQUEST_TIMEOUT_MS = 120_000;
const STEER_COMMIT_TIMEOUT_MS = 30_000;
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
 * A `weather` tool part of the chat's messages.
 */
type WeatherPart = {
  type: 'tool-weather';
  toolCallId: string;
  state: string;
  input?: { city?: string };
  output?: { city?: string; celsius?: number };
  approval?: { id: string; approved?: boolean; reason?: string };
};

/**
 * The chat as the page sees it, read from the session storage the chat
 * writes (`lib/stored-chat-state.ts`, `lib/stored-agent-session.ts`).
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
  startTurnCount: number;
  steeringMessageTexts: string[];
  deliveredPromptCount: number;
  queuedPromptCount: number;
  weatherParts: WeatherPart[];
  approveButtons: number;
  queueing: boolean;
  alertMessage?: string;
};

/**
 * One chunk of a UI message stream response.
 */
type UIChunk = {
  type: string;
  approvalId?: string;
  toolCallId?: string;
  output?: unknown;
  parts?: Array<{ type?: string; text?: string }>;
};

const devServers: DevServer[] = [];
let browserOpened = false;
const recording = createBrowserRecording({ runBrowserCommand: browser, log });

function log(message: string): void {
  console.log(`[verify] ${message}`);
}

function fail(message: string): never {
  throw new Error(message);
}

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

async function startDevServer(): Promise<DevServer> {
  const logPath = join(logDir, `dev-server-${devServers.length + 1}.log`);
  const logFd = openSync(logPath, 'a');
  /*
   * `detached` puts the dev server into a process group of its own, so that
   * stopping it reaches every process `pnpm` starts for it, including the
   * Next.js server process.
   */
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
      } catch {
        return undefined;
      }
    },
  });
  log('The dev server is ready.');
  return server;
}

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
  let startTurnCount = 0;
  const steeringMessageTexts = [];
  for (const part of parts) {
    if (part.type === 'custom' && part.kind === 'harness.start-turn') {
      startTurnCount++;
    }
    if (part.type === 'steering-message') {
      const text = (part.parts ?? [])
        .filter(content => content.type === 'text')
        .map(content => content.text)
        .join('');
      steeringMessageTexts.push(text);
    }
  }
  const alertEl = document.querySelector('[role="alert"]');
  return JSON.stringify({
    session,
    heading: document.querySelector('h1')?.textContent ?? '',
    turnInProgress: chat?.turnInProgress ?? false,
    roles: messages.map(message => message.role),
    assistantText: parts.filter(part => part.type === 'text').map(part => part.text).join(''),
    startTurnCount,
    steeringMessageTexts,
    deliveredPromptCount: document.querySelectorAll('[data-delivered-prompt="true"]').length,
    queuedPromptCount: document.querySelectorAll('[data-queued-prompt="true"]').length,
    weatherParts: parts.filter(part => part.type === 'tool-weather'),
    approveButtons: document.querySelectorAll('[data-approval-response="approve"]').length,
    queueing: document.querySelector('[data-queueing="true"]') != null,
    alertMessage: alertEl?.textContent ?? undefined,
  });
})()`;

/**
 * Reads the chat's state from the page. Returns `undefined` while the page
 * cannot be evaluated, e.g. because it is reloading.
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

function readChatStateOrFail(): ChatState {
  return readChatState() ?? fail('Could not read the chat state.');
}

function sendPrompt(prompt: string): void {
  browser(['find', 'placeholder', 'Say something...', 'fill', prompt]);
  browser(['press', 'Enter']);
}

function reloadPage(): void {
  browser(['reload']);
  browser(['wait', CHAT_INPUT]);
}

function respondToApproval({
  part,
  response,
}: {
  part: WeatherPart;
  response: 'approve' | 'deny';
}): void {
  const approvalId =
    part.approval?.id ?? fail(`Tool call ${part.toolCallId} has no approval.`);
  const selector = `[data-approval-id="${approvalId}"][data-approval-response="${response}"]`;
  /*
   * The chat's input form is fixed to the bottom of the viewport. After a
   * reload or new tool call, the newest approval buttons can be scrolled
   * behind it, so the button is centered before the browser checks its click
   * point.
   */
  browser(['eval', '--stdin'], {
    input: `document.querySelector(${JSON.stringify(selector)})?.scrollIntoView({ block: 'center' })`,
  });
  browser(['click', selector]);
}

function isTexasWeatherPart(part: WeatherPart): boolean {
  const city = part.input?.city ?? '';
  return city.includes('Paris, Texas') || city.includes('Texas');
}

/**
 * Fills the chat input and clicks the Steer button, then waits for the steer
 * request to finish so the submission is committed in the session's log.
 */
async function submitSteer(message: string): Promise<void> {
  log(`Submitting steer: ${JSON.stringify(message)}`);
  browser(['find', 'placeholder', 'Say something...', 'fill', message]);
  browser(['find', 'role', 'button', 'click', '--name', 'Steer']);
  const state = await waitFor({
    description: 'steer request to finish',
    timeoutMs: STEER_COMMIT_TIMEOUT_MS,
    check: () => {
      const current = readChatState();
      return current != null && !current.queueing ? current : undefined;
    },
  });
  if (state.alertMessage != null) {
    fail(`Submitting steer failed with alert: ${state.alertMessage}`);
  }
}

/**
 * Reads the session's latest turn from the server, the way the chat
 * reconnects to it, and returns its UI message stream chunks.
 */
async function readServerReplay({
  harnessId,
  state,
}: {
  harnessId: string;
  state: ChatState;
}): Promise<UIChunk[]> {
  const session = state.session ?? fail('The page holds no agent session.');
  const params = new URLSearchParams({ runId: session.runId });
  const response = await fetch(
    `${baseUrl}/api/harness/${harnessId}/${configuration}/chat/${encodeURIComponent(session.sessionId)}/stream?${params}`,
    { signal: AbortSignal.timeout(30_000) },
  );
  if (!response.ok) fail(`The server replay failed: ${response.status}.`);
  return (await response.text())
    .split('\n')
    .filter(line => line.startsWith('data: {'))
    .map(line => JSON.parse(line.slice(6)) as UIChunk);
}

function countChunks({
  chunks,
  type,
}: {
  chunks: UIChunk[];
  type: string;
}): number {
  return chunks.filter(chunk => chunk.type === type).length;
}

async function verify(): Promise<void> {
  const harness = parseHarnessArg();
  if (await isPortInUse()) {
    fail(`Port ${port} is already in use. Stop the server listening there.`);
  }
  await startDevServer();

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
  if (!readChatStateOrFail().heading.includes('Weather Tool Approval')) {
    fail('The page does not show the weather-tool-approval configuration.');
  }

  log('Sending the initial prompt for Paris.');
  sendPrompt(initialPrompt);

  const waitingForParis = await waitFor({
    description: 'the Paris weather call to wait for approval',
    timeoutMs: APPROVAL_REQUEST_TIMEOUT_MS,
    check: () => {
      const current = readChatState();
      if (current == null || current.turnInProgress) return undefined;
      const paris = current.weatherParts.find(
        part =>
          part.input?.city === 'Paris' && part.state === 'approval-requested',
      );
      return paris != null && current.approveButtons >= 1 ? current : undefined;
    },
  });
  const parisPart =
    waitingForParis.weatherParts.find(
      part =>
        part.input?.city === 'Paris' && part.state === 'approval-requested',
    ) ?? fail('Expected a pending weather call for Paris.');
  log('The Paris weather call is waiting for approval.');

  await submitSteer(steerMessage);
  log('The steering message committed while awaiting approval.');

  log('Approving the Paris weather call.');
  respondToApproval({ part: parisPart, response: 'approve' });

  const waitingForTexas = await waitFor({
    description:
      'the steering message to be delivered and a second weather call for Paris, Texas to wait for approval',
    timeoutMs: APPROVAL_REQUEST_TIMEOUT_MS,
    check: () => {
      const current = readChatState();
      if (current == null || current.turnInProgress) return undefined;
      const texas = current.weatherParts.find(
        part =>
          part.toolCallId !== parisPart.toolCallId &&
          isTexasWeatherPart(part) &&
          part.state === 'approval-requested',
      );
      return texas != null && current.approveButtons >= 1 ? current : undefined;
    },
  });
  const texasPart =
    waitingForTexas.weatherParts.find(
      part =>
        part.toolCallId !== parisPart.toolCallId &&
        isTexasWeatherPart(part) &&
        part.state === 'approval-requested',
    ) ?? fail('Expected a pending weather call for Paris, Texas.');
  if (
    !waitingForTexas.steeringMessageTexts.some(text =>
      text.includes(steerMessage),
    ) ||
    waitingForTexas.deliveredPromptCount < 1
  ) {
    fail(
      `Expected steering message ${JSON.stringify(steerMessage)} in the assistant message and DOM, got steeringMessageTexts=${JSON.stringify(waitingForTexas.steeringMessageTexts)}, deliveredPromptCount=${waitingForTexas.deliveredPromptCount}.`,
    );
  }
  log(
    `The steering message was delivered and the ${texasPart.input?.city} weather call is waiting for approval.`,
  );

  log(`Approving the ${texasPart.input?.city} weather call.`);
  respondToApproval({ part: texasPart, response: 'approve' });

  const finished = await waitFor({
    description: 'the steered turn to finish with no remaining approvals',
    timeoutMs: TURN_END_TIMEOUT_MS,
    check: () => {
      const current = readChatState();
      if (current == null || current.turnInProgress) return undefined;
      if (current.approveButtons !== 0) return undefined;
      const doneTexas = current.weatherParts.find(
        part =>
          part.toolCallId === texasPart.toolCallId &&
          part.state === 'output-available',
      );
      return doneTexas != null && current.assistantText.trim().length > 0
        ? current
        : undefined;
    },
  });

  if (finished.roles.join(',') !== 'user,assistant') {
    fail(
      `Expected one user and one assistant message, got: ${finished.roles.join(', ')}.`,
    );
  }
  if (finished.startTurnCount !== 1) {
    fail(
      `Expected a single turn (startTurnCount === 1), got startTurnCount=${finished.startTurnCount}.`,
    );
  }
  if (
    !finished.assistantText.includes('20') &&
    !finished.assistantText.includes('Paris, Texas')
  ) {
    fail(
      `Expected final assistant text to mention "20" or "Paris, Texas", got: ${JSON.stringify(finished.assistantText)}.`,
    );
  }
  const finishedParis = finished.weatherParts.find(
    part => part.toolCallId === parisPart.toolCallId,
  );
  const finishedTexas = finished.weatherParts.find(
    part => part.toolCallId === texasPart.toolCallId,
  );
  if (
    finishedParis?.state !== 'output-available' ||
    finishedTexas?.state !== 'output-available'
  ) {
    fail(
      `Expected both weather calls to have outputs, got: ${JSON.stringify(finished.weatherParts)}.`,
    );
  }
  log(
    `The single steered turn finished cleanly (startTurnCount=${finished.startTurnCount}).`,
  );

  reloadPage();
  const reloaded = readChatStateOrFail();
  if (
    JSON.stringify(reloaded.weatherParts) !==
      JSON.stringify(finished.weatherParts) ||
    !reloaded.steeringMessageTexts.some(text => text.includes(steerMessage)) ||
    reloaded.deliveredPromptCount < 1 ||
    reloaded.approveButtons !== 0
  ) {
    fail(
      `Reloading the page did not preserve both tool outputs and the steering message: ${JSON.stringify(reloaded)}.`,
    );
  }
  log('A page reload preserves both tool outputs and the steering message.');

  const replayChunks = await readServerReplay({ harnessId, state: finished });
  const hasSteeringChunk = replayChunks.some(
    chunk =>
      chunk.type === 'steering-message' &&
      (chunk.parts ?? []).some(
        part =>
          part.type === 'text' && (part.text ?? '').includes(steerMessage),
      ),
  );
  if (
    !hasSteeringChunk ||
    countChunks({ chunks: replayChunks, type: 'finish' }) !== 1
  ) {
    fail(
      `Expected server stream replay to include the steering message and a single finish chunk, got chunk types: ${replayChunks.map(chunk => chunk.type).join(', ')}.`,
    );
  }
  log(
    `The server stream replay includes the steering message and finish. Keeping the page open for ${KEEP_OPEN_AFTER_TURN_MS / 1000}s.`,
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
  for (const server of devServers) await stopDevServer(server);
}

process.once('SIGINT', () => {
  void cleanUp().finally(() => process.exit(130));
});

try {
  await verify();
  log('PASSED: mid-turn steering delivered and completed in a single turn.');
} catch (error) {
  console.error(
    `[verify] FAILED: ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exitCode = 1;
} finally {
  await cleanUp();
  log(`Dev server logs and local World: ${logDir}`);
}
