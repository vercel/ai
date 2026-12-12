import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { closeSync, openSync } from 'node:fs';
import { connect } from 'node:net';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import type { RunBrowserCommand } from './browser-recording.mts';

export const REPO_ROOT = fileURLToPath(new URL('../../../', import.meta.url));
export const APP_PACKAGE = 'harness-arena';
export const PORT = 3000;
export const BASE_URL = `http://localhost:${PORT}`;
export const EXPECTED_HARNESSES = ['fx', 'pi', 'ai-sdk', 'codex'] as const;
export const COMPOSER_SELECTOR = '[data-composer-input="true"]';
export const KEEP_OPEN_AFTER_TURN_MS = 5_000;
export const SERVER_READY_TIMEOUT_MS = 120_000;
export const SERVER_EXIT_TIMEOUT_MS = 30_000;
export const POLL_INTERVAL_MS = 500;
export const BROWSER_COMMAND_TIMEOUT_MS = 60_000;

export type ScenarioId =
  | 'basic'
  | 'weather-tool-approval'
  | 'stock-price-skill'
  | 'ai-sdk'
  | 'recipe-structured-output'
  | 'mcp-context7';

const SCENARIO_LABELS: Record<ScenarioId, string> = {
  basic: 'Basic',
  'weather-tool-approval': 'Weather Tool Approval',
  'stock-price-skill': 'Stock Price Skill',
  'ai-sdk': 'AI SDK',
  'recipe-structured-output': 'Recipe Structured Output',
  'mcp-context7': 'MCP (context7)',
};

export type DevServer = {
  child: ChildProcess;
  logPath: string;
  exited: Promise<void>;
  hasExited: () => boolean;
};

export type ToolPart = {
  type: string;
  toolName?: string;
  toolCallId: string;
  state: string;
  output?: unknown;
  errorText?: string;
  toolMetadata?: Record<string, unknown>;
};

export type WeatherPart = {
  type: 'tool-weather';
  toolCallId: string;
  state: string;
  input?: { city?: string };
  output?: { city?: string; celsius?: number };
  approval?: { id: string; approved?: boolean; reason?: string };
};

export type ColumnState = {
  columnId: string;
  chatId: string;
  harness: string;
  session?: {
    sessionId: string;
    runId: string;
    sandboxId: string;
    scenario?: string;
  };
  turnInProgress: boolean;
  roles: string[];
  assistantTexts: string[];
  assistantText: string;
  assistantTextLength: number;
  assistantTextTail: string;
  reconnecting: boolean;
  stepTexts: string[];
  finishedToolSteps: number;
  partSummary: string[];
  startTurnCount: number;
  steeringMessageTexts: string[];
  deliveredPromptCount: number;
  queuedPromptCount: number;
  tools: ToolPart[];
  weatherParts: WeatherPart[];
  approveButtons: number;
  recipeCardCount: number;
  userImageCount: number;
  renderedImageCount: number;
  alertMessage?: string;
};

export type ArenaState = {
  scenario: string;
  hasStarted: boolean;
  columns: ColumnState[];
};

export type UIChunk = {
  type: string;
  approvalId?: string;
  toolCallId?: string;
  output?: unknown;
  parts?: Array<{ type?: string; text?: string }>;
};

export function fail(message: string): never {
  throw new Error(message);
}

export function isPortInUse(): Promise<boolean> {
  return new Promise(resolve => {
    const socket = connect({ port: PORT, host: '127.0.0.1' });
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', () => resolve(false));
  });
}

export async function waitFor<T>({
  description,
  timeoutMs,
  check,
  pollIntervalMs = POLL_INTERVAL_MS,
}: {
  description: string;
  timeoutMs: number;
  check: () => Promise<T | undefined> | T | undefined;
  pollIntervalMs?: number;
}): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const result = await check();
    if (result !== undefined) return result;
    if (Date.now() > deadline) {
      fail(`Timed out after ${timeoutMs / 1000}s waiting for ${description}.`);
    }
    await sleep(pollIntervalMs);
  }
}

export function createBrowserRunner({
  session,
}: {
  session: string;
}): RunBrowserCommand {
  return (args, options = {}) =>
    execFileSync('agent-browser', ['--session', session, ...args], {
      encoding: 'utf8',
      input: options.input,
      stdio: ['pipe', 'pipe', 'pipe'],
      timeout: BROWSER_COMMAND_TIMEOUT_MS,
    }).trim();
}

export async function startDevServer({
  logDir,
  devServers,
  log,
}: {
  logDir: string;
  devServers: DevServer[];
  log: (message: string) => void;
}): Promise<DevServer> {
  const logPath = join(logDir, `dev-server-${devServers.length + 1}.log`);
  const logFd = openSync(logPath, 'a');
  /*
   * `detached` puts the dev server into a process group of its own so stopping
   * it reaches every child process spawned by `pnpm` and `next dev`.
   */
  const child = spawn('pnpm', ['--filter', APP_PACKAGE, 'dev'], {
    cwd: REPO_ROOT,
    detached: true,
    stdio: ['ignore', logFd, logFd],
    env: {
      ...process.env,
      HARNESS_WORLD: 'local',
      WORKFLOW_LOCAL_DATA_DIR: join(logDir, 'world'),
      NEXT_PUBLIC_HARNESS_ARENA_ENABLE_CRASH: '1',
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
        const response = await fetch(BASE_URL, {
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

export async function stopDevServer({
  server,
}: {
  server: DevServer;
}): Promise<void> {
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
      sleep(5_000).then(() => false),
    ]);
    if (stopped) return;
  }
}

export async function waitForServerCrash({
  server,
  label,
}: {
  server: DevServer;
  label: string;
}): Promise<void> {
  const crashed = await Promise.race([
    server.exited.then(() => true),
    sleep(SERVER_EXIT_TIMEOUT_MS).then(() => false),
  ]);
  if (!crashed) {
    fail(
      `${label}: the dev server did not crash within ${SERVER_EXIT_TIMEOUT_MS / 1000}s. See ${server.logPath}.`,
    );
  }
  await waitFor({
    description: `port ${PORT} to be released`,
    timeoutMs: SERVER_EXIT_TIMEOUT_MS,
    check: async () => ((await isPortInUse()) ? undefined : true),
  });
}

/*
 * Abruptly kills the dev server process group started by this script with
 * `SIGKILL` while keeping the local World's files intact. Used when no drive
 * is actively running (such as during a tool approval wait).
 */
export async function crashDevServer({
  server,
}: {
  server: DevServer;
}): Promise<void> {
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
  if (server.child.signalCode !== 'SIGKILL') {
    fail(`Expected SIGKILL, got ${server.child.signalCode}.`);
  }
  await waitFor({
    description: `port ${PORT} to be released after the crash`,
    timeoutMs: SERVER_EXIT_TIMEOUT_MS,
    check: async () => ((await isPortInUse()) ? undefined : true),
  });
}

const READ_ARENA_STATE_SCRIPT = `(() => {
  const rawState = sessionStorage.getItem('harness-arena:state');
  if (rawState == null) return null;
  const arena = JSON.parse(rawState);
  const columns = (arena.columns ?? []).map(column => {
    const rawSession = sessionStorage.getItem('harness-arena:session:' + column.chatId);
    const rawChat = sessionStorage.getItem('harness-arena:chat:' + column.chatId);
    const session = rawSession ? JSON.parse(rawSession) : undefined;
    const chat = rawChat ? JSON.parse(rawChat) : undefined;
    const messages = chat?.messages ?? [];
    const assistantTexts = messages
      .filter(message => message.role === 'assistant')
      .map(message =>
        (message.parts ?? [])
          .filter(part => part.type === 'text')
          .map(part => part.text)
          .join(''),
      );
    const last = messages.at(-1);
    const parts = last?.role === 'assistant' ? last.parts : [];
    const assistantText = parts
      .filter(part => part.type === 'text')
      .map(part => part.text)
      .join('');
    const steps = [];
    for (const part of parts) {
      if (part.type === 'custom') continue;
      if (steps.length === 0 || (part.type === 'step-start' && !steps.at(-1).empty)) {
        steps.push({ text: '', toolResult: false, empty: true });
      }
      if (part.type === 'step-start') continue;
      const step = steps.at(-1);
      step.empty = false;
      if (part.type === 'text') step.text += part.text;
      if (
        (part.type === 'tool-bash' || part.type === 'tool-shell') &&
        part.state === 'output-available'
      ) {
        step.toolResult = true;
      }
    }
    const firstUnfinished = steps.findIndex(step => !step.toolResult);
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
    const userImageCount = messages
      .filter(message => message.role === 'user')
      .flatMap(message => message.parts ?? [])
      .filter(
        part =>
          part.type === 'file' &&
          typeof part.mediaType === 'string' &&
          part.mediaType.startsWith('image/'),
      ).length;
    const section = document.querySelector('section[data-column-id="' + column.id + '"]');
    const alertEl = section?.querySelector('[role="alert"]');
    return {
      columnId: column.id,
      chatId: column.chatId,
      harness: column.harness,
      session,
      turnInProgress: chat?.turnInProgress ?? false,
      roles: messages.map(message => message.role),
      assistantTexts,
      assistantText,
      assistantTextLength: assistantText.length,
      assistantTextTail: assistantText.slice(-120),
      reconnecting: section ? section.innerText.includes('Connection lost') : false,
      stepTexts: steps.map(step => step.text),
      finishedToolSteps: firstUnfinished === -1 ? steps.length : firstUnfinished,
      partSummary: parts.map(part =>
        part.state == null ? part.type : part.type + ':' + part.state,
      ),
      startTurnCount,
      steeringMessageTexts,
      deliveredPromptCount: section
        ? section.querySelectorAll('[data-delivered-prompt="true"]').length
        : 0,
      queuedPromptCount: section
        ? section.querySelectorAll('[data-queued-prompt="true"]').length
        : 0,
      tools: parts.filter(
        part => part.type === 'dynamic-tool' || part.type.startsWith('tool-'),
      ),
      weatherParts: parts.filter(part => part.type === 'tool-weather'),
      approveButtons: section
        ? section.querySelectorAll('[data-approval-response="approve"]').length
        : 0,
      recipeCardCount: section
        ? section.querySelectorAll('[data-recipe-card="true"]').length
        : 0,
      userImageCount,
      renderedImageCount: section
        ? section.querySelectorAll('img[src^="data:image/"]').length
        : 0,
      alertMessage: alertEl?.textContent ?? undefined,
    };
  });
  return JSON.stringify({
    scenario: arena.scenario,
    hasStarted: arena.hasStarted,
    columns,
  });
})()`;

export function waitForArenaReady({
  runBrowserCommand,
}: {
  runBrowserCommand: RunBrowserCommand;
}): void {
  runBrowserCommand([
    'wait',
    '--fn',
    `document.querySelector('${COMPOSER_SELECTOR}') != null`,
  ]);
}

export function readArenaState({
  runBrowserCommand,
}: {
  runBrowserCommand: RunBrowserCommand;
}): ArenaState | undefined {
  try {
    let value: unknown = JSON.parse(
      runBrowserCommand(['eval', '--stdin'], {
        input: READ_ARENA_STATE_SCRIPT,
      }),
    );
    if (typeof value === 'string') value = JSON.parse(value);
    if (value == null || typeof value !== 'object') return undefined;
    return value as ArenaState;
  } catch {
    return undefined;
  }
}

export function readArenaStateOrFail({
  runBrowserCommand,
}: {
  runBrowserCommand: RunBrowserCommand;
}): ArenaState {
  return (
    readArenaState({ runBrowserCommand }) ??
    fail('Could not read the arena state from sessionStorage.')
  );
}

export function reloadArena({
  runBrowserCommand,
}: {
  runBrowserCommand: RunBrowserCommand;
}): void {
  runBrowserCommand(['reload']);
  waitForArenaReady({ runBrowserCommand });
}

export function setupFourHarnessArena({
  runBrowserCommand,
  scenario = 'basic',
  log,
}: {
  runBrowserCommand: RunBrowserCommand;
  scenario?: ScenarioId;
  log: (message: string) => void;
}): ArenaState {
  waitForArenaReady({ runBrowserCommand });

  log('Adding AI SDK and Codex columns alongside fx and Pi.');
  runBrowserCommand(['click', '[aria-label="Add harness column"]']);
  runBrowserCommand(['click', '[aria-label="Add harness column"]']);
  runBrowserCommand(['click', '[data-harness="opencode"] [role="combobox"]']);
  runBrowserCommand([
    'find',
    'role',
    'option',
    'click',
    '--name',
    'Codex',
  ]);
  runBrowserCommand([
    'wait',
    '--fn',
    `document.querySelector('[role="listbox"]') == null`,
  ]);

  if (scenario !== 'basic') {
    const label = SCENARIO_LABELS[scenario];
    log(`Selecting scenario "${label}" in Settings.`);
    runBrowserCommand(['click', '[aria-label="Settings"]']);
    runBrowserCommand(['wait', '#arena-scenario-select']);
    runBrowserCommand(['click', '#arena-scenario-select']);
    runBrowserCommand([
      'find',
      'role',
      'option',
      'click',
      '--name',
      label,
      '--exact',
    ]);
    runBrowserCommand([
      'wait',
      '--fn',
      `document.querySelector('[role="listbox"]') == null`,
    ]);
    runBrowserCommand(['click', '[role="dialog"] [aria-label="Close"]']);
    runBrowserCommand([
      'wait',
      '--fn',
      `document.querySelector('[role="dialog"]') == null`,
    ]);
  }

  const state = readArenaStateOrFail({ runBrowserCommand });
  const harnesses = state.columns.map(column => column.harness);
  if (harnesses.join(',') !== EXPECTED_HARNESSES.join(',')) {
    fail(
      `Expected columns ${EXPECTED_HARNESSES.join(', ')}, got: ${harnesses.join(', ')}.`,
    );
  }
  if (state.scenario !== scenario) {
    fail(`Expected scenario "${scenario}", got "${state.scenario}".`);
  }
  return state;
}

export function sendPrompt({
  runBrowserCommand,
  prompt,
}: {
  runBrowserCommand: RunBrowserCommand;
  prompt: string;
}): void {
  runBrowserCommand(['fill', COMPOSER_SELECTOR, prompt]);
  runBrowserCommand(['press', 'Enter']);
}

export function clickCrashButton({
  runBrowserCommand,
}: {
  runBrowserCommand: RunBrowserCommand;
}): void {
  runBrowserCommand(['click', '[aria-label="Crash"]']);
}

export function respondToApproval({
  runBrowserCommand,
  part,
  response,
}: {
  runBrowserCommand: RunBrowserCommand;
  part: WeatherPart;
  response: 'approve' | 'deny';
}): void {
  const approvalId =
    part.approval?.id ?? fail(`Tool call ${part.toolCallId} has no approval.`);
  const selector = `[data-approval-id="${approvalId}"][data-approval-response="${response}"]`;
  runBrowserCommand(['eval', '--stdin'], {
    input: `document.querySelector(${JSON.stringify(selector)})?.scrollIntoView({ block: 'center' })`,
  });
  runBrowserCommand(['click', selector]);
}

export async function readServerReplay({
  harness,
  scenario,
  session,
}: {
  harness: string;
  scenario: ScenarioId;
  session: NonNullable<ColumnState['session']>;
}): Promise<UIChunk[]> {
  const params = new URLSearchParams({ runId: session.runId });
  const response = await fetch(
    `${BASE_URL}/api/harness/${harness}/${scenario}/chat/${encodeURIComponent(session.sessionId)}/stream?${params}`,
    { signal: AbortSignal.timeout(30_000) },
  );
  if (!response.ok) {
    fail(
      `The server replay for ${harness} failed with status ${response.status}.`,
    );
  }
  return (await response.text())
    .split('\n')
    .filter(line => line.startsWith('data: {'))
    .map(line => JSON.parse(line.slice(6)) as UIChunk);
}

export const readReplayChunks = readServerReplay;

export function countChunks({
  chunks,
  type,
  toolCallId,
}: {
  chunks: UIChunk[];
  type: string;
  toolCallId?: string;
}): number {
  return chunks.filter(
    chunk =>
      chunk.type === type &&
      (toolCallId == null || chunk.toolCallId === toolCallId),
  ).length;
}
