import type {
  Experimental_SandboxSession as SandboxSession,
  Experimental_WritableSandboxProcess as WritableSandboxProcess,
} from '@ai-sdk/provider-utils';
import { vi } from 'vitest';

/**
 * Sandbox with one process that keeps running when its handle detaches. Each
 * handle of `spawn()` and `attach()` replays the whole stdout of the process
 * and follows it. The process writes what `answer` returns for its stdin to its
 * stdout.
 */
export function createReconnectableSandbox(
  options: { answer?: (input: string) => string | undefined } = {},
) {
  let stdout = '';
  let stdin = '';
  let exitCode: number | undefined;
  let stdoutHeld = false;
  const followers = new Set<() => void>();
  const notify = () => followers.forEach(follow => follow());
  const kill = vi.fn(async () => {
    exitCode ??= 137;
    notify();
  });
  const detach = vi.fn(async () => {});
  const connect = (): WritableSandboxProcess => {
    let position = 0;
    let detached = false;
    let disconnect!: () => void;
    const ended = new Promise<{ exitCode: number }>((resolve, reject) => {
      disconnect = () => {
        detached = true;
        reject(new Error('detached'));
        notify();
      };
      const follow = () => {
        if (exitCode != null) resolve({ exitCode });
      };
      followers.add(follow);
      follow();
    });
    ended.catch(() => {});
    return {
      processId: 'process-1',
      stdin: new WritableStream<Uint8Array>({
        write: chunk => {
          if (detached) throw new Error('detached');
          const input = new TextDecoder().decode(chunk);
          stdin += input;
          stdout += options.answer?.(input) ?? '';
          notify();
        },
        close: () => {
          stdin += '<closed>';
        },
      }),
      stdout: new ReadableStream<Uint8Array>({
        start: controller => {
          const follow = () => {
            if (position < stdout.length && !stdoutHeld) {
              controller.enqueue(
                new TextEncoder().encode(stdout.slice(position)),
              );
              position = stdout.length;
            }
            if (detached || exitCode != null) {
              followers.delete(follow);
              controller.close();
            }
          };
          followers.add(follow);
          follow();
        },
      }),
      stderr: new ReadableStream<Uint8Array>({
        start: controller => controller.close(),
      }),
      wait: () => ended,
      kill,
      detach: async () => {
        await detach();
        disconnect();
      },
    };
  };
  const attach = vi.fn(
    async (_options: {
      processId: string;
    }): Promise<WritableSandboxProcess | null> => connect(),
  );
  return {
    // oxlint-disable-next-line ai-sdk/no-as-unknown-as -- partial sandbox session for a test.
    session: {
      spawn: vi.fn(async () => connect()),
      attach,
    } as unknown as SandboxSession,
    attach,
    detach,
    kill,
    getStdin: () => stdin,
    /**
     * Makes the next `attach()` wait until the returned function is called.
     */
    holdAttach: (process?: null) => {
      let resume!: () => void;
      const held = new Promise<void>(resolve => {
        resume = resolve;
      });
      attach.mockImplementationOnce(async () => {
        await held;
        return process === null ? null : connect();
      });
      return resume;
    },
    /**
     * Delivers no stdout until the returned function is called.
     */
    holdStdout: () => {
      stdoutHeld = true;
      return () => {
        stdoutHeld = false;
        notify();
      };
    },
    write: (text: string) => {
      stdout += text;
      notify();
    },
    exit: (code: number) => {
      exitCode = code;
      notify();
    },
  };
}
