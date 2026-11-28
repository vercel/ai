#!/usr/bin/env node

/*
 * Verifies end to end that `examples/durable-harness-e2e-next` uploads an
 * image, renders it in the chat content area, sends it to the harness,
 * survives a crash during a follow-up question about the image, and retains
 * the image in the session after recovery:
 *
 * 1. Starts the app's dev server in the background, on a local World in a
 *    fresh temporary directory, and starts a new `basic` session.
 * 2. Uploads `examples/ai-functions/data/comic-cat.png` via the file input and
 *    waits for the upload preview to appear.
 * 3. Sends a prompt asking the harness to describe what is shown in the image.
 * 4. Verifies the image renders in the chat content area (`img[alt="Image
 *    attachment"]`) and the assistant describes the cat.
 * 5. Sends a follow-up question ("What color are the cat's eyes?") and
 *    immediately forces a server crash via the Crash button.
 * 6. Restarts the dev server, reloads the page, and verifies that the page
 *    recovers, the agent answers the follow-up question about the eye color,
 *    and the uploaded image still renders in the session.
 * 7. Keeps the browser open for 5s after successful execution before closing
 *    the browser and stopping every dev server it started.
 *
 * Usage: `./tools/durable-harness-e2e/test-image-input.mts [--harness <id>]
 * [--record [path]]`. Must run outside of any sandbox, since it starts a
 * server, a browser, and Vercel Sandboxes. With `--harness`, it starts the
 * session on the harness of `packages/harness-<id>-v2` (e.g. `pi` or `fx`),
 * and otherwise on the harness the new session dialog preselects. With
 * `--record`, it records the browser session as a video until it closes the
 * browser, saved to `path` (resolved against the current directory) or to
 * `recording.mp4` in the current directory. Build `@ai-sdk/harness`,
 * `@ai-sdk/harness-pi-v2` and `@ai-sdk/harness-fx-v2` before running.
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
const imagePath = join(repoRoot, 'examples/ai-functions/data/comic-cat.png');
const appPackage = '@example/durable-harness-e2e-next';
const port = 3000;
const baseUrl = `http://localhost:${port}`;
const browserSession = `durable-image-input-${process.pid}`;
const logDir = mkdtempSync(join(tmpdir(), 'durable-image-input-'));
const configuration = 'basic';
const prompt = 'What is shown in this image? Describe it briefly.';
const followUpPrompt = "What color are the cat's eyes?";

const SERVER_READY_TIMEOUT_MS = 120_000;
const SERVER_EXIT_TIMEOUT_MS = 30_000;
const TURN_END_TIMEOUT_MS = 180_000;
const KEEP_OPEN_AFTER_TURN_MS = 5_000;
const POLL_INTERVAL_MS = 500;
const BROWSER_COMMAND_TIMEOUT_MS = 60_000;
const CHAT_INPUT = '[placeholder="Say something..."]';

type DevServer = {
  child: ChildProcess;
  logPath: string;
  exited: Promise<void>;
  hasExited: () => boolean;
};

type ChatState = {
  session?: {
    sessionId: string;
    runId: string;
    sandboxId: string;
    configuration: string;
  };
  harness: string | null;
  turnInProgress: boolean;
  reconnecting: boolean;
  roles: string[];
  userImageCount: number;
  renderedImageCount: number;
  assistantTexts: string[];
  errorText: string | null;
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
  check: () => Promise<T | undefined> | T | undefined;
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
    exited: new Promise(resolve =>
      child.once('exit', () => {
        exited = true;
        resolve();
      }),
    ),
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
          signal: AbortSignal.timeout(2_000),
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
      sleep(5_000).then(() => false),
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
  const userImageCount = messages
    .filter(message => message.role === 'user')
    .flatMap(message => message.parts ?? [])
    .filter(
      part =>
        part.type === 'file' &&
        typeof part.mediaType === 'string' &&
        part.mediaType.startsWith('image/'),
    ).length;
  const assistantTexts = messages
    .filter(message => message.role === 'assistant')
    .map(message =>
      (message.parts ?? [])
        .filter(part => part.type === 'text')
        .map(part => part.text)
        .join(''),
    );
  const renderedImageCount = document.querySelectorAll('img[alt="Image attachment"]').length;
  const errorEl = document.querySelector('.text-red-500');
  return JSON.stringify({
    session,
    harness: sessionStorage.getItem('durable-harness-chat-harness:' + chatId),
    turnInProgress: chat?.turnInProgress ?? false,
    reconnecting: document.body.innerText.includes('Connection lost'),
    roles: messages.map(message => message.role),
    userImageCount,
    renderedImageCount,
    assistantTexts,
    errorText: errorEl?.textContent?.trim() || null,
  });
})()`;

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

async function verify(): Promise<void> {
  const harness = parseHarnessArg();
  if (await isPortInUse()) {
    fail(
      `Port ${port} is already in use. Stop the server listening there first.`,
    );
  }

  const firstServer = await startDevServer();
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
  const initialState = readChatState();
  if (initialState?.session == null) {
    fail('The new session was not stored.');
  }

  log(`Uploading image ${imagePath}.`);
  browser(['upload', 'input[type="file"]', imagePath]);
  browser(['wait', 'img[alt="comic-cat.png"]']);

  log(`Sending prompt on ${harnessId}: ${prompt}`);
  browser(['find', 'placeholder', 'Say something...', 'fill', prompt]);
  browser(['press', 'Enter']);

  const firstTurn = await waitFor({
    description: 'the image description turn to finish',
    timeoutMs: TURN_END_TIMEOUT_MS,
    check: () => {
      const state = readChatState();
      if (state == null) return undefined;
      if (state.errorText != null) {
        fail(`Chat displayed an error: ${state.errorText}`);
      }
      return !state.turnInProgress &&
        state.roles.length === 2 &&
        (state.assistantTexts[0]?.trim().length ?? 0) > 0
        ? state
        : undefined;
    },
  });

  const firstAnswer = firstTurn.assistantTexts[0] ?? '';
  if (firstTurn.userImageCount !== 1) {
    fail(
      `Expected 1 uploaded image part in user message, got ${firstTurn.userImageCount}.`,
    );
  }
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

  const warmup = await fetch(
    `${baseUrl}/api/harness/${harnessId}/${configuration}/crash`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    },
  );
  if (warmup.status !== 400) {
    fail(`Could not warm up the crash route (status ${warmup.status}).`);
  }

  log(
    `Sending follow-up prompt and immediately forcing a crash: ${followUpPrompt}`,
  );
  browser(['find', 'placeholder', 'Say something...', 'fill', followUpPrompt]);
  browser(['press', 'Enter']);

  const crashDeadline = Date.now() + SERVER_EXIT_TIMEOUT_MS;
  while (!firstServer.hasExited()) {
    if (Date.now() > crashDeadline) {
      fail(
        `The dev server did not crash within ${SERVER_EXIT_TIMEOUT_MS / 1000}s. See ${firstServer.logPath}.`,
      );
    }
    try {
      browser(['find', 'role', 'button', 'click', '--name', 'Crash']);
    } catch {
      if (firstServer.hasExited()) break;
    }
    const crashed = await Promise.race([
      firstServer.exited.then(() => true),
      sleep(150).then(() => false),
    ]);
    if (crashed) break;
  }

  await waitFor({
    description: `port ${port} to be released`,
    timeoutMs: SERVER_EXIT_TIMEOUT_MS,
    check: async () => ((await isPortInUse()) ? undefined : true),
  });
  log('The dev server crashed during the follow-up turn.');

  await startDevServer();

  log('Reloading the page to recover the follow-up turn.');
  browser(['reload']);
  browser(['wait', CHAT_INPUT]);

  const recovered = await waitFor({
    description: 'the follow-up turn to finish after recovery',
    timeoutMs: TURN_END_TIMEOUT_MS,
    check: () => {
      const state = readChatState();
      if (state == null) return undefined;
      if (state.errorText != null && !state.reconnecting) {
        fail(`Chat displayed an error after recovery: ${state.errorText}`);
      }
      return !state.turnInProgress &&
        !state.reconnecting &&
        state.roles.join(',') === 'user,assistant,user,assistant' &&
        (state.assistantTexts[1]?.trim().length ?? 0) > 0
        ? state
        : undefined;
    },
  });

  if (recovered.session?.runId !== initialState.session.runId) {
    fail('Recovery did not retain the same agent session.');
  }
  if (recovered.userImageCount !== 1 || recovered.renderedImageCount < 1) {
    fail(
      `Expected the uploaded image to remain rendered after recovery (userImageCount=${recovered.userImageCount}, renderedImageCount=${recovered.renderedImageCount}).`,
    );
  }
  const followUpAnswer = recovered.assistantTexts[1] ?? '';
  if (
    !/\b(green|teal|emerald|turquoise|blue[- ]?green)\b/i.test(followUpAnswer)
  ) {
    fail(
      `Expected follow-up answer to describe the cat's green/teal eyes, got: ${followUpAnswer}`,
    );
  }
  log(
    `Recovered follow-up answer (${followUpAnswer.length} chars): ${followUpAnswer.slice(0, 160)}`,
  );

  log(
    `Keeping the browser open for ${KEEP_OPEN_AFTER_TURN_MS / 1000}s after completion.`,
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
  for (const server of devServers) {
    await stopDevServer(server);
  }
}

process.once('SIGINT', () => {
  void cleanUp().finally(() => process.exit(130));
});

try {
  await verify();
  log(
    'PASSED: image upload renders in the content area, survives a crash during a follow-up question, and recovers cleanly.',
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
