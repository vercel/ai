import type { ChildProcess, IOType } from 'node:child_process';
import type { Stream } from 'node:stream';
import { parseJSONRPCMessage, type JSONRPCMessage } from '../json-rpc-message';
import type {
  MCPTransport,
  MCPTransportCloseOptions,
  MCPTransportSendOptions,
} from '../mcp-transport';
import { MCPClientError } from '../../error/mcp-client-error';
import { createChildProcess } from './create-child-process';

const STDIN_CLOSE_TIMEOUT_MS = 1000;
const SIGTERM_TIMEOUT_MS = 1000;
const SIGKILL_TIMEOUT_MS = 1000;

export interface StdioConfig {
  command: string;
  args?: string[];
  env?: Record<string, string>;
  stderr?: IOType | Stream | number;
  cwd?: string;
  shell?: boolean | string;
}

export class StdioMCPTransport implements MCPTransport {
  readonly supportsProtocolVersionDiscovery = true;
  readonly sendsCancellationNotification = true;
  private process?: ChildProcess;
  private abortController: AbortController = new AbortController();
  private readBuffer: ReadBuffer = new ReadBuffer();
  private serverParams: StdioConfig;
  private isClosing = false;
  private hasNotifiedClose = false;
  private processingReadBuffer = false;
  private stdoutEnded = false;
  private processExited = false;
  private exitPromise?: Promise<void>;
  private resolveExit?: () => void;
  private closePromise?: Promise<void>;

  onclose?: () => void;
  onerror?: (error: unknown) => void;
  onmessage?: (message: JSONRPCMessage) => void;

  constructor(server: StdioConfig) {
    this.serverParams = server;
  }

  async start(): Promise<void> {
    if (this.process) {
      throw new MCPClientError({
        message: 'StdioMCPTransport already started.',
      });
    }

    this.abortController = new AbortController();
    this.isClosing = false;
    this.hasNotifiedClose = false;
    this.stdoutEnded = false;
    this.processExited = false;
    this.closePromise = undefined;
    this.exitPromise = new Promise<void>(resolve => {
      this.resolveExit = resolve;
    });

    return new Promise((resolve, reject) => {
      try {
        const process = createChildProcess(
          this.serverParams,
          this.abortController.signal,
        );

        this.process = process;

        this.process.on('error', error => {
          if (this.process !== process) {
            return;
          }

          if (error.name === 'AbortError') {
            this.markProcessExited();
            this.notifyClose();
            return;
          }

          reject(error);
          this.onerror?.(error);
        });

        this.process.on('spawn', () => {
          if (this.process !== process) {
            return;
          }

          resolve();
        });

        this.process.on('exit', () => {
          if (this.process !== process) {
            return;
          }

          this.markProcessExited();
        });

        this.process.on('close', _code => {
          if (this.process !== process) {
            return;
          }

          this.markProcessExited();
          this.process = undefined;
          this.notifyClose();
        });

        this.process.stdin?.on('error', error => {
          if (this.process !== process) {
            return;
          }

          this.onerror?.(error);
        });

        this.process.stdout?.on('data', chunk => {
          if (this.process !== process) {
            return;
          }

          this.readBuffer.append(chunk);
          void this.processReadBuffer();
        });

        this.process.stdout?.on('end', () => {
          if (this.process !== process) {
            return;
          }

          this.stdoutEnded = true;
          if (!this.processingReadBuffer) {
            this.notifyClose();
            void this.close();
          }
        });

        this.process.stdout?.on('error', error => {
          if (this.process !== process) {
            return;
          }

          this.onerror?.(error);
        });
      } catch (error) {
        reject(error);
        this.onerror?.(error);
      }
    });
  }

  private markProcessExited(): void {
    this.processExited = true;
    this.resolveExit?.();
  }

  private notifyClose(): void {
    this.isClosing = true;
    if (this.hasNotifiedClose) {
      return;
    }
    this.hasNotifiedClose = true;
    this.onclose?.();
  }

  private hasProcessExited(child: ChildProcess): boolean {
    return (
      this.processExited || child.exitCode != null || child.signalCode != null
    );
  }

  private async waitForProcessExit(
    child: ChildProcess,
    timeoutMs: number,
    signal?: AbortSignal,
  ): Promise<boolean> {
    if (this.hasProcessExited(child)) {
      return true;
    }

    if (signal?.aborted) {
      return false;
    }

    let timer: ReturnType<typeof setTimeout> | undefined;
    let onAbort: (() => void) | undefined;

    try {
      const candidates: Array<Promise<boolean>> = [
        new Promise<boolean>(resolve => {
          timer = setTimeout(
            () => resolve(this.hasProcessExited(child)),
            timeoutMs,
          );
        }),
      ];

      if (this.exitPromise) {
        candidates.push(this.exitPromise.then(() => true));
      }

      if (signal) {
        candidates.push(
          new Promise<boolean>(resolve => {
            onAbort = () => resolve(false);
            signal.addEventListener('abort', onAbort, { once: true });
          }),
        );
      }

      return await Promise.race(candidates);
    } finally {
      clearTimeout(timer);
      if (onAbort) {
        signal?.removeEventListener('abort', onAbort);
      }
    }
  }

  private async processReadBuffer() {
    if (this.processingReadBuffer) {
      return;
    }

    this.processingReadBuffer = true;
    try {
      while (!this.isClosing) {
        const line = this.readBuffer.readLine();
        if (line === null) {
          break;
        }

        try {
          const message = await deserializeMessage(line);
          if (!this.isClosing) {
            this.onmessage?.(message);
          }
        } catch (error) {
          this.onerror?.(error);
        }
      }
    } finally {
      this.processingReadBuffer = false;
      if (this.stdoutEnded) {
        this.notifyClose();
        void this.close();
      }
    }
  }

  async close(options?: MCPTransportCloseOptions): Promise<void> {
    if (this.closePromise) {
      return this.closePromise;
    }

    this.closePromise = this.performClose(options);
    return this.closePromise;
  }

  private async performClose(
    options?: MCPTransportCloseOptions,
  ): Promise<void> {
    this.isClosing = true;
    const child = this.process;
    this.readBuffer.clear();

    if (child && !this.hasProcessExited(child)) {
      if (
        typeof child.stdin?.end === 'function' &&
        !child.stdin.destroyed &&
        !child.stdin.writableEnded
      ) {
        child.stdin.end();
      }

      if (typeof child.kill !== 'function') {
        this.abortController.abort();
      } else {
        let exited = await this.waitForProcessExit(
          child,
          STDIN_CLOSE_TIMEOUT_MS,
          options?.signal,
        );

        if (!exited) {
          try {
            child.kill('SIGTERM');
          } catch {
            // Process may have exited between check and signal delivery.
          }

          exited = await this.waitForProcessExit(
            child,
            SIGTERM_TIMEOUT_MS,
            options?.signal,
          );
        }

        if (!exited) {
          try {
            child.kill('SIGKILL');
          } catch {
            // Process may have exited between check and signal delivery.
          }

          await this.waitForProcessExit(
            child,
            SIGKILL_TIMEOUT_MS,
            options?.signal,
          );
          this.abortController.abort();
        }
      }
    }

    this.process = undefined;
    this.notifyClose();
  }

  send(
    message: JSONRPCMessage,
    options?: MCPTransportSendOptions,
  ): Promise<void> {
    return new Promise((resolve, reject) => {
      options?.signal?.throwIfAborted();

      if (!this.process?.stdin || this.isClosing) {
        throw new MCPClientError({
          message: 'StdioClientTransport not connected',
        });
      }

      const json = serializeMessage(message);
      if (this.process.stdin.write(json)) {
        resolve();
      } else {
        const stdin = this.process.stdin;
        const onDrain = () => {
          options?.signal?.removeEventListener('abort', onAbort);
          resolve();
        };
        const onAbort = () => {
          stdin.off('drain', onDrain);
          reject(options?.signal?.reason);
        };
        options?.signal?.addEventListener('abort', onAbort, { once: true });
        stdin.once('drain', onDrain);
      }
    });
  }
}

class ReadBuffer {
  private buffer?: Buffer;

  append(chunk: Buffer): void {
    this.buffer = this.buffer ? Buffer.concat([this.buffer, chunk]) : chunk;
  }

  readLine(): string | null {
    if (!this.buffer) return null;

    const index = this.buffer.indexOf('\n');
    if (index === -1) {
      return null;
    }

    const line = this.buffer.toString('utf8', 0, index);
    this.buffer = this.buffer.subarray(index + 1);
    return line;
  }

  clear(): void {
    this.buffer = undefined;
  }
}

function serializeMessage(message: JSONRPCMessage): string {
  return JSON.stringify(message) + '\n';
}

export async function deserializeMessage(
  line: string,
): Promise<JSONRPCMessage> {
  return parseJSONRPCMessage(line);
}
