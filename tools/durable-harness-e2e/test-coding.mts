#!/usr/bin/env node

/*
 * Exercises the `ai-sdk-coding` configuration in `examples/durable-harness-e2e-next`
 * through a headed agent-browser session. Sends the coding prompt asking the
 * agent to add `gemini-5-neon` using the `update-provider-models` skill,
 * verifies the turn finishes cleanly with tool calls and a non-empty response,
 * survives a page reload, and replays cleanly from the durable stream.
 *
 * Usage: `./tools/durable-harness-e2e/test-coding.mts [--harness <id>]
 * [--record [path]]`. Without `--harness`, uses the dialog's preselected
 * harness. Run outside a sandbox, with `agent-browser` installed and the
 * example app's Vercel Sandbox and AI Gateway credentials configured.
 *
 * Refuses to use an occupied port, keeps its local World in a fresh temporary
 * directory, and closes its browser and all servers it starts on exit.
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
const port = 3000;
const baseUrl = `http://localhost:${port}`;
const browserSession = `durable-coding-${process.pid}`;
const logDir = mkdtempSync(join(tmpdir(), 'durable-coding-'));
const configuration = 'ai-sdk-coding';
const prompt =
  'Using the `update-provider-models` skill, add the new `gemini-5-neon` model.';

const SERVER_TIMEOUT_MS = 120_000;
const TURN_TIMEOUT_MS = 600_000;
const KEEP_OPEN_AFTER_TURN_MS = 5_000;

type DevServer = {
  child: ChildProcess;
  logPath: string;
  exited: Promise<void>;
  hasExited: () => boolean;
};

type ToolPart = {
  type: string;
  toolName?: string;
  toolCallId: string;
  state: string;
  output?: unknown;
  errorText?: string;
};

type ChatState = {
  session?: {
    sessionId: string;
    runId: string;
    sandboxId: string;
    configuration: string;
  };
  harness: string | null;
  heading: string;
  turnInProgress: boolean;
  roles: string[];
  assistantText: string;
  tools: ToolPart[];
  alertMessage: string | null;
};

const devServers: DevServer[] = [];
let browserOpened = false;
const recording = createBrowserRecording({
  runBrowserCommand: browser,
  log,
});

function log(message: string): void {
  console.log(`[verify] ${message}`);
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
      throw new Error(`Timed out waiting for ${description}.`);
    }
    await sleep(1_000);
  }
}

async function startDevServer(): Promise<DevServer> {
  const logPath = join(logDir, `dev-server-${devServers.length + 1}.log`);
  const logFd = openSync(logPath, 'a');
  const child = spawn(
    'pnpm',
    ['--filter', '@example/durable-harness-e2e-next', 'dev'],
    {
      cwd: repoRoot,
      detached: true,
      stdio: ['ignore', logFd, logFd],
      env: {
        ...process.env,
        HARNESS_WORLD: 'local',
        WORKFLOW_LOCAL_DATA_DIR: join(logDir, 'world'),
      },
    },
  );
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
  log(`Started dev server ${child.pid}, logging to ${logPath}.`);
  await waitFor({
    description: 'the dev server to serve the app',
    timeoutMs: SERVER_TIMEOUT_MS,
    check: async () => {
      if (server.hasExited()) {
        throw new Error(`Dev server exited while starting. See ${logPath}.`);
      }
      try {
        const response = await fetch(baseUrl, {
          signal: AbortSignal.timeout(2_000),
        });
        await response.body?.cancel();
        return response.ok ? true : undefined;
      } catch {}
    },
  });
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
    if (
      await Promise.race([
        server.exited.then(() => true),
        sleep(5_000).then(() => false),
      ])
    ) {
      return;
    }
  }
}

function browser(args: string[]): string {
  return execFileSync('agent-browser', ['--session', browserSession, ...args], {
    encoding: 'utf8',
    stdio: ['pipe', 'pipe', 'pipe'],
    timeout: 60_000,
  }).trim();
}

function evaluate<T>(script: string): T {
  const output = execFileSync(
    'agent-browser',
    ['--session', browserSession, 'eval', '--stdin'],
    {
      input: script,
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
      timeout: 60_000,
    },
  );
  let value: unknown = JSON.parse(output);
  if (typeof value === 'string') value = JSON.parse(value);
  return value as T;
}

const readChatStateScript = `(() => {
  const chatId = sessionStorage.getItem('durable-harness-basic-chat-id');
  const session = JSON.parse(sessionStorage.getItem('durable-harness-agent-session:' + chatId));
  const chat = JSON.parse(sessionStorage.getItem('durable-harness-chat-state:' + chatId));
  const messages = chat?.messages ?? [];
  const last = messages.at(-1);
  const parts = last?.role === 'assistant' ? last.parts : [];
  const alertEl = document.querySelector('[role="alert"]');
  return {
    session,
    harness: sessionStorage.getItem('durable-harness-chat-harness:' + chatId),
    heading: document.querySelector('h1')?.textContent ?? '',
    turnInProgress: chat?.turnInProgress ?? false,
    roles: messages.map(message => message.role),
    assistantText: parts.filter(part => part.type === 'text').map(part => part.text).join(''),
    tools: parts.filter(part => part.type === 'dynamic-tool' || part.type.startsWith('tool-')),
    alertMessage: alertEl?.textContent?.trim() || null,
  };
})()`;

function readChatState(): ChatState {
  return evaluate<ChatState>(readChatStateScript);
}

function sendPrompt(text: string): void {
  browser(['find', 'placeholder', 'Say something...', 'fill', text]);
  browser(['press', 'Enter']);
}

function verifyConfiguration({
  state,
  harnessId,
}: {
  state: ChatState;
  harnessId: string;
}): void {
  if (
    state.harness !== harnessId ||
    state.session?.configuration !== configuration ||
    !state.heading.includes('AI SDK Coding')
  ) {
    throw new Error(
      'The page did not retain the selected harness/configuration.',
    );
  }
}

async function verify(): Promise<void> {
  const harness = parseHarnessArg();
  if (await isPortInUse()) {
    throw new Error(`Port ${port} is in use. Stop that server before running.`);
  }
  await startDevServer();
  browser([...browserLaunchArgs, 'open', baseUrl]);
  browserOpened = true;
  recording.start();
  browser(['wait', '[placeholder="Say something..."]']);

  const harnessId = await startNewSession({
    runBrowserCommand: browser,
    harness,
    configuration,
    log,
  });
  const session = readChatState().session;
  if (session == null) throw new Error('The new session was not stored.');

  log(`Sending prompt on ${harnessId}: "${prompt}"`);
  sendPrompt(prompt);

  const completed = await waitFor({
    description: 'the coding turn to finish',
    timeoutMs: TURN_TIMEOUT_MS,
    check: () => {
      const state = readChatState();
      if (state.alertMessage != null) {
        throw new Error(`Chat displayed an alert: ${state.alertMessage}`);
      }
      return !state.turnInProgress &&
        state.roles.at(-1) === 'assistant' &&
        state.assistantText.trim().length > 0
        ? state
        : undefined;
    },
  });
  verifyConfiguration({ state: completed, harnessId });

  if (completed.tools.length === 0) {
    throw new Error('Expected at least one tool call during the coding task.');
  }
  if (!/gemini-5-neon/i.test(completed.assistantText)) {
    throw new Error(
      `Expected assistant response to reference gemini-5-neon, got: ${completed.assistantText}`,
    );
  }
  log(
    `Coding turn finished with ${completed.tools.length} tool call(s) and ${completed.assistantText.length} chars.`,
  );

  browser(['reload']);
  browser(['wait', '[placeholder="Say something..."]']);
  const reloaded = readChatState();
  verifyConfiguration({ state: reloaded, harnessId });
  if (reloaded.assistantText !== completed.assistantText) {
    throw new Error('Reload changed the assistant response.');
  }
  if (JSON.stringify(reloaded.tools) !== JSON.stringify(completed.tools)) {
    throw new Error('Reload changed the completed tool calls.');
  }

  const params = new URLSearchParams({ runId: session.runId });
  const response = await fetch(
    `${baseUrl}/api/harness/${harnessId}/${configuration}/chat/${session.sessionId}/stream?${params}`,
    { signal: AbortSignal.timeout(30_000) },
  );
  if (!response.ok) throw new Error(`Replay failed: ${response.status}.`);
  const rawReplay = await response.text();
  const chunks = rawReplay
    .split('\n')
    .filter(line => line.startsWith('data: {'))
    .map(line => JSON.parse(line.slice(6)));
  if (chunks.filter(chunk => chunk.type === 'finish').length !== 1) {
    throw new Error(
      'The durable server replay does not contain a completed turn.',
    );
  }
  log('Reload and durable server replay matched.');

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
  log('PASSED: ai-sdk-coding completed cleanly.');
} catch (error) {
  console.error(
    `[verify] FAILED: ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exitCode = 1;
} finally {
  await cleanUp();
  log(`Dev server logs and local World: ${logDir}`);
}
