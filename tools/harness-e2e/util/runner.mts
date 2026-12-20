import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { closeSync, mkdtempSync, openSync } from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { createBrowserRecording } from './browser-recording.mts';
import { browserLaunchArgs } from './browser-window.mts';

export const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
export const APP_PACKAGE = '@example/harness-e2e-next';
export const PORT = 3000;
export const BASE_URL = `http://localhost:${PORT}`;
export const CHAT_INPUT = '[placeholder="Say something..."]';

export const SERVER_READY_TIMEOUT_MS = 120_000;
export const APPROVAL_REQUEST_TIMEOUT_MS = 120_000;
export const TURN_END_TIMEOUT_MS = 180_000;
export const KEEP_OPEN_AFTER_TURN_MS = 5_000;
export const POLL_INTERVAL_MS = 500;
export const BROWSER_COMMAND_TIMEOUT_MS = 60_000;

export type DevServer = {
  child: ChildProcess;
  logPath: string;
  exited: Promise<void>;
  hasExited: () => boolean;
};

export type DomApproval = {
  approvalId: string;
  partText: string;
};

export type DomMessage = {
  role: 'user' | 'assistant';
  text: string;
  codeBlocks: string[];
  deniedTexts: string[];
  errorTexts: string[];
  approvals: DomApproval[];
};

export type DomChatState = {
  heading: string;
  inputDisabled: boolean;
  loadingSpinner: boolean;
  renderedImageCount: number;
  chatErrorText: string | null;
  messages: DomMessage[];
};

const READ_DOM_CHAT_STATE_SCRIPT = `(() => {
  const input = document.querySelector('[placeholder="Say something..."]');
  const messageEls = Array.from(document.querySelectorAll('div.mb-3')).filter(
    el => el.firstElementChild?.tagName === 'STRONG',
  );
  const messages = messageEls.map(el => {
    const label = el.firstElementChild?.textContent?.trim() ?? '';
    const role = label.startsWith('You') ? 'user' : 'assistant';
    const partEls = Array.from(el.children).slice(1);
    const approvals = [];
    for (const partEl of partEls) {
      const approveBtn = partEl.querySelector('[data-approval-response="approve"]');
      const approvalId = approveBtn?.getAttribute('data-approval-id');
      if (approvalId) {
        approvals.push({
          approvalId,
          partText: partEl.textContent?.trim() ?? '',
        });
      }
    }
    const codeBlocks = Array.from(el.querySelectorAll('pre code')).map(
      node => node.textContent ?? '',
    );
    const redTexts = Array.from(el.querySelectorAll('.text-red-500, .text-red-600'))
      .map(node => node.textContent?.trim() ?? '')
      .filter(Boolean);
    const deniedTexts = redTexts.filter(text => /denied/i.test(text));
    const errorTexts = redTexts.filter(text => /^Error:/i.test(text));
    const fullText = (el.textContent ?? '').replace(/^(You|AI):\\s*/, '').trim();
    return {
      role,
      text: fullText,
      codeBlocks,
      deniedTexts,
      errorTexts,
      approvals,
    };
  });
  const chatErrorEl = document.querySelector('div.mt-4 > .text-red-500');
  return JSON.stringify({
    heading: document.querySelector('h1')?.textContent?.trim() ?? '',
    inputDisabled: input ? input.disabled : true,
    loadingSpinner: document.querySelector('[aria-label="Loading"]') != null,
    renderedImageCount: document.querySelectorAll('img[alt="Image attachment"]').length,
    chatErrorText: chatErrorEl?.textContent?.trim() || null,
    messages,
  });
})()`;

export function log(message: string): void {
  console.log(`[verify] ${message}`);
}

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

export function createE2ERunner({ name }: { name: string }) {
  const browserSession = `${name}-${process.pid}`;
  const logDir = mkdtempSync(join(tmpdir(), `${name}-`));
  const devServers: DevServer[] = [];
  let browserOpened = false;

  function browser(args: string[], options: { input?: string } = {}): string {
    return execFileSync(
      'agent-browser',
      ['--session', browserSession, ...args],
      {
        encoding: 'utf8',
        input: options.input,
        stdio: ['pipe', 'pipe', 'pipe'],
        timeout: BROWSER_COMMAND_TIMEOUT_MS,
      },
    ).trim();
  }

  const recording = createBrowserRecording({ runBrowserCommand: browser, log });

  async function startDevServer(): Promise<DevServer> {
    const logPath = join(logDir, `dev-server-${devServers.length + 1}.log`);
    const logFd = openSync(logPath, 'a');
    const child = spawn('pnpm', ['--filter', APP_PACKAGE, 'dev'], {
      cwd: repoRoot,
      detached: true,
      stdio: ['ignore', logFd, logFd],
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
            signal: AbortSignal.timeout(2_000),
          });
          await response.body?.cancel();
          return response.ok ? true : undefined;
        } catch {}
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

  function openRoute({ routePath }: { routePath: string }): void {
    const url = `${BASE_URL}${routePath}`;
    log(`Opening ${url} in headed browser session ${browserSession}.`);
    browser([...browserLaunchArgs, 'open', url]);
    browserOpened = true;
    recording.start();
    browser(['wait', CHAT_INPUT]);
  }

  function readChatState(): DomChatState | undefined {
    try {
      let value: unknown = JSON.parse(
        browser(['eval', '--stdin'], { input: READ_DOM_CHAT_STATE_SCRIPT }),
      );
      if (typeof value === 'string') value = JSON.parse(value);
      return value as DomChatState;
    } catch {
      return undefined;
    }
  }

  function sendPrompt(prompt: string): void {
    browser(['find', 'placeholder', 'Say something...', 'fill', prompt]);
    browser(['press', 'Enter']);
  }

  function respondToApproval({
    approvalId,
    response,
  }: {
    approvalId: string;
    response: 'approve' | 'deny';
  }): void {
    const selector = `[data-approval-id="${approvalId}"][data-approval-response="${response}"]`;
    browser(['eval', '--stdin'], {
      input: `document.querySelector(${JSON.stringify(selector)})?.scrollIntoView({ block: 'center' })`,
    });
    browser(['click', selector]);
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

  return {
    logDir,
    browser,
    startDevServer,
    openRoute,
    readChatState,
    sendPrompt,
    respondToApproval,
    cleanUp,
  };
}
