import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { shellQuote } from '@ai-sdk/harness/utils';
import { ReadWriteFs } from 'just-bash';
import { describe, expect, it, vi } from 'vitest';
import { createPiPathMapper } from './pi-paths';
import { createPiRemoteOps } from './pi-remote-ops';
import { loadPiRepositoryResources } from './pi-repository-resources';
import { createJustBashTestSandbox } from './test-helpers';

const sandboxWorkDir = '/sandbox/workspace';
const artifactRoot = '/tmp/pi-artifacts';

describe('Pi file-tool path policy with JustBash', () => {
  it('preserves embedded and trailing newlines in configured roots', async () => {
    const session = await createJustBashTestSandbox({
      cwd: sandboxWorkDir,
    });
    const sandbox = session.workspace;
    const readableRoot = '/mnt/pi-reference\nfiles\n';
    const writableRoot = '/tmp/pi-artifacts\n';
    const deniedRoot = `${writableRoot}/private\n`;

    try {
      const setup = await sandbox.run({
        command: `mkdir -p ${[sandboxWorkDir, readableRoot, deniedRoot].map(shellQuote).join(' ')}`,
      });
      expect(setup.exitCode).toBe(0);
      await sandbox.writeFiles({
        files: [
          {
            path: `${readableRoot}/notes.txt`,
            content: 'reference',
          },
          {
            path: `${deniedRoot}/secret.txt`,
            content: 'secret',
          },
        ],
      });
      const operations = createPiRemoteOps({
        sandbox,
        paths: createPiPathMapper({
          sandboxWorkDir,
          readableRoots: [{ sandboxDir: readableRoot }],
          writableRoots: [writableRoot],
          deniedRoots: [deniedRoot],
        }),
      });

      await expect(
        operations.readBuffer(`${readableRoot}/notes.txt`),
      ).resolves.toEqual(Buffer.from('reference'));
      await operations.writeFile(`${writableRoot}/result.txt`, 'result');
      await expect(
        operations.readBuffer(`${writableRoot}/result.txt`),
      ).resolves.toEqual(Buffer.from('result'));
      await expect(
        operations.readBuffer(`${deniedRoot}/secret.txt`),
      ).rejects.toThrow(/denied/);
    } finally {
      await session.delete();
    }
  });

  it('enforces external allow and deny roots through the real sandbox provider', async () => {
    const session = await createJustBashTestSandbox({
      cwd: sandboxWorkDir,
    });
    const sandbox = session.workspace;
    const onFileChange = vi.fn();

    try {
      await sandbox.run({
        command: `mkdir -p ${sandboxWorkDir} ${artifactRoot}/private /etc`,
      });
      await sandbox.run({
        command: `ln -s /etc ${sandboxWorkDir}/outside-link`,
      });
      await sandbox.writeFiles({
        files: [
          {
            path: `${artifactRoot}/private/secret.txt`,
            content: 'credential-secret',
          },
          {
            path: `${artifactRoot}/public.txt`,
            content: 'public-value',
          },
          {
            path: '/etc/secret.txt',
            content: 'outside-secret',
          },
        ],
      });

      const paths = createPiPathMapper({
        sandboxWorkDir,
        writableRoots: [artifactRoot],
        deniedRoots: [`${artifactRoot}/private`],
      });
      const operations = createPiRemoteOps({
        sandbox,
        paths,
        onFileChange,
      });

      await operations.writeFile(`${artifactRoot}/result.txt`, 'before');
      await expect(
        operations.editFile(`${artifactRoot}/result.txt`, 'before', 'after'),
      ).resolves.toBe('after');
      await expect(
        operations.readBuffer(`${artifactRoot}/result.txt`),
      ).resolves.toEqual(Buffer.from('after'));
      expect(onFileChange).not.toHaveBeenCalled();

      await expect(operations.listDirectory(artifactRoot)).resolves.toEqual([
        'public.txt',
        'result.txt',
      ]);
      await expect(operations.findFiles('**', artifactRoot)).resolves.toEqual([
        'public.txt',
        'result.txt',
      ]);
      await expect(
        operations.grepFiles('credential-secret', { path: artifactRoot }),
      ).resolves.toBe('No matches found');
      await expect(
        operations.grepFiles('public-value', { path: artifactRoot }),
      ).resolves.toContain(`${artifactRoot}/public.txt:1:public-value`);

      await expect(
        operations.readBuffer(`${artifactRoot}/private/secret.txt`),
      ).rejects.toThrow(/denied/);
      await expect(
        operations.readBuffer('./outside-link/secret.txt'),
      ).rejects.toThrow(/escapes the readable roots/);

      await operations.writeFile('./inside.txt', 'workspace-value');
      expect(onFileChange).toHaveBeenCalledOnce();
      expect(onFileChange).toHaveBeenCalledWith(
        'create',
        'inside.txt',
        Buffer.from('workspace-value'),
      );
    } finally {
      await session.delete();
    }
  });

  it('canonicalizes configured symlink roots and prunes literal metacharacter paths', async () => {
    const session = await createJustBashTestSandbox({
      cwd: sandboxWorkDir,
    });
    const sandbox = session.workspace;
    const allowedAlias = '/tmp/pi-allowed-link';
    const allowedTarget = '/mnt/pi-allowed-target';
    const deniedAlias = '/tmp/pi-denied-link';
    const deniedTarget = '/mnt/pi-denied-target';

    try {
      await sandbox.run({
        command: `mkdir -p ${sandboxWorkDir} '${allowedTarget}/[private]' ${deniedTarget} && ln -s ${allowedTarget} ${allowedAlias} && ln -s ${deniedTarget} ${deniedAlias}`,
      });
      await sandbox.writeFiles({
        files: [
          {
            path: `${allowedTarget}/[private]/secret.txt`,
            content: 'metacharacter-secret',
          },
          {
            path: `${deniedTarget}/secret.txt`,
            content: 'alias-secret',
          },
        ],
      });

      const paths = createPiPathMapper({
        sandboxWorkDir,
        readableRoots: [{ sandboxDir: deniedTarget }],
        writableRoots: [allowedAlias],
        deniedRoots: [deniedAlias, `${allowedAlias}/[private]`],
      });
      const operations = createPiRemoteOps({ sandbox, paths });

      await operations.writeFile(`${allowedAlias}/result.txt`, 'result');
      await expect(
        operations.readBuffer(`${allowedAlias}/result.txt`),
      ).resolves.toEqual(Buffer.from('result'));

      await expect(operations.listDirectory(allowedAlias)).resolves.toEqual([
        'result.txt',
      ]);
      await expect(operations.findFiles('**', allowedAlias)).resolves.toEqual([
        'result.txt',
      ]);
      await expect(
        operations.grepFiles('metacharacter-secret', { path: allowedAlias }),
      ).resolves.toBe('No matches found');

      await expect(
        operations.readBuffer(`${deniedTarget}/secret.txt`),
      ).rejects.toThrow(/inside a denied root/);
    } finally {
      await session.delete();
    }
  });

  it('enforces deniedRoots across case variants with ReadWriteFs in just-bash', async () => {
    const hostRoot = await mkdtemp(
      path.join(tmpdir(), 'pi-just-bash-rwfs-case-'),
    );
    const workDir = '/work';
    const session = await createJustBashTestSandbox({
      cwd: workDir,
      fs: new ReadWriteFs({ root: hostRoot }),
    });
    const sandbox = session.workspace;

    try {
      await mkdir(path.join(hostRoot, 'work', 'private'), { recursive: true });
      await mkdir(path.join(hostRoot, 'work', 'app', 'secrets'), {
        recursive: true,
      });
      await writeFile(
        path.join(hostRoot, 'work', 'private', 'secret.txt'),
        'needle secret\n',
      );
      await writeFile(
        path.join(hostRoot, 'work', 'app', 'secrets', 'k.txt'),
        'needle app-secret\n',
      );
      await writeFile(
        path.join(hostRoot, 'work', 'app', 'ok.txt'),
        'needle app-public\n',
      );
      await writeFile(
        path.join(hostRoot, 'work', 'public.txt'),
        'needle public\n',
      );
      await symlink(
        'PRIVATE/secret.txt',
        path.join(hostRoot, 'work', 'AGENTS.md'),
      );

      const operations = createPiRemoteOps({
        sandbox,
        paths: createPiPathMapper({
          sandboxWorkDir: workDir,
          deniedRoots: [`${workDir}/private`, `${workDir}/app/secrets`],
        }),
      });

      await expect(operations.readBuffer('PRIVATE/secret.txt')).rejects.toThrow(
        /inside a denied root/,
      );
      await expect(
        operations.writeFile('PRIVATE/secret.txt', 'overwritten\n'),
      ).rejects.toThrow(/inside a denied root/);
      await expect(
        operations.writeFile('PRIVATE/new.txt', 'created\n'),
      ).rejects.toThrow(/inside a denied root/);
      await expect(
        operations.editFile('PRIVATE/secret.txt', 'secret', 'changed'),
      ).rejects.toThrow(/inside a denied root/);
      await expect(operations.listDirectory('PRIVATE')).rejects.toThrow(
        /inside a denied root/,
      );
      await expect(operations.findFiles('**', 'PRIVATE')).rejects.toThrow(
        /inside a denied root/,
      );
      await expect(
        operations.grepFiles('needle', { path: 'PRIVATE', literal: true }),
      ).rejects.toThrow(/inside a denied root/);

      await expect(
        readFile(path.join(hostRoot, 'work', 'private', 'secret.txt'), 'utf8'),
      ).resolves.toBe('needle secret\n');

      await expect(operations.listDirectory('.')).resolves.toEqual([
        'AGENTS.md',
        'app/',
        'public.txt',
      ]);
      await expect(operations.findFiles('**', '.')).resolves.toEqual([
        'app/ok.txt',
        'public.txt',
      ]);
      const grepOutput = await operations.grepFiles('needle', {
        literal: true,
      });
      expect(grepOutput).toContain('public.txt:1:needle public');
      expect(grepOutput).not.toContain('needle secret');
      expect(grepOutput).not.toContain('needle app-secret');
      const subGrepOutput = await operations.grepFiles('needle', {
        path: 'app',
        literal: true,
      });
      expect(subGrepOutput).toContain('app/ok.txt:1:needle app-public');
      expect(subGrepOutput).not.toContain('needle app-secret');

      const resources = await loadPiRepositoryResources({
        sandbox,
        workDir,
        deniedRoots: [`${workDir}/private`],
      });
      expect(resources.agentsFiles).toEqual([]);

      // Also verify deniedRoots spelled with different casing than on disk.
      const upperDeniedOps = createPiRemoteOps({
        sandbox,
        paths: createPiPathMapper({
          sandboxWorkDir: workDir,
          deniedRoots: [`${workDir}/PRIVATE`, `${workDir}/APP/SECRETS`],
        }),
      });
      await expect(
        upperDeniedOps.readBuffer('private/secret.txt'),
      ).rejects.toThrow(/inside a denied root/);
      await expect(upperDeniedOps.listDirectory('.')).resolves.toEqual([
        'AGENTS.md',
        'app/',
        'public.txt',
      ]);
      await expect(upperDeniedOps.findFiles('**', '.')).resolves.toEqual([
        'app/ok.txt',
        'public.txt',
      ]);
      const upperGrepOutput = await upperDeniedOps.grepFiles('needle', {
        literal: true,
      });
      expect(upperGrepOutput).toContain('public.txt:1:needle public');
      expect(upperGrepOutput).not.toContain('needle secret');
      expect(upperGrepOutput).not.toContain('needle app-secret');
      const upperSubGrepOutput = await upperDeniedOps.grepFiles('needle', {
        path: 'app',
        literal: true,
      });
      expect(upperSubGrepOutput).toContain('app/ok.txt:1:needle app-public');
      expect(upperSubGrepOutput).not.toContain('needle app-secret');
    } finally {
      await session.delete();
      await rm(hostRoot, { recursive: true, force: true });
    }
  });
});
