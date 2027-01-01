import type { ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import type { JSONRPCMessage } from '../json-rpc-message';
import { MCPClientError } from '../../error/mcp-client-error';
import { createChildProcess } from './create-child-process';
import { deserializeMessage, StdioMCPTransport } from './mcp-stdio-transport';

vi.mock('./create-child-process', { spy: true });

interface MockChildProcess {
  stdin: EventEmitter & { write?: ReturnType<typeof vi.fn> };
  stdout: EventEmitter;
  stderr: EventEmitter;
  on: ReturnType<typeof vi.fn>;
  removeAllListeners: ReturnType<typeof vi.fn>;
}

describe('StdioMCPTransport', () => {
  let transport: StdioMCPTransport;
  let mockChildProcess: MockChildProcess;
  let mockStdin: EventEmitter & { write?: ReturnType<typeof vi.fn> };
  let mockStdout: EventEmitter;

  beforeEach(() => {
    vi.clearAllMocks();

    mockStdin = new EventEmitter();
    mockStdout = new EventEmitter();
    mockChildProcess = {
      stdin: mockStdin,
      stdout: mockStdout,
      stderr: new EventEmitter(),
      on: vi.fn(),
      removeAllListeners: vi.fn(),
    };

    vi.mocked(createChildProcess).mockReturnValue(
      mockChildProcess as unknown as ChildProcess,
    );

    transport = new StdioMCPTransport({
      command: 'test-command',
      args: ['--test'],
    });
  });

  afterEach(() => {
    transport.close();
  });

  describe('start', () => {
    it('should successfully start the transport', async () => {
      const stdinOnSpy = vi.spyOn(mockStdin, 'on');
      const stdoutOnSpy = vi.spyOn(mockStdout, 'on');

      mockChildProcess.on.mockImplementation(
        (event: string, callback: () => void) => {
          if (event === 'spawn') {
            callback();
          }
        },
      );

      const startPromise = transport.start();
      await expect(startPromise).resolves.toBeUndefined();

      expect(mockChildProcess.on).toHaveBeenCalledWith(
        'error',
        expect.any(Function),
      );
      expect(mockChildProcess.on).toHaveBeenCalledWith(
        'spawn',
        expect.any(Function),
      );
      expect(mockChildProcess.on).toHaveBeenCalledWith(
        'close',
        expect.any(Function),
      );

      expect(stdinOnSpy).toHaveBeenCalledWith('error', expect.any(Function));
      expect(stdoutOnSpy).toHaveBeenCalledWith('error', expect.any(Function));
      expect(stdoutOnSpy).toHaveBeenCalledWith('data', expect.any(Function));
    });

    it('should throw error if already started', async () => {
      mockChildProcess.on.mockImplementation(
        (event: string, callback: () => void) => {
          if (event === 'spawn') {
            callback();
          }
        },
      );
      const firstStart = transport.start();
      await expect(firstStart).resolves.toBeUndefined();
      const secondStart = transport.start();
      await expect(secondStart).rejects.toThrow(MCPClientError);
    });

    it('should handle spawn errors', async () => {
      const error = new Error('Spawn failed');
      const onErrorSpy = vi.fn();
      transport.onerror = onErrorSpy;

      // simulate `spawn` failure by emitting error event after returning child process
      mockChildProcess.on.mockImplementation(
        (event: string, callback: (err: Error) => void) => {
          if (event === 'error') {
            callback(error);
          }
        },
      );

      const startPromise = transport.start();
      await expect(startPromise).rejects.toThrow('Spawn failed');
      expect(onErrorSpy).toHaveBeenCalledWith(error);
    });
  });

  describe('send', () => {
    beforeEach(async () => {
      mockChildProcess.on.mockImplementation(
        (event: string, callback: () => void) => {
          if (event === 'spawn') {
            callback();
          }
        },
      );
      await transport.start();
    });

    it('should successfully send a message', async () => {
      const message: JSONRPCMessage = {
        jsonrpc: '2.0',
        id: '1',
        method: 'test',
        params: {},
      };

      mockStdin.write = vi.fn().mockReturnValue(true);

      await transport.send(message);

      expect(mockStdin.write).toHaveBeenCalledWith(
        JSON.stringify(message) + '\n',
      );
    });

    it('should handle write backpressure', async () => {
      const message: JSONRPCMessage = {
        jsonrpc: '2.0',
        id: '1',
        method: 'test',
        params: {},
      };

      mockStdin.write = vi.fn().mockReturnValue(false);

      const sendPromise = transport.send(message);

      mockStdin.emit('drain');

      await expect(sendPromise).resolves.toBeUndefined();
    });

    it('should throw error if transport is not connected', async () => {
      await transport.close();

      const message: JSONRPCMessage = {
        jsonrpc: '2.0',
        id: '1',
        method: 'test',
        params: {},
      };

      await expect(transport.send(message)).rejects.toThrow(MCPClientError);
    });

    it('should enable sendsCancellationNotification and reject send when signal is already aborted', async () => {
      expect(transport.sendsCancellationNotification).toBe(true);

      const message: JSONRPCMessage = {
        jsonrpc: '2.0',
        id: '1',
        method: 'test',
        params: {},
      };
      mockStdin.write = vi.fn().mockReturnValue(true);

      const abortController = new AbortController();
      const abortReason = new Error('already aborted');
      abortController.abort(abortReason);

      await expect(
        transport.send(message, { signal: abortController.signal }),
      ).rejects.toBe(abortReason);
      expect(mockStdin.write).not.toHaveBeenCalled();
    });
  });

  describe('message handling', () => {
    const onMessageSpy = vi.fn();

    beforeEach(async () => {
      mockChildProcess.on.mockImplementation(
        (event: string, callback: () => void) => {
          if (event === 'spawn') {
            callback();
          }
        },
      );
      transport.onmessage = onMessageSpy;
      await transport.start();
    });

    it('should handle incoming messages correctly', async () => {
      const message: JSONRPCMessage = {
        jsonrpc: '2.0',
        id: '1',
        method: 'test',
        params: {},
      };

      mockStdout.emit('data', Buffer.from(JSON.stringify(message) + '\n'));
      await vi.waitFor(() => {
        expect(onMessageSpy).toHaveBeenCalledWith(message);
      });
    });

    it('should handle partial messages correctly', async () => {
      const message = {
        jsonrpc: '2.0',
        id: '1',
        method: 'test',
        params: {},
      };

      const messageStr = JSON.stringify(message);
      mockStdout.emit('data', Buffer.from(messageStr.slice(0, 10)));
      mockStdout.emit('data', Buffer.from(messageStr.slice(10) + '\n'));
      await vi.waitFor(() => {
        expect(onMessageSpy).toHaveBeenCalledWith(message);
      });
    });
  });

  describe('deserializeMessage', () => {
    it('should reject payloads containing __proto__ (prototype pollution)', async () => {
      const malicious =
        '{"jsonrpc":"2.0","id":1,"result":{"__proto__":{"polluted":true}}}';

      await expect(
        deserializeMessage(malicious),
      ).rejects.toThrowErrorMatchingInlineSnapshot(
        `
        [AI_JSONParseError: JSON parsing failed: Text: {"jsonrpc":"2.0","id":1,"result":{"__proto__":{"polluted":true}}}.
        Error message: SyntaxError: Object contains forbidden prototype property]
      `,
      );
      expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    });

    it('should reject payloads containing constructor.prototype', async () => {
      const malicious =
        '{"jsonrpc":"2.0","id":1,"result":{"constructor":{"prototype":{"polluted":true}}}}';

      await expect(
        deserializeMessage(malicious),
      ).rejects.toThrowErrorMatchingInlineSnapshot(
        `
        [AI_JSONParseError: JSON parsing failed: Text: {"jsonrpc":"2.0","id":1,"result":{"constructor":{"prototype":{"polluted":true}}}}.
        Error message: SyntaxError: Object contains forbidden prototype property]
      `,
      );
      expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    });
  });

  describe('close', () => {
    const onCloseSpy = vi.fn();

    beforeEach(async () => {
      mockChildProcess.on.mockImplementation(
        (event: string, callback: (code?: number) => void) => {
          if (event === 'spawn') {
            callback();
          } else if (event === 'close') {
            callback(0);
          }
        },
      );
      transport.onclose = onCloseSpy;
      await transport.start();
    });

    it('should close the transport successfully', async () => {
      await transport.close();

      expect(mockChildProcess.on).toHaveBeenCalledWith(
        'close',
        expect.any(Function),
      );
      expect(onCloseSpy).toHaveBeenCalled();
    });
  });

  describe('server closes stdout', () => {
    it('should call onclose once and initiate child cleanup when stdout ends while the process keeps running', async () => {
      let closeCallback: ((code?: number) => void) | undefined;
      mockChildProcess.on.mockImplementation(
        (event: string, callback: (code?: number) => void) => {
          if (event === 'spawn') {
            callback();
          } else if (event === 'close') {
            closeCallback = callback;
          }
        },
      );
      const end = vi.fn();
      (mockStdin as unknown as { end: typeof end }).end = end;
      const onCloseSpy = vi.fn();
      transport.onclose = onCloseSpy;
      await transport.start();

      mockStdout.emit('end');

      expect(onCloseSpy).toHaveBeenCalledTimes(1);
      await vi.waitFor(() => {
        expect(end).toHaveBeenCalledTimes(1);
      });

      closeCallback?.(0);
      expect(onCloseSpy).toHaveBeenCalledTimes(1);
    });

    it('should flush pending buffered messages before calling onclose on stdout end', async () => {
      mockChildProcess.on.mockImplementation(
        (event: string, callback: () => void) => {
          if (event === 'spawn') {
            callback();
          }
        },
      );
      const events: string[] = [];
      transport.onmessage = () => events.push('message');
      transport.onclose = () => events.push('close');
      await transport.start();

      const message: JSONRPCMessage = {
        jsonrpc: '2.0',
        id: '1',
        result: {},
      };
      mockStdout.emit('data', Buffer.from(JSON.stringify(message) + '\n'));
      mockStdout.emit('end');

      await vi.waitFor(() => {
        expect(events).toEqual(['message', 'close']);
      });
    });
  });

  describe('graceful shutdown sequence', () => {
    it('should close stdin before terminating the server', async () => {
      mockChildProcess.on.mockImplementation(
        (event: string, callback: () => void) => {
          if (event === 'spawn') {
            callback();
          }
        },
      );
      await transport.start();

      const end = vi.fn();
      (mockStdin as unknown as { end: typeof end }).end = end;

      await transport.close();

      expect(end).toHaveBeenCalledTimes(1);
    });

    it('should not send signals when the process exits after stdin closes', async () => {
      let exitCallback: (() => void) | undefined;
      mockChildProcess.on.mockImplementation(
        (event: string, callback: () => void) => {
          if (event === 'spawn') {
            callback();
          } else if (event === 'exit') {
            exitCallback = callback;
          }
        },
      );
      const kill = vi.fn();
      (mockChildProcess as unknown as { kill: typeof kill }).kill = kill;
      (mockStdin as unknown as { end: () => void }).end = () => {
        exitCallback?.();
      };

      await transport.start();
      await transport.close();

      expect(kill).not.toHaveBeenCalled();
    });

    it('should escalate from stdin EOF to SIGTERM and SIGKILL when server does not exit', async () => {
      vi.useFakeTimers();
      try {
        mockChildProcess.on.mockImplementation(
          (event: string, callback: () => void) => {
            if (event === 'spawn') {
              callback();
            }
          },
        );
        const order: string[] = [];
        const end = vi.fn(() => {
          order.push('stdin.end');
        });
        const kill = vi.fn((signal?: NodeJS.Signals) => {
          order.push(`kill:${signal}`);
        });
        (mockStdin as unknown as { end: typeof end }).end = end;
        (mockChildProcess as unknown as { kill: typeof kill }).kill = kill;

        await transport.start();

        const closePromise = transport.close();
        expect(end).toHaveBeenCalledTimes(1);
        expect(kill).not.toHaveBeenCalled();

        await vi.advanceTimersByTimeAsync(1000);
        expect(kill).toHaveBeenCalledWith('SIGTERM');
        expect(kill).not.toHaveBeenCalledWith('SIGKILL');

        await vi.advanceTimersByTimeAsync(1000);
        expect(kill).toHaveBeenCalledWith('SIGKILL');

        await vi.advanceTimersByTimeAsync(1000);
        await closePromise;

        expect(order).toEqual(['stdin.end', 'kill:SIGTERM', 'kill:SIGKILL']);
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe('restart race', () => {
    it('should ignore stale events from a previous child process after restart', async () => {
      const createMockChild = () => {
        const listeners = new Map<
          string,
          Array<(...args: unknown[]) => void>
        >();
        const stdin = Object.assign(new EventEmitter(), {
          write: vi.fn().mockReturnValue(true),
          end: vi.fn(),
        });
        const stdout = new EventEmitter();
        const child = {
          stdin,
          stdout,
          stderr: new EventEmitter(),
          on: vi.fn((event: string, callback: (...args: unknown[]) => void) => {
            const list = listeners.get(event) ?? [];
            list.push(callback);
            listeners.set(event, list);
            if (event === 'spawn') {
              callback();
            }
          }),
          emit: (event: string, ...args: unknown[]) => {
            for (const callback of listeners.get(event) ?? []) {
              callback(...args);
            }
          },
          kill: vi.fn(),
          removeAllListeners: vi.fn(),
        };
        return child;
      };

      const firstChild = createMockChild();
      const secondChild = createMockChild();
      // First child exits when stdin ends, simulating a helper keeping stdout open.
      firstChild.stdin.end.mockImplementation(() => {
        firstChild.emit('exit');
      });

      vi.mocked(createChildProcess)
        .mockReturnValueOnce(firstChild as unknown as ChildProcess)
        .mockReturnValueOnce(secondChild as unknown as ChildProcess);

      await transport.start();
      await transport.close();

      const onCloseSpy = vi.fn();
      const onErrorSpy = vi.fn();
      const onMessageSpy = vi.fn();
      transport.onclose = onCloseSpy;
      transport.onerror = onErrorSpy;
      transport.onmessage = onMessageSpy;

      await transport.start();

      // Delayed stdout/process events from the old child arrive after restart.
      const staleMessage: JSONRPCMessage = {
        jsonrpc: '2.0',
        id: 'stale',
        result: {},
      };
      firstChild.stdout.emit(
        'data',
        Buffer.from(JSON.stringify(staleMessage) + '\n'),
      );
      firstChild.stdout.emit('end');
      firstChild.stdout.emit('error', new Error('stale stdout error'));
      firstChild.stdin.emit('error', new Error('stale stdin error'));
      firstChild.emit('exit');
      firstChild.emit('close', 0);
      firstChild.emit('error', new Error('stale process error'));

      // Give any queued async close/buffer work a chance to settle.
      await Promise.resolve();

      expect(onCloseSpy).not.toHaveBeenCalled();
      expect(onErrorSpy).not.toHaveBeenCalled();
      expect(onMessageSpy).not.toHaveBeenCalled();
      expect(secondChild.stdin.end).not.toHaveBeenCalled();
      expect(secondChild.kill).not.toHaveBeenCalled();

      // Verify the restarted transport is still connected to the new child.
      const message: JSONRPCMessage = {
        jsonrpc: '2.0',
        id: '1',
        method: 'ping',
      };
      await transport.send(message);
      expect(secondChild.stdin.write).toHaveBeenCalledWith(
        JSON.stringify(message) + '\n',
      );

      // Verify the old child's delayed 'exit' did not mark the new child as exited.
      secondChild.stdin.end.mockImplementation(() => {
        secondChild.emit('exit');
      });
      await transport.close();
      expect(secondChild.stdin.end).toHaveBeenCalledTimes(1);
    });
  });
});
