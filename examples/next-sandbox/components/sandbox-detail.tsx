'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { SandboxProviderKey } from '@/lib/providers';
import type { CommandRecord, StoredSandbox } from '@/lib/sandbox-store';
import { StatusBadge } from './status-badge';

const PRESET_COMMANDS = [
  'pwd && ls -la',
  'env | sort',
  'uname -a',
  'echo "hello from sandbox v4" > hello.txt && cat hello.txt',
];

export function SandboxDetail({
  provider,
  sandboxId,
}: {
  provider: SandboxProviderKey;
  sandboxId: string;
}) {
  const router = useRouter();
  const [sandbox, setSandbox] = useState<StoredSandbox | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'commands' | 'files' | 'config'>(
    'commands',
  );
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  // Command runner state
  const [command, setCommand] = useState('');
  const [workingDirectory, setWorkingDirectory] = useState('');
  const [running, setRunning] = useState(false);

  // File tools state
  const [readPath, setReadPath] = useState('hello.txt');
  const [startLine, setStartLine] = useState('');
  const [endLine, setEndLine] = useState('');
  const [readOutput, setReadOutput] = useState<string | null>(null);
  const [writePath, setWritePath] = useState('hello.txt');
  const [writeContent, setWriteContent] = useState(
    'line 1\nline 2\nline 3\nline 4\n',
  );
  const [fileBusy, setFileBusy] = useState(false);

  // Config tools state
  const [policyMode, setPolicyMode] = useState<
    'allow-all' | 'deny-all' | 'custom'
  >('allow-all');
  const [customHosts, setCustomHosts] = useState('example.com');
  const [portInput, setPortInput] = useState('3000');
  const [portEndpointUrl, setPortEndpointUrl] = useState<string | null>(null);

  const apiBase = `/api/sandboxes/${provider}/${encodeURIComponent(sandboxId)}`;

  const loadSandbox = useCallback(async () => {
    setError(null);
    const res = await fetch(apiBase, { cache: 'no-store' });
    const data = (await res.json()) as {
      sandbox?: StoredSandbox;
      code?: string;
      message?: string;
    };
    if (!res.ok || data.sandbox == null) {
      setError(
        data.code
          ? `[${data.code}] ${data.message}`
          : (data.message ?? 'Failed to load sandbox'),
      );
      return;
    }
    setSandbox(data.sandbox);
  }, [apiBase]);

  useEffect(() => {
    setLoading(true);
    void loadSandbox().finally(() => setLoading(false));
  }, [loadSandbox]);

  async function handleLifecycle(action: 'stop' | 'resume' | 'delete') {
    setBusyAction(action);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`${apiBase}/lifecycle`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      const data = (await res.json()) as {
        status?: string;
        deleted?: boolean;
        code?: string;
        message?: string;
      };
      if (!res.ok) {
        setError(
          data.code
            ? `[${data.code}] ${data.message}`
            : (data.message ?? `Failed to ${action}`),
        );
        return;
      }
      if (action === 'delete') {
        router.push('/');
        return;
      }
      setNotice(`Sandbox ${action} succeeded (status: ${data.status}).`);
      await loadSandbox();
    } finally {
      setBusyAction(null);
    }
  }

  async function handleRunCommand(event: FormEvent) {
    event.preventDefault();
    if (!command.trim()) return;
    setRunning(true);
    setError(null);
    setNotice(null);

    try {
      const res = await fetch(`${apiBase}/run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          command: command.trim(),
          workingDirectory: workingDirectory.trim() || undefined,
        }),
      });
      const data = (await res.json()) as {
        record?: CommandRecord;
        code?: string;
        message?: string;
      };
      if (!res.ok || data.record == null) {
        setError(
          data.code
            ? `[${data.code}] ${data.message}`
            : (data.message ?? 'Command failed'),
        );
        return;
      }

      setSandbox(prev =>
        prev != null
          ? { ...prev, commands: [...prev.commands, data.record!] }
          : prev,
      );
      setCommand('');
    } finally {
      setRunning(false);
    }
  }

  async function handleReadFile(event: FormEvent) {
    event.preventDefault();
    if (!readPath.trim()) return;
    setFileBusy(true);
    setError(null);
    setNotice(null);
    try {
      const start = Number.parseInt(startLine.trim(), 10);
      const end = Number.parseInt(endLine.trim(), 10);
      const res = await fetch(`${apiBase}/files`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'read',
          path: readPath.trim(),
          ...(Number.isFinite(start) && start >= 1 ? { startLine: start } : {}),
          ...(Number.isFinite(end) && end >= 1 ? { endLine: end } : {}),
        }),
      });
      const data = (await res.json()) as {
        exists?: boolean;
        content?: string | null;
        code?: string;
        message?: string;
      };
      if (!res.ok) {
        setError(
          data.code
            ? `[${data.code}] ${data.message}`
            : (data.message ?? 'Read failed'),
        );
        return;
      }
      if (!data.exists) {
        setReadOutput(null);
        setNotice(`File "${readPath.trim()}" does not exist (returned null).`);
      } else {
        setReadOutput(data.content ?? '');
      }
    } finally {
      setFileBusy(false);
    }
  }

  async function handleWriteFile(event: FormEvent) {
    event.preventDefault();
    if (!writePath.trim()) return;
    setFileBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`${apiBase}/files`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'write',
          path: writePath.trim(),
          content: writeContent,
        }),
      });
      const data = (await res.json()) as { code?: string; message?: string };
      if (!res.ok) {
        setError(
          data.code
            ? `[${data.code}] ${data.message}`
            : (data.message ?? 'Write failed'),
        );
        return;
      }
      setNotice(`Wrote "${writePath.trim()}".`);
    } finally {
      setFileBusy(false);
    }
  }

  async function handleSetNetworkPolicy(event: FormEvent) {
    event.preventDefault();
    setBusyAction('setNetworkPolicy');
    setError(null);
    setNotice(null);
    try {
      const policy =
        policyMode === 'custom'
          ? {
              mode: 'custom' as const,
              allowedHosts: customHosts
                .split(',')
                .map(h => h.trim())
                .filter(Boolean),
            }
          : { mode: policyMode };

      const res = await fetch(`${apiBase}/lifecycle`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'setNetworkPolicy', policy }),
      });
      const data = (await res.json()) as { code?: string; message?: string };
      if (!res.ok) {
        setError(
          data.code
            ? `[${data.code}] ${data.message}`
            : (data.message ?? 'Failed to update network policy'),
        );
        return;
      }
      setNotice(`Updated network policy to "${policyMode}".`);
    } finally {
      setBusyAction(null);
    }
  }

  async function handleGetPortEndpoint(event: FormEvent) {
    event.preventDefault();
    const port = Number.parseInt(portInput.trim(), 10);
    if (!Number.isFinite(port)) return;
    setBusyAction('getPortEndpoint');
    setError(null);
    setNotice(null);
    setPortEndpointUrl(null);
    try {
      const res = await fetch(`${apiBase}/lifecycle`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'getPortEndpoint', port }),
      });
      const data = (await res.json()) as {
        endpoint?: { url: string };
        code?: string;
        message?: string;
      };
      if (!res.ok || data.endpoint == null) {
        setError(
          data.code
            ? `[${data.code}] ${data.message}`
            : (data.message ?? 'Failed to get port endpoint'),
        );
        return;
      }
      setPortEndpointUrl(data.endpoint.url);
    } finally {
      setBusyAction(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link
            href="/"
            className="text-xs font-medium text-zinc-500 hover:text-zinc-900"
          >
            &larr; All sandboxes
          </Link>
          <div className="mt-2 flex flex-wrap items-center gap-2.5">
            <h1 className="font-mono text-lg font-semibold text-zinc-900">
              {sandbox?.label ?? sandboxId}
            </h1>
            <span className="rounded bg-zinc-200 px-2 py-0.5 font-mono text-xs text-zinc-700">
              {provider}
            </span>
            {sandbox != null && <StatusBadge status={sandbox.lastStatus} />}
          </div>
          {sandbox?.label != null && (
            <p className="mt-0.5 font-mono text-xs text-zinc-500">
              {sandboxId}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={loading || busyAction != null}
            onClick={() => void loadSandbox()}
            className="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-50"
          >
            Refresh Status
          </button>
          <button
            type="button"
            disabled={busyAction != null}
            onClick={() => void handleLifecycle('stop')}
            className="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-50"
          >
            {busyAction === 'stop' ? 'Stopping...' : 'Stop'}
          </button>
          <button
            type="button"
            disabled={busyAction != null}
            onClick={() => void handleLifecycle('resume')}
            className="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-50"
          >
            {busyAction === 'resume' ? 'Resuming...' : 'Resume'}
          </button>
          <button
            type="button"
            disabled={busyAction != null}
            onClick={() => void handleLifecycle('delete')}
            className="rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 disabled:opacity-50"
          >
            {busyAction === 'delete' ? 'Deleting...' : 'Delete'}
          </button>
        </div>
      </div>

      {error != null && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 font-mono text-xs text-red-700">
          {error}
        </div>
      )}

      {notice != null && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-800">
          {notice}
        </div>
      )}

      <div className="flex gap-1 border-b border-zinc-200">
        {(
          [
            ['commands', 'Commands'],
            ['files', 'Files'],
            ['config', 'Network & Ports'],
          ] as const
        ).map(([tabKey, label]) => (
          <button
            key={tabKey}
            type="button"
            onClick={() => setActiveTab(tabKey)}
            className={`border-b-2 px-4 py-2 text-sm font-medium transition ${
              activeTab === tabKey
                ? 'border-zinc-900 text-zinc-900'
                : 'border-transparent text-zinc-500 hover:text-zinc-800'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {activeTab === 'commands' && (
        <div className="space-y-4">
          <form
            onSubmit={handleRunCommand}
            className="space-y-3 rounded-xl border border-zinc-200 bg-white p-4 shadow-sm"
          >
            <div className="grid gap-3 sm:grid-cols-[1fr_200px_auto]">
              <input
                type="text"
                value={command}
                onChange={e => setCommand(e.target.value)}
                placeholder="Enter a bash command (e.g. ls -la)"
                className="w-full rounded-lg border border-zinc-300 px-3 py-2 font-mono text-sm focus:border-zinc-900 focus:outline-none"
              />
              <input
                type="text"
                value={workingDirectory}
                onChange={e => setWorkingDirectory(e.target.value)}
                placeholder="workingDirectory (optional)"
                className="w-full rounded-lg border border-zinc-300 px-3 py-2 font-mono text-xs focus:border-zinc-900 focus:outline-none"
              />
              <button
                type="submit"
                disabled={running || !command.trim()}
                className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-50"
              >
                {running ? 'Running...' : 'Run'}
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-zinc-500">Presets:</span>
              {PRESET_COMMANDS.map(preset => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setCommand(preset)}
                  className="rounded border border-zinc-200 bg-zinc-50 px-2 py-0.5 font-mono text-[11px] text-zinc-600 hover:bg-zinc-100"
                >
                  {preset}
                </button>
              ))}
            </div>
          </form>

          <div className="space-y-3">
            {loading ? (
              <div className="rounded-xl border border-zinc-200 bg-white p-6 text-center text-sm text-zinc-500">
                Loading command history...
              </div>
            ) : (sandbox?.commands.length ?? 0) === 0 ? (
              <div className="rounded-xl border border-dashed border-zinc-300 bg-white p-8 text-center text-sm text-zinc-500">
                No commands run yet.
              </div>
            ) : (
              [...(sandbox?.commands ?? [])].reverse().map(entry => (
                <div
                  key={entry.id}
                  className="overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950 text-zinc-100"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 bg-zinc-900 px-4 py-2 font-mono text-xs">
                    <div className="flex items-center gap-2">
                      <span className="text-emerald-400">$</span>
                      <span className="text-zinc-100">{entry.command}</span>
                      {entry.workingDirectory && (
                        <span className="text-zinc-400">
                          (in {entry.workingDirectory})
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 text-[11px]">
                      <span
                        className={
                          entry.exitCode === 0
                            ? 'text-emerald-400'
                            : 'text-red-400'
                        }
                      >
                        exit {entry.exitCode}
                      </span>
                      <span className="text-zinc-500">
                        {entry.durationMs}ms
                      </span>
                    </div>
                  </div>
                  <div className="space-y-2 p-4 font-mono text-xs">
                    {entry.stdout ? (
                      <pre className="whitespace-pre-wrap break-words text-zinc-100">
                        {entry.stdout}
                      </pre>
                    ) : null}
                    {entry.stderr ? (
                      <pre className="whitespace-pre-wrap break-words text-red-400">
                        {entry.stderr}
                      </pre>
                    ) : null}
                    {!entry.stdout && !entry.stderr && (
                      <span className="text-zinc-500">(no output)</span>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {activeTab === 'files' && (
        <div className="grid gap-6 md:grid-cols-2">
          <form
            onSubmit={handleWriteFile}
            className="space-y-3 rounded-xl border border-zinc-200 bg-white p-5 shadow-sm"
          >
            <h2 className="text-sm font-semibold text-zinc-900">
              Write File (<code>workspace.writeFiles</code>)
            </h2>
            <div>
              <label
                htmlFor="write-path"
                className="block text-xs font-medium text-zinc-700"
              >
                Path
              </label>
              <input
                id="write-path"
                type="text"
                value={writePath}
                onChange={e => setWritePath(e.target.value)}
                className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-1.5 font-mono text-xs focus:border-zinc-900 focus:outline-none"
              />
            </div>
            <div>
              <label
                htmlFor="write-content"
                className="block text-xs font-medium text-zinc-700"
              >
                Content
              </label>
              <textarea
                id="write-content"
                rows={7}
                value={writeContent}
                onChange={e => setWriteContent(e.target.value)}
                className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-1.5 font-mono text-xs focus:border-zinc-900 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={fileBusy}
              className="rounded-lg bg-zinc-900 px-4 py-2 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-50"
            >
              Write File
            </button>
          </form>

          <form
            onSubmit={handleReadFile}
            className="space-y-3 rounded-xl border border-zinc-200 bg-white p-5 shadow-sm"
          >
            <h2 className="text-sm font-semibold text-zinc-900">
              Read File (<code>workspace.readTextFile</code>)
            </h2>
            <div>
              <label
                htmlFor="read-path"
                className="block text-xs font-medium text-zinc-700"
              >
                Path
              </label>
              <input
                id="read-path"
                type="text"
                value={readPath}
                onChange={e => setReadPath(e.target.value)}
                className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-1.5 font-mono text-xs focus:border-zinc-900 focus:outline-none"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label
                  htmlFor="start-line"
                  className="block text-xs font-medium text-zinc-700"
                >
                  startLine (optional)
                </label>
                <input
                  id="start-line"
                  type="number"
                  min={1}
                  value={startLine}
                  onChange={e => setStartLine(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-zinc-300 px-2.5 py-1.5 font-mono text-xs focus:border-zinc-900 focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="end-line"
                  className="block text-xs font-medium text-zinc-700"
                >
                  endLine (optional)
                </label>
                <input
                  id="end-line"
                  type="number"
                  min={1}
                  value={endLine}
                  onChange={e => setEndLine(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-zinc-300 px-2.5 py-1.5 font-mono text-xs focus:border-zinc-900 focus:outline-none"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={fileBusy}
              className="rounded-lg bg-zinc-900 px-4 py-2 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-50"
            >
              Read File
            </button>

            {readOutput != null && (
              <pre className="max-h-64 overflow-auto rounded-lg border border-zinc-800 bg-zinc-950 p-3 font-mono text-xs text-zinc-100 whitespace-pre-wrap break-words">
                {readOutput}
              </pre>
            )}
          </form>
        </div>
      )}

      {activeTab === 'config' && (
        <div className="grid gap-6 md:grid-cols-2">
          <form
            onSubmit={handleSetNetworkPolicy}
            className="space-y-3 rounded-xl border border-zinc-200 bg-white p-5 shadow-sm"
          >
            <h2 className="text-sm font-semibold text-zinc-900">
              Network Policy (<code>sandbox.setNetworkPolicy</code>)
            </h2>
            <div>
              <label
                htmlFor="detail-policy"
                className="block text-xs font-medium text-zinc-700"
              >
                Mode
              </label>
              <select
                id="detail-policy"
                value={policyMode}
                onChange={e =>
                  setPolicyMode(
                    e.target.value as 'allow-all' | 'deny-all' | 'custom',
                  )
                }
                className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 font-mono text-xs focus:border-zinc-900 focus:outline-none"
              >
                <option value="allow-all">allow-all</option>
                <option value="deny-all">deny-all</option>
                <option value="custom">custom (allowedHosts)</option>
              </select>
            </div>
            {policyMode === 'custom' && (
              <div>
                <label
                  htmlFor="detail-hosts"
                  className="block text-xs font-medium text-zinc-700"
                >
                  Allowed hosts (comma-sep)
                </label>
                <input
                  id="detail-hosts"
                  type="text"
                  value={customHosts}
                  onChange={e => setCustomHosts(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-1.5 font-mono text-xs focus:border-zinc-900 focus:outline-none"
                />
              </div>
            )}
            <button
              type="submit"
              disabled={busyAction != null}
              className="rounded-lg bg-zinc-900 px-4 py-2 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-50"
            >
              Update Policy
            </button>
          </form>

          <form
            onSubmit={handleGetPortEndpoint}
            className="space-y-3 rounded-xl border border-zinc-200 bg-white p-5 shadow-sm"
          >
            <h2 className="text-sm font-semibold text-zinc-900">
              Port Endpoint (<code>sandbox.getPortEndpoint</code>)
            </h2>
            <div>
              <label
                htmlFor="detail-port"
                className="block text-xs font-medium text-zinc-700"
              >
                Port number
              </label>
              <input
                id="detail-port"
                type="number"
                min={1}
                max={65535}
                value={portInput}
                onChange={e => setPortInput(e.target.value)}
                className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-1.5 font-mono text-xs focus:border-zinc-900 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={busyAction != null}
              className="rounded-lg bg-zinc-900 px-4 py-2 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-50"
            >
              Resolve Port Endpoint
            </button>

            {portEndpointUrl != null && (
              <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3 font-mono text-xs">
                <a
                  href={portEndpointUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="text-blue-600 underline"
                >
                  {portEndpointUrl}
                </a>
              </div>
            )}
          </form>
        </div>
      )}
    </div>
  );
}
