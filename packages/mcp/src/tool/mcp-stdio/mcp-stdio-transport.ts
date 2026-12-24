import type { ChildProcess, IOType } from 'node:child_process';
import type { Stream } from 'node:stream';
import { parseJSONRPCMessage, type JSONRPCMessage } from '../json-rpc-message';
import type { MCPTransport, MCPTransportSendOptions } from '../mcp-transport';
import { MCPClientError } from '../../error/mcp-client-error';
import { createChildProcess } from './create-child-process';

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

    return new Promise((resolve, reject) => {
      try {
        const process = createChildProcess(
          this.serverParams,
          this.abortController.signal,
        );

        this.process = process;

        this.process.on('error', error => {
          if (error.name === 'AbortError') {
            this.onclose?.();
            return;
          }

          reject(error);
          this.onerror?.(error);
        });

        this.process.on('spawn', () => {
          resolve();
        });

        this.process.on('close', _code => {
          if (this.process) {
            this.process = undefined;
            this.readBuffer.clear();
            this.onclose?.();
          }
        });

        this.process.stdin?.on('error', error => {
          this.onerror?.(error);
        });

        this.process.stdout?.on('data', chunk => {
          this.readBuffer.append(chunk);
          void this.processReadBuffer();
        });

        this.process.stdout?.on('end', () => {
          void this.close();
        });

        this.process.stdout?.on('error', error => {
          this.onerror?.(error);
        });
      } catch (error) {
        reject(error);
        this.onerror?.(error);
      }
    });
  }

  private async processReadBuffer() {
    while (true) {
      const line = this.readBuffer.readLine();
      if (line === null) {
        break;
      }

      try {
        const message = await deserializeMessage(line);
        this.onmessage?.(message);
      } catch (error) {
        this.onerror?.(error);
      }
    }
  }

  async close(): Promise<void> {
    const child = this.process;
    if (!child) {
      this.readBuffer.clear();
      return;
    }

    this.process = undefined;
    this.readBuffer.clear();

    const waitForExit = (timeoutMs: number): Promise<boolean> => {
      if (child.exitCode != null || child.signalCode != null) {
        return Promise.resolve(true);
      }

      return new Promise(resolve => {
        let settled = false;
        const finish = (exited: boolean) => {
          if (settled) {
            return;
          }
          settled = true;
          clearTimeout(timer);
          child.off?.('close', onExit);
          child.off?.('exit', onExit);
          // oxlint-disable-next-line eslint-plugin-promise(no-multiple-resolved)
          resolve(exited);
        };
        const onExit = () => finish(true);
        const timer = setTimeout(() => finish(false), timeoutMs);

        child.once?.('close', onExit);
        child.once?.('exit', onExit);
      });
    };

    child.stdin?.end?.();

    if (!(await waitForExit(100))) {
      this.abortController.abort();

      if (!(await waitForExit(500))) {
        child.kill?.('SIGKILL');
      }
    }

    this.onclose?.();
  }

  send(
    message: JSONRPCMessage,
    options?: MCPTransportSendOptions,
  ): Promise<void> {
    return new Promise((resolve, reject) => {
      options?.signal?.throwIfAborted();

      if (!this.process?.stdin) {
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
