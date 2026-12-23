'use client';

import {
  clearWorkDir,
  deleteWorkDirEntry,
  loadWorkDirEntries,
  putWorkDirEntry,
} from '@/lib/workdir-idb-store';
import type { HarnessAgentSandboxSessionResolver } from '@ai-sdk/harness/agent';
import type {
  Experimental_SandboxDirectoryEntry as SandboxDirectoryEntry,
  Experimental_SandboxFileStat as SandboxFileStat,
  Experimental_SandboxProcess as SandboxProcess,
  Experimental_SandboxSession as SandboxSession,
  Experimental_WritableSandboxProcess as WritableSandboxProcess,
} from '@ai-sdk/provider-utils';
import { posix } from 'node:path';
import { createKernel, MemoryFs, type KernelHandle } from 'unkernel/web';

export const WORKSPACE_DIR = '/workspace';

export type UnkernelSandboxSession = SandboxSession & {
  readonly id: string;
  readonly defaultWorkingDirectory: string;
  readonly stop: () => Promise<void>;
};

const activeSandboxes = new Map<string, Promise<UnkernelSandboxSession>>();
const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function resolveGuestPath({
  path,
  cwd = WORKSPACE_DIR,
}: {
  path: string;
  cwd?: string;
}): string {
  return posix.isAbsolute(path)
    ? posix.normalize(path)
    : posix.resolve(cwd, path);
}

function toRelativeWorkspacePath({
  absolutePath,
}: {
  absolutePath: string;
}): string | undefined {
  if (absolutePath === WORKSPACE_DIR) return '';
  if (absolutePath.startsWith(`${WORKSPACE_DIR}/`)) {
    return absolutePath.slice(WORKSPACE_DIR.length + 1);
  }
  return undefined;
}

function toStreamFromBytes(bytes: Uint8Array): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });
}

async function readStreamToBytes(
  stream: ReadableStream<Uint8Array>,
): Promise<Uint8Array> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    total += value.byteLength;
  }
  const combined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return combined;
}

function normalizeRelativeMemFsPath(rawPath: string): string {
  return rawPath.replace(/^\/+/, '');
}

async function hydrateMemoryFs({
  sandboxId,
}: {
  sandboxId: string;
}): Promise<MemoryFs> {
  const memfs = new MemoryFs();
  const entries = await loadWorkDirEntries({ sandboxId });
  const dirs = entries
    .filter(entry => entry.kind === 'dir')
    .sort((a, b) => a.path.length - b.path.length);
  for (const dir of dirs) {
    if (dir.path) {
      memfs.mkdirp(dir.path, dir.mode != null ? { mode: dir.mode } : undefined);
    }
  }
  const files = entries.filter(entry => entry.kind === 'file');
  for (const file of files) {
    const parent = posix.dirname(file.path);
    if (parent && parent !== '.') {
      memfs.mkdirp(parent);
    }
    memfs.writeFile(
      file.path,
      file.bytes,
      file.mode != null ? { mode: file.mode } : undefined,
    );
  }
  return memfs;
}

function persistMemFsPath({
  sandboxId,
  memfs,
  relPath,
}: {
  sandboxId: string;
  memfs: MemoryFs;
  relPath: string;
}): void {
  if (!relPath) return;
  const attr = memfs.stat(relPath);
  if (attr == null) {
    void deleteWorkDirEntry({ sandboxId, path: relPath });
    return;
  }
  if (attr.type === 'dir') {
    void putWorkDirEntry({
      entry: {
        sandboxId,
        path: relPath,
        kind: 'dir',
        mode: attr.mode,
      },
    });
    return;
  }
  if (attr.type === 'file') {
    try {
      const bytes = memfs.readFile(relPath);
      void putWorkDirEntry({
        entry: {
          sandboxId,
          path: relPath,
          kind: 'file',
          bytes,
          mode: attr.mode,
        },
      });
    } catch {}
  }
}

function syncMemFsToIdb({
  sandboxId,
  memfs,
}: {
  sandboxId: string;
  memfs: MemoryFs;
}): () => void {
  return memfs.onChange(change => {
    const relPath = normalizeRelativeMemFsPath(change.path);
    if (!relPath) return;

    if (change.type === 'remove') {
      void deleteWorkDirEntry({ sandboxId, path: relPath });
      return;
    }

    if (change.type === 'rename' && change.to) {
      void deleteWorkDirEntry({ sandboxId, path: relPath });
      persistMemFsPath({
        sandboxId,
        memfs,
        relPath: normalizeRelativeMemFsPath(change.to),
      });
      return;
    }

    persistMemFsPath({ sandboxId, memfs, relPath });
  });
}

function shellEscape(value: string): string {
  return `'${value.replaceAll("'", "'\\''")}'`;
}

async function bootUnkernelSandbox({
  sandboxId,
}: {
  sandboxId: string;
}): Promise<UnkernelSandboxSession> {
  const memfs = await hydrateMemoryFs({ sandboxId });
  const unsubscribe = syncMemFsToIdb({ sandboxId, memfs });
  const vm: KernelHandle = await createKernel({
    worker: true,
    mounts: {
      [WORKSPACE_DIR]: memfs,
    },
  });

  const readBinaryFile = async ({
    path,
    abortSignal,
  }: {
    path: string;
    abortSignal?: AbortSignal;
  }): Promise<Uint8Array | null> => {
    const abs = resolveGuestPath({ path });
    const rel = toRelativeWorkspacePath({ absolutePath: abs });
    if (rel != null) {
      if (!rel || !memfs.exists(rel)) return null;
      const attr = memfs.stat(rel);
      if (attr?.type !== 'file') return null;
      return memfs.readFile(rel);
    }
    const result = await vm.exec('cat', [abs], {
      cwd: WORKSPACE_DIR,
      encoding: 'buffer',
      signal: abortSignal,
    });
    if (result.exitCode !== 0) return null;
    return result.stdout;
  };

  const writeBinaryFile = async ({
    path,
    content,
    abortSignal,
  }: {
    path: string;
    content: Uint8Array;
    abortSignal?: AbortSignal;
  }): Promise<void> => {
    const abs = resolveGuestPath({ path });
    const rel = toRelativeWorkspacePath({ absolutePath: abs });
    if (rel != null) {
      const parent = posix.dirname(rel);
      if (parent && parent !== '.') {
        memfs.mkdirp(parent);
        persistMemFsPath({ sandboxId, memfs, relPath: parent });
      }
      memfs.writeFile(rel, content);
      persistMemFsPath({ sandboxId, memfs, relPath: rel });
      return;
    }
    const dir = posix.dirname(abs);
    const result = await vm.exec(
      'sh',
      ['-c', `mkdir -p ${shellEscape(dir)} && cat > ${shellEscape(abs)}`],
      {
        cwd: WORKSPACE_DIR,
        input: content,
        signal: abortSignal,
      },
    );
    if (result.exitCode !== 0) {
      throw new Error(
        result.stderr || `Failed to write ${abs} (exit ${result.exitCode})`,
      );
    }
  };

  const session: UnkernelSandboxSession = {
    id: sandboxId,
    defaultWorkingDirectory: WORKSPACE_DIR,
    description:
      'In-browser Linux WASM sandbox powered by unkernel with persistent /workspace.',

    async readFile({ path, abortSignal }) {
      const bytes = await readBinaryFile({ path, abortSignal });
      return bytes == null ? null : toStreamFromBytes(bytes);
    },

    async readBinaryFile({ path, abortSignal }) {
      return readBinaryFile({ path, abortSignal });
    },

    async readTextFile({ path, abortSignal, startLine, endLine }) {
      const bytes = await readBinaryFile({ path, abortSignal });
      if (bytes == null) return null;
      const text = textDecoder.decode(bytes);
      if (startLine == null && endLine == null) return text;
      const lines = text.split('\n');
      const start = Math.max(0, (startLine ?? 1) - 1);
      const end = endLine ?? lines.length;
      return lines.slice(start, end).join('\n');
    },

    async writeFile({ path, content, abortSignal }) {
      const bytes = await readStreamToBytes(content);
      await writeBinaryFile({ path, content: bytes, abortSignal });
    },

    async writeBinaryFile({ path, content, abortSignal }) {
      await writeBinaryFile({ path, content, abortSignal });
    },

    async writeTextFile({ path, content, abortSignal }) {
      await writeBinaryFile({
        path,
        content: textEncoder.encode(content),
        abortSignal,
      });
    },

    async stat({ path, abortSignal }): Promise<SandboxFileStat | null> {
      const abs = resolveGuestPath({ path });
      const rel = toRelativeWorkspacePath({ absolutePath: abs });
      if (rel != null) {
        if (rel === '') {
          return { type: 'directory', size: 0 };
        }
        const attr = memfs.stat(rel);
        if (attr == null) return null;
        return {
          type:
            attr.type === 'dir'
              ? 'directory'
              : attr.type === 'file'
                ? 'file'
                : 'other',
          size: attr.size ?? 0,
        };
      }
      const result = await vm.exec(
        'sh',
        [
          '-c',
          `if [ -d ${shellEscape(abs)} ]; then echo dir 0; elif [ -f ${shellEscape(abs)} ]; then printf 'file '; wc -c < ${shellEscape(abs)}; elif [ -e ${shellEscape(abs)} ]; then echo other 0; else exit 1; fi`,
        ],
        { cwd: WORKSPACE_DIR, signal: abortSignal },
      );
      if (result.exitCode !== 0) return null;
      const [kind, sizeText] = result.stdout.trim().split(/\s+/);
      return {
        type: kind === 'dir' ? 'directory' : kind === 'file' ? 'file' : 'other',
        size: Number.parseInt(sizeText ?? '0', 10) || 0,
      };
    },

    async listDirectory({
      path,
      abortSignal,
    }): Promise<Array<SandboxDirectoryEntry> | null> {
      const abs = resolveGuestPath({ path });
      const rel = toRelativeWorkspacePath({ absolutePath: abs });
      if (rel != null) {
        if (rel !== '' && memfs.stat(rel)?.type !== 'dir') return null;
        const names = memfs.list(rel || undefined);
        return names.map(name => {
          const childRel = rel ? `${rel}/${name}` : name;
          const attr = memfs.stat(childRel);
          return {
            name,
            type:
              attr?.type === 'dir'
                ? 'directory'
                : attr?.type === 'file'
                  ? 'file'
                  : attr?.type === 'symlink'
                    ? 'symlink'
                    : 'other',
          };
        });
      }
      const result = await vm.exec(
        'sh',
        [
          '-c',
          `if [ ! -d ${shellEscape(abs)} ]; then exit 1; fi; for f in ${shellEscape(abs)}/* ${shellEscape(abs)}/.*; do name=$(basename "$f"); [ "$name" = "." ] || [ "$name" = ".." ] && continue; [ -e "$f" ] || [ -L "$f" ] || continue; if [ -L "$f" ]; then t=symlink; elif [ -d "$f" ]; then t=directory; elif [ -f "$f" ]; then t=file; else t=other; fi; printf '%s\\t%s\\n' "$t" "$name"; done`,
        ],
        { cwd: WORKSPACE_DIR, signal: abortSignal },
      );
      if (result.exitCode !== 0) return null;
      return result.stdout
        .split('\n')
        .filter(Boolean)
        .map(line => {
          const [type, name] = line.split('\t');
          return {
            name: name ?? '',
            type: (type as SandboxDirectoryEntry['type']) || 'other',
          };
        });
    },

    async deleteFile({ path, abortSignal }) {
      const abs = resolveGuestPath({ path });
      const rel = toRelativeWorkspacePath({ absolutePath: abs });
      if (rel != null) {
        if (!rel || !memfs.exists(rel)) return false;
        memfs.rm(rel, { recursive: true, force: true });
        void deleteWorkDirEntry({ sandboxId, path: rel });
        return true;
      }
      const result = await vm.exec('rm', ['-rf', abs], {
        cwd: WORKSPACE_DIR,
        signal: abortSignal,
      });
      return result.exitCode === 0;
    },

    async run({
      command,
      workingDirectory,
      env,
      abortSignal,
      maxOutputLength,
    }) {
      const result = await vm.exec('sh', ['-c', command], {
        cwd: workingDirectory ?? WORKSPACE_DIR,
        env,
        signal: abortSignal,
      });
      const exitCode =
        result.exitCode ?? (result.signal != null ? 128 + result.signal : 1);
      const stdoutLength = result.stdout.length;
      const stderrLength = result.stderr.length;
      const stdout =
        maxOutputLength != null && stdoutLength > maxOutputLength
          ? result.stdout.slice(0, maxOutputLength)
          : result.stdout;
      const stderr =
        maxOutputLength != null && stderrLength > maxOutputLength
          ? result.stderr.slice(0, maxOutputLength)
          : result.stderr;
      return {
        exitCode,
        stdout,
        stderr,
        stdoutLength,
        stderrLength,
      };
    },

    spawn: (async (options: Parameters<SandboxSession['spawn']>[0]) => {
      const proc = await vm.spawn('sh', ['-c', options.command], {
        pty: false,
        cwd: options.workingDirectory ?? WORKSPACE_DIR,
        env: options.env,
        signal: options.abortSignal,
      });

      const base: SandboxProcess = {
        pid: proc.pid,
        stdout: proc.stdout,
        stderr: proc.stderr,
        async wait() {
          const end = await proc.ended;
          if (end.type === 'exit') return { exitCode: end.code };
          if (end.type === 'signal') return { exitCode: 128 + end.signal };
          return { exitCode: 1 };
        },
        async kill() {
          proc.kill('SIGKILL');
          await proc.close();
        },
      };

      if (options.stdin === true) {
        const writable: WritableSandboxProcess = {
          ...base,
          stdin: proc.stdin as WritableStream<Uint8Array>,
        };
        return writable;
      }
      return base;
    }) as unknown as SandboxSession['spawn'],

    async stop() {
      unsubscribe();
      activeSandboxes.delete(sandboxId);
      await vm.stop();
    },
  };

  return session;
}

export const getUnkernelSandboxSession: HarnessAgentSandboxSessionResolver = ({
  sandboxId,
  abortSignal,
  getSandboxTemplate,
}) => {
  let promise = activeSandboxes.get(sandboxId);
  if (promise == null) {
    promise = (async () => {
      const session = await bootUnkernelSandbox({ sandboxId });
      const template = await getSandboxTemplate();
      if (template != null) {
        try {
          await template.prepare({ session, abortSignal });
        } catch (error) {
          await session.stop().catch(() => {});
          throw error;
        }
      }
      return session;
    })().catch(error => {
      activeSandboxes.delete(sandboxId);
      throw error;
    });
    activeSandboxes.set(sandboxId, promise);
  }
  return promise;
};

export async function destroyUnkernelSandbox({
  sandboxId,
}: {
  sandboxId: string;
}): Promise<void> {
  const existing = activeSandboxes.get(sandboxId);
  activeSandboxes.delete(sandboxId);
  if (existing != null) {
    try {
      const session = await existing;
      await session.stop();
    } catch {}
  }
  await clearWorkDir({ sandboxId });
}
