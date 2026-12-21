import { HarnessCapabilityUnsupportedError } from '@ai-sdk/harness';
import { shellQuote } from '@ai-sdk/harness/utils';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  defineCommand,
  InMemoryFs,
  MountableFs,
  ReadWriteFs,
  Sandbox,
  type IFileSystem,
} from 'just-bash';
import { describe, expect, it, vi } from 'vitest';
import {
  createJustBashNetworkSandboxSession,
  createJustBashNetworkSandboxSessionFromNativeSandbox,
  createJustBashSandboxSessionFromNativeSandbox,
  resumeJustBashNetworkSandboxSession,
} from './just-bash-sandbox';

describe('new just-bash sandbox sessions', () => {
  it('prepares every new sandbox after installing realpath', async () => {
    const prepare = vi.fn(async ({ session }) => {
      expect((await session.run({ command: 'realpath /tmp' })).exitCode).toBe(
        0,
      );
    });
    const template = { identity: 'tools', prepare };
    const first = await createJustBashNetworkSandboxSession({ template });
    const second = await createJustBashNetworkSandboxSession({ template });
    expect(prepare).toHaveBeenCalledTimes(2);
    await first.destroy();
    await second.destroy();
  });

  it('adapts native sessions synchronously and delegates lifecycle calls', async () => {
    const sandbox = await Sandbox.create();
    const stop = vi.spyOn(sandbox, 'stop');
    expect(
      'stop' in createJustBashSandboxSessionFromNativeSandbox(sandbox),
    ).toBe(false);
    const adapted =
      createJustBashNetworkSandboxSessionFromNativeSandbox(sandbox);
    await adapted.stop();
    await adapted.destroy();
    expect(stop).toHaveBeenCalledTimes(2);
  });

  it('installs realpath on first use of a native basic or network adaptation', async () => {
    const sandbox = await Sandbox.create();
    const exec = vi.spyOn(sandbox.bashEnvInstance, 'exec');
    const registerCommand = vi.spyOn(
      sandbox.bashEnvInstance,
      'registerCommand',
    );
    const basic = createJustBashSandboxSessionFromNativeSandbox(sandbox);
    const network =
      createJustBashNetworkSandboxSessionFromNativeSandbox(sandbox);

    expect(exec).not.toHaveBeenCalled();
    expect(registerCommand).not.toHaveBeenCalled();
    expect(await basic.run({ command: 'realpath /tmp' })).toMatchObject({
      exitCode: 0,
      stdout: '/tmp\n',
    });
    expect(
      await network.restricted().run({ command: 'realpath /tmp' }),
    ).toMatchObject({ exitCode: 0, stdout: '/tmp\n' });
    expect(
      exec.mock.calls.filter(([command]) => command === 'type realpath'),
    ).toHaveLength(1);
    expect(registerCommand).toHaveBeenCalledTimes(1);
  });

  it('does not replace a native realpath command', async () => {
    const sandbox = await Sandbox.create();
    sandbox.bashEnvInstance.registerCommand(
      defineCommand('realpath', async () => ({
        exitCode: 0,
        stdout: 'custom\n',
        stderr: '',
      })),
    );
    const registerCommand = vi.spyOn(
      sandbox.bashEnvInstance,
      'registerCommand',
    );
    const adapted =
      createJustBashNetworkSandboxSessionFromNativeSandbox(sandbox);

    expect(await adapted.run({ command: 'realpath /tmp' })).toMatchObject({
      exitCode: 0,
      stdout: 'custom\n',
    });
    expect(registerCommand).not.toHaveBeenCalled();
  });

  it('seeds realpath and resolves chained symlinks', async () => {
    const session = await createJustBashNetworkSandboxSession({
      cwd: '/work',
    });

    try {
      await session.run({
        command: [
          'mkdir -p /work/target/docs',
          "printf 'content\\n' > /work/target/docs/read.txt",
          'ln -s target /work/intermediate',
          'ln -s intermediate/docs /work/linked-docs',
        ].join(' && '),
      });

      await expect(
        session.run({ command: 'realpath /work/linked-docs/read.txt' }),
      ).resolves.toMatchObject({
        exitCode: 0,
        stdout: '/work/target/docs/read.txt\n',
      });
    } finally {
      await session.destroy();
    }
  });

  it.each([
    {
      name: 'MountableFs',
      createFilesystem: async () => ({
        fs: new MountableFs({
          base: new InMemoryFs(),
          mounts: [{ mountPoint: '/data', filesystem: new InMemoryFs() }],
        }),
      }),
    },
    {
      name: 'ReadWriteFs',
      createFilesystem: async () => {
        const root = await mkdtemp(path.join(tmpdir(), 'sandbox-just-bash-'));
        return {
          fs: new ReadWriteFs({ root }),
          cleanup: () => rm(root, { recursive: true, force: true }),
        };
      },
    },
  ])(
    'keeps commands available while providing realpath on $name',
    async ({ createFilesystem }) => {
      const {
        fs,
        cleanup = async () => {},
      }: { fs: IFileSystem; cleanup?: () => Promise<void> } =
        await createFilesystem();
      await fs.mkdir('/work/target', { recursive: true });
      await fs.writeFile('/work/target/read.txt', 'content\n');
      const session = await createJustBashNetworkSandboxSession({ fs });

      try {
        await expect(
          session.run({
            command: 'echo ok && realpath /work/target/read.txt',
          }),
        ).resolves.toMatchObject({
          exitCode: 0,
          stdout: 'ok\n/work/target/read.txt\n',
          stderr: '',
        });
      } finally {
        await session.destroy();
        await cleanup();
      }
    },
  );

  it('bootstraps caller-provided sandboxes without replacing realpath', async () => {
    const sandbox = await Sandbox.create({ cwd: '/work' });
    await sandbox.writeFiles({
      '/usr/bin/realpath': "#!/usr/bin/env bash\nprintf 'custom\\n'\n",
    });
    await sandbox.bashEnvInstance.fs.chmod('/usr/bin/realpath', 0o755);

    const session =
      createJustBashNetworkSandboxSessionFromNativeSandbox(sandbox);

    try {
      await expect(
        session.run({ command: 'realpath /tmp' }),
      ).resolves.toMatchObject({
        exitCode: 0,
        stdout: 'custom\n',
      });
    } finally {
      await session.destroy();
    }
  });

  it('preserves a registered realpath command without a filesystem stub', async () => {
    const sandbox = await Sandbox.create({
      fs: new MountableFs({
        base: new InMemoryFs(),
        mounts: [{ mountPoint: '/data', filesystem: new InMemoryFs() }],
      }),
    });
    sandbox.bashEnvInstance.registerCommand(
      defineCommand('realpath', async () => ({
        exitCode: 0,
        stdout: 'custom\n',
        stderr: '',
      })),
    );

    const session =
      createJustBashNetworkSandboxSessionFromNativeSandbox(sandbox);

    try {
      await expect(
        session.run({ command: 'realpath /tmp && echo ok' }),
      ).resolves.toMatchObject({
        exitCode: 0,
        stdout: 'custom\nok\n',
        stderr: '',
      });
    } finally {
      await session.destroy();
    }
  });

  it('preserves trailing newlines in symlink targets', async () => {
    const session = await createJustBashNetworkSandboxSession({
      cwd: '/work',
    });

    try {
      const target = '/work/target\nfile';
      await session.writeTextFile({ path: target, content: 'content\n' });
      const setup = await session.run({
        command: `ln -s ${shellQuote('target\nfile')} ${shellQuote('/work/link')}`,
      });
      expect(setup.exitCode).toBe(0);

      await expect(
        session.run({ command: 'realpath /work/link' }),
      ).resolves.toMatchObject({
        exitCode: 0,
        stdout: `${target}\n`,
      });
    } finally {
      await session.destroy();
    }
  });

  it('accepts a custom ID as an in-process label without native lookup', async () => {
    const create = vi.spyOn(Sandbox, 'create');
    try {
      const first = await createJustBashNetworkSandboxSession({
        sandboxId: 'local-session',
      });
      const second = await createJustBashNetworkSandboxSession({
        sandboxId: 'local-session',
      });
      expect(first.id).toBe('local-session');
      expect(second.id).toBe('local-session');
      expect(first).not.toBe(second);
      expect(create).toHaveBeenCalledWith({});
      const unnamed = await createJustBashNetworkSandboxSession();
      expect(unnamed.id).not.toBe('local-session');
      await first.destroy();
      await second.destroy();
      await unnamed.destroy();
    } finally {
      create.mockRestore();
    }
  });

  it('reports that reattaching by ID is unsupported', async () => {
    const create = vi.spyOn(Sandbox, 'create');
    try {
      await expect(
        resumeJustBashNetworkSandboxSession({ sandboxId: 'local-session' }),
      ).rejects.toBeInstanceOf(HarnessCapabilityUnsupportedError);
      expect(create).not.toHaveBeenCalled();
      const controller = new AbortController();
      controller.abort();
      await expect(
        resumeJustBashNetworkSandboxSession({
          sandboxId: 'local-session',
          abortSignal: controller.signal,
        }),
      ).rejects.toMatchObject({ name: 'AbortError' });
    } finally {
      create.mockRestore();
    }
  });
});
