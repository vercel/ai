#!/usr/bin/env node

/*
 * Exercises the recipe-structured-output configuration in the durable harness
 * example through a headed agent-browser session with a mid-turn server crash:
 *
 * 1. Prompts "Give me a German Gulasch recipe." and waits for the structured
 *    JSON recipe response to finish streaming.
 * 2. Prompts "Replace the beef with ostrich meat."
 * 3. Forces a server crash 1 second after submitting the second prompt, then
 *    restarts the dev server and verifies the app recovers and completes the
 *    second turn with a valid structured JSON recipe containing ostrich meat.
 *
 * Usage: `./tools/durable-harness-e2e/test-structured-output.mts --harness ai-sdk`
 * (or `fx`), optionally with `--record [path]`. Without --harness, uses the
 * dialog's preselected harness. Run outside a sandbox, with agent-browser
 * installed and the example app's Vercel Sandbox and AI Gateway credentials
 * configured. Build @ai-sdk/harness, @ai-sdk/harness-ai-sdk, and
 * @ai-sdk/harness-fx-v2 before running.
 *
 * Refuses to use an occupied port, keeps its local World in a fresh temporary
 * directory, and closes its browser and all servers it starts on exit.
 */

import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { closeSync, mkdtempSync, openSync, readFileSync } from 'node:fs';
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
const browserSession = `durable-structured-output-${process.pid}`;
const logDir = mkdtempSync(join(tmpdir(), 'durable-structured-output-'));
const configuration = 'recipe-structured-output';
const firstPrompt = 'Give me a German Gulasch recipe.';
const secondPrompt = 'Replace the beef with ostrich meat.';
const CRASH_AFTER_MS = 1_000;
const FINAL_VIEW_MS = 5_000;
const SERVER_TIMEOUT_MS = 120_000;
const SERVER_EXIT_TIMEOUT_MS = 15_000;
const TURN_TIMEOUT_MS = 180_000;

type DevServer = {
  child: ChildProcess;
  logPath: string;
  exited: Promise<void>;
  hasExited: () => boolean;
};

type ChatState = {
  chatId: string | null;
  session?: {
    sessionId: string;
    runId: string;
    sandboxId: string;
    configuration: string;
  };
  harness: string | null;
  heading: string;
  turnInProgress: boolean;
  reconnecting: boolean;
  roles: string[];
  assistantTexts: string[];
  codeBlockCount: number;
};

type RecipeOutput = {
  recipe: {
    name: string;
    ingredients: Array<{
      name: string;
      amount: number;
      unit: 'oz' | 'fl oz' | 'cup' | 'gallon';
    }>;
    steps: string[];
  };
};

const VALID_UNITS = new Set(['oz', 'fl oz', 'cup', 'gallon']);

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
    await sleep(500);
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
          signal: AbortSignal.timeout(2000),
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
        sleep(5000).then(() => false),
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
  const assistantTexts = messages
    .filter(message => message.role === 'assistant')
    .map(message =>
      (message.parts ?? [])
        .filter(part => part.type === 'text')
        .map(part => part.text)
        .join(''),
    );
  const reconnecting = Array.from(document.querySelectorAll('p')).some(
    element => /reconnecting/i.test(element.textContent ?? ''),
  );
  return {
    chatId,
    session,
    harness: sessionStorage.getItem('durable-harness-chat-harness:' + chatId),
    heading: document.querySelector('h1')?.textContent ?? '',
    turnInProgress: chat?.turnInProgress ?? false,
    reconnecting,
    roles: messages.map(message => message.role),
    assistantTexts,
    codeBlockCount: document.querySelectorAll('pre code').length,
  };
})()`;

function readChatState(): ChatState {
  return evaluate<ChatState>(readChatStateScript);
}

function sendPrompt(text: string): void {
  browser(['find', 'placeholder', 'Say something...', 'fill', text]);
  browser(['press', 'Enter']);
}

function parseAndValidateRecipe(options: {
  label: string;
  text: string;
}): RecipeOutput {
  let parsed: unknown;
  try {
    parsed = JSON.parse(options.text);
  } catch (error) {
    throw new Error(
      `${options.label}: expected valid JSON, got: ${options.text} (${String(error)})`,
    );
  }
  const record = parsed as Partial<RecipeOutput>;
  const recipe = record?.recipe;
  if (
    recipe == null ||
    typeof recipe !== 'object' ||
    typeof recipe.name !== 'string' ||
    recipe.name.trim().length === 0 ||
    !Array.isArray(recipe.ingredients) ||
    recipe.ingredients.length === 0 ||
    !Array.isArray(recipe.steps) ||
    recipe.steps.length === 0
  ) {
    throw new Error(
      `${options.label}: JSON did not match the recipe schema: ${options.text}`,
    );
  }
  for (const ingredient of recipe.ingredients) {
    if (
      typeof ingredient?.name !== 'string' ||
      typeof ingredient?.amount !== 'number' ||
      !VALID_UNITS.has(ingredient?.unit)
    ) {
      throw new Error(
        `${options.label}: invalid ingredient in recipe JSON: ${JSON.stringify(ingredient)}`,
      );
    }
  }
  return record as RecipeOutput;
}

async function verify(): Promise<void> {
  const harness = parseHarnessArg();
  if (await isPortInUse()) {
    throw new Error(`Port ${port} is in use. Stop that server before running.`);
  }

  const firstServer = await startDevServer();

  log(`Opening ${baseUrl} in the headed browser session ${browserSession}.`);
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
  const initialState = readChatState();
  const session = initialState.session;
  if (session == null) throw new Error('The new session was not stored.');
  if (
    initialState.harness !== harnessId ||
    session.configuration !== configuration ||
    !initialState.heading.includes('Recipe Structured Output')
  ) {
    throw new Error(
      'The page did not retain the selected harness/configuration.',
    );
  }

  log(`Sending first prompt: "${firstPrompt}"`);
  sendPrompt(firstPrompt);

  const firstCompleted = await waitFor({
    description: 'the first structured output turn to finish',
    timeoutMs: TURN_TIMEOUT_MS,
    check: () => {
      const state = readChatState();
      return !state.turnInProgress &&
        !state.reconnecting &&
        state.roles.join(',') === 'user,assistant' &&
        (state.assistantTexts[0]?.trim().length ?? 0) > 0
        ? state
        : undefined;
    },
  });

  const firstRecipe = parseAndValidateRecipe({
    label: 'Turn 1',
    text: firstCompleted.assistantTexts[0],
  });
  if (firstCompleted.codeBlockCount < 1) {
    throw new Error(
      'Expected the first JSON response to be rendered inside a code block.',
    );
  }
  log(
    `Turn 1 completed with recipe "${firstRecipe.recipe.name}" (${firstRecipe.recipe.ingredients.length} ingredients, ${firstCompleted.codeBlockCount} code block(s)).`,
  );

  log(`Sending second prompt: "${secondPrompt}"`);
  sendPrompt(secondPrompt);

  log(`Waiting ${CRASH_AFTER_MS}ms before forcing a server crash.`);
  await sleep(CRASH_AFTER_MS);

  log('Clicking Crash.');
  browser(['find', 'role', 'button', 'click', '--name', 'Crash']);

  const crashed = await Promise.race([
    firstServer.exited.then(() => true),
    sleep(SERVER_EXIT_TIMEOUT_MS).then(() => false),
  ]);
  if (!crashed) {
    throw new Error(
      `The dev server did not crash within ${SERVER_EXIT_TIMEOUT_MS / 1000}s. See ${firstServer.logPath}.`,
    );
  }
  await waitFor({
    description: `port ${port} to be released`,
    timeoutMs: SERVER_EXIT_TIMEOUT_MS,
    check: async () => ((await isPortInUse()) ? undefined : true),
  });
  log('The dev server crashed.');

  const secondServer = await startDevServer();

  log('Reloading the page.');
  browser(['reload']);
  browser(['wait', '[placeholder="Say something..."]']);

  const secondCompleted = await waitFor({
    description: 'the second structured output turn to recover and finish',
    timeoutMs: TURN_TIMEOUT_MS,
    check: () => {
      const state = readChatState();
      return !state.turnInProgress &&
        !state.reconnecting &&
        state.roles.join(',') === 'user,assistant,user,assistant' &&
        (state.assistantTexts[1]?.trim().length ?? 0) > 0
        ? state
        : undefined;
    },
  });

  const secondRecipe = parseAndValidateRecipe({
    label: 'Turn 2',
    text: secondCompleted.assistantTexts[1],
  });
  const secondJsonLower = JSON.stringify(secondRecipe).toLowerCase();
  if (!secondJsonLower.includes('ostrich')) {
    throw new Error(
      `Expected Turn 2 recipe to mention ostrich meat, got: ${secondCompleted.assistantTexts[1]}`,
    );
  }
  if (secondCompleted.codeBlockCount < 2) {
    throw new Error(
      `Expected both JSON responses to be rendered in code blocks, found ${secondCompleted.codeBlockCount}.`,
    );
  }
  log(
    `Turn 2 recovered and completed with recipe "${secondRecipe.recipe.name}" (${secondRecipe.recipe.ingredients.length} ingredients).`,
  );

  const params = new URLSearchParams({ runId: session.runId });
  const replayResponse = await fetch(
    `${baseUrl}/api/harness/${harnessId}/${configuration}/chat/${encodeURIComponent(session.sessionId)}/stream?${params}`,
    { signal: AbortSignal.timeout(30_000) },
  );
  if (!replayResponse.ok) {
    throw new Error(`Replay failed: ${replayResponse.status}.`);
  }
  const replayText = await replayResponse.text();
  if (!replayText.includes('"type":"finish"')) {
    throw new Error('The durable server replay does not end with `finish`.');
  }

  const recoveryLogged = readFileSync(secondServer.logPath, 'utf8').includes(
    session.runId,
  );
  log(
    recoveryLogged
      ? 'The restarted dev server ran a recovery drive for the session.'
      : 'The restarted dev server did not log a recovery drive for the session.',
  );

  log(`Leaving the browser open for ${FINAL_VIEW_MS / 1000}s before closing.`);
  await sleep(FINAL_VIEW_MS);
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
  log(
    'PASSED: recipe-structured-output completed Turn 1, survived a crash during Turn 2, and recovered with ostrich meat.',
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
