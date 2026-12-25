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
          this.process = undefined;
          this.onclose?.();
        });

        this.process.stdin?.on('error', error => {
          this.onerror?.(error);
        });

        this.process.stdout?.on('data', chunk => {
          this.readBuffer.append(chunk);
          void this.processReadBuffer();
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
    this.abortController.abort();
    this.process = undefined;
    this.readBuffer.clear();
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
  // Chunks of the current incomplete line. Chunks before `scanned` have no
  // newline, so each byte is copied and searched once.
  private chunks: Buffer[] = [];
  private scanned = 0;

  append(chunk: Buffer): void {
    this.chunks.push(chunk);
  }

  readLine(): string | null {
    for (; this.scanned < this.chunks.length; this.scanned++) {
      const chunk = this.chunks[this.scanned];
      const index = chunk.indexOf(0x0a);
      if (index === -1) {
        continue;
      }

      const line = Buffer.concat([
        ...this.chunks.slice(0, this.scanned),
        chunk.subarray(0, index),
      ]).toString('utf8');
      const rest = chunk.subarray(index + 1);
      this.chunks = this.chunks.slice(this.scanned + 1);
      if (rest.length > 0) {
        this.chunks.unshift(rest);
      }
      this.scanned = 0;
      return line;
    }
    return null;
  }

  clear(): void {
    this.chunks = [];
    this.scanned = 0;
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
