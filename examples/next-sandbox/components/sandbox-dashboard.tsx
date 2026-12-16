'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { SandboxProviderKey } from '@/lib/providers';
import type { StoredSandbox } from '@/lib/sandbox-store';
import { StatusBadge } from './status-badge';

function parseEnvText(input: string): Record<string, string> {
  const env: Record<string, string> = {};
  for (const rawLine of input.split('\n')) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIndex = line.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = line.slice(0, eqIndex).trim();
    const value = line.slice(eqIndex + 1).trim();
    if (key) {
      env[key] = value;
    }
  }
  return env;
}

function parsePorts(input: string): number[] {
  return input
    .split(',')
    .map(part => Number.parseInt(part.trim(), 10))
    .filter(port => Number.isFinite(port) && port >= 1 && port <= 65535);
}

export function SandboxDashboard() {
  const router = useRouter();
  const [sandboxes, setSandboxes] = useState<StoredSandbox[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [creating, setCreating] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);

  // Create form state
  const [provider, setProvider] = useState<SandboxProviderKey>('just-bash');
  const [label, setLabel] = useState('');
  const [timeoutSec, setTimeoutSec] = useState('300');
  const [envText, setEnvText] = useState('');

  // just-bash providerOptions
  const [jbCwd, setJbCwd] = useState('/home/user');

  // vercel providerOptions & core options
  const [vercelName, setVercelName] = useState('');
  const [vercelRuntime, setVercelRuntime] = useState('node24');
  const [vercelRegion, setVercelRegion] = useState('');
  const [vercelVcpus, setVercelVcpus] = useState('');
  const [vercelPersistent, setVercelPersistent] = useState(false);
  const [portsText, setPortsText] = useState('');
  const [networkMode, setNetworkMode] = useState<
    'default' | 'allow-all' | 'deny-all' | 'custom'
  >('default');
  const [allowedHostsText, setAllowedHostsText] = useState('');

  const fetchSandboxes = useCallback(async (sync?: string) => {
    setError(null);
    const query = sync ? `?sync=${encodeURIComponent(sync)}` : '';
    const res = await fetch(`/api/sandboxes${query}`, { cache: 'no-store' });
    const data = (await res.json()) as {
      sandboxes?: StoredSandbox[];
      warnings?: string[];
      message?: string;
    };
    if (!res.ok) {
      setError(data.message ?? 'Failed to load sandboxes');
      return;
    }
    setSandboxes(data.sandboxes ?? []);
    setWarnings(data.warnings ?? []);
  }, []);

  useEffect(() => {
    setLoading(true);
    void fetchSandboxes().finally(() => setLoading(false));
  }, [fetchSandboxes]);

  async function handleSync(target: 'all' | SandboxProviderKey) {
    setSyncing(true);
    try {
      await fetchSandboxes(target);
    } finally {
      setSyncing(false);
    }
  }

  async function handleCreate(event: FormEvent) {
    event.preventDefault();
    setCreating(true);
    setError(null);

    try {
      const env = parseEnvText(envText);
      const timeoutValue = Number.parseInt(timeoutSec.trim(), 10);
      const timeout =
        Number.isFinite(timeoutValue) && timeoutValue > 0
          ? timeoutValue * 1000
          : undefined;

      const ports = provider === 'vercel' ? parsePorts(portsText) : [];
      const networkPolicy =
        provider === 'vercel' && networkMode !== 'default'
          ? networkMode === 'custom'
            ? {
                mode: 'custom' as const,
                allowedHosts: allowedHostsText
                  .split(',')
                  .map(h => h.trim())
                  .filter(Boolean),
              }
            : { mode: networkMode }
          : undefined;

      const providerOptions =
        provider === 'just-bash'
          ? jbCwd.trim()
            ? { justBash: { cwd: jbCwd.trim() } }
            : undefined
          : {
              vercel: {
                ...(vercelName.trim() ? { name: vercelName.trim() } : {}),
                ...(vercelRuntime.trim()
                  ? { runtime: vercelRuntime.trim() }
                  : {}),
                ...(vercelRegion.trim() ? { region: vercelRegion.trim() } : {}),
                ...(vercelVcpus.trim() &&
                Number.isFinite(Number.parseInt(vercelVcpus, 10))
                  ? {
                      resources: {
                        vcpus: Number.parseInt(vercelVcpus, 10),
                      },
                    }
                  : {}),
                ...(vercelPersistent ? { persistent: true } : {}),
              },
            };

      const res = await fetch('/api/sandboxes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider,
          label: label.trim() || undefined,
          timeout,
          env: Object.keys(env).length > 0 ? env : undefined,
          ports: ports.length > 0 ? ports : undefined,
          networkPolicy,
          providerOptions,
        }),
      });
      const data = (await res.json()) as {
        sandbox?: StoredSandbox;
        code?: string;
        message?: string;
      };
      if (!res.ok || data.sandbox == null) {
        setError(
          data.code
            ? `[${data.code}] ${data.message}`
            : (data.message ?? 'Create failed'),
        );
        return;
      }

      setLabel('');
      setVercelName('');
      router.push(
        `/sandboxes/${data.sandbox.provider}/${encodeURIComponent(data.sandbox.id)}`,
      );
    } finally {
      setCreating(false);
    }
  }

  async function handleQuickAction(
    sandbox: StoredSandbox,
    action: 'stop' | 'resume' | 'delete',
  ) {
    const key = `${sandbox.provider}:${sandbox.id}:${action}`;
    setBusyKey(key);
    setError(null);
    try {
      const res = await fetch(
        `/api/sandboxes/${sandbox.provider}/${encodeURIComponent(sandbox.id)}/lifecycle`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action }),
        },
      );
      const data = (await res.json()) as { code?: string; message?: string };
      if (!res.ok) {
        setError(
          data.code
            ? `[${data.code}] ${data.message}`
            : (data.message ?? `Failed to ${action} sandbox`),
        );
        return;
      }
      await fetchSandboxes();
    } finally {
      setBusyKey(null);
    }
  }

  return (
    <div className="grid gap-8 lg:grid-cols-[360px_1fr]">
      <section className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
        <h1 className="text-base font-semibold text-zinc-900">
          Create Sandbox
        </h1>
        <p className="mt-1 text-xs text-zinc-500">
          Calls <code>experimental_createSandbox()</code> and persists metadata
          locally.
        </p>

        <form onSubmit={handleCreate} className="mt-4 space-y-4">
          <div>
            <label className="block text-xs font-medium text-zinc-700">
              Provider
            </label>
            <div className="mt-1.5 grid grid-cols-2 gap-2">
              {(['just-bash', 'vercel'] as const).map(key => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setProvider(key)}
                  className={`rounded-lg border px-3 py-2 text-left text-xs font-medium transition ${
                    provider === key
                      ? 'border-zinc-900 bg-zinc-900 text-white'
                      : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50'
                  }`}
                >
                  <div className="font-mono">{key}</div>
                  <div
                    className={`mt-0.5 text-[11px] font-normal ${
                      provider === key ? 'text-zinc-300' : 'text-zinc-500'
                    }`}
                  >
                    {key === 'just-bash' ? 'In-memory bash' : 'Vercel VM'}
                  </div>
                </button>
              ))}
            </div>
          </div>

          <div>
            <label
              htmlFor="label"
              className="block text-xs font-medium text-zinc-700"
            >
              Label (optional, local only)
            </label>
            <input
              id="label"
              type="text"
              value={label}
              onChange={e => setLabel(e.target.value)}
              placeholder="e.g. smoke-test"
              className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-1.5 text-sm focus:border-zinc-900 focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="env"
              className="block text-xs font-medium text-zinc-700"
            >
              Environment variables (<code>KEY=VALUE</code> per line)
            </label>
            <textarea
              id="env"
              rows={2}
              value={envText}
              onChange={e => setEnvText(e.target.value)}
              placeholder={'FOO=bar\nDEBUG=1'}
              className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-1.5 font-mono text-xs focus:border-zinc-900 focus:outline-none"
            />
          </div>

          {provider === 'just-bash' ? (
            <div className="space-y-3 rounded-lg border border-zinc-200 bg-zinc-50 p-3">
              <div className="text-xs font-semibold text-zinc-700">
                providerOptions.justBash
              </div>
              <div>
                <label
                  htmlFor="jb-cwd"
                  className="block text-xs font-medium text-zinc-700"
                >
                  Working directory (<code>cwd</code>)
                </label>
                <input
                  id="jb-cwd"
                  type="text"
                  value={jbCwd}
                  onChange={e => setJbCwd(e.target.value)}
                  className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 font-mono text-xs focus:border-zinc-900 focus:outline-none"
                />
              </div>
            </div>
          ) : (
            <div className="space-y-3 rounded-lg border border-zinc-200 bg-zinc-50 p-3">
              <div className="text-xs font-semibold text-zinc-700">
                Vercel Options &amp; providerOptions.vercel
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label
                    htmlFor="vercel-runtime"
                    className="block text-xs font-medium text-zinc-700"
                  >
                    Runtime
                  </label>
                  <select
                    id="vercel-runtime"
                    value={vercelRuntime}
                    onChange={e => setVercelRuntime(e.target.value)}
                    className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-2 py-1.5 font-mono text-xs focus:border-zinc-900 focus:outline-none"
                  >
                    <option value="node24">node24</option>
                    <option value="node22">node22</option>
                    <option value="python3.13">python3.13</option>
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="timeout"
                    className="block text-xs font-medium text-zinc-700"
                  >
                    Timeout (sec)
                  </label>
                  <input
                    id="timeout"
                    type="number"
                    min={10}
                    value={timeoutSec}
                    onChange={e => setTimeoutSec(e.target.value)}
                    className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 font-mono text-xs focus:border-zinc-900 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label
                    htmlFor="vercel-name"
                    className="block text-xs font-medium text-zinc-700"
                  >
                    Name (optional)
                  </label>
                  <input
                    id="vercel-name"
                    type="text"
                    value={vercelName}
                    onChange={e => setVercelName(e.target.value)}
                    placeholder="auto"
                    className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 font-mono text-xs focus:border-zinc-900 focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="vercel-region"
                    className="block text-xs font-medium text-zinc-700"
                  >
                    Region (optional)
                  </label>
                  <input
                    id="vercel-region"
                    type="text"
                    value={vercelRegion}
                    onChange={e => setVercelRegion(e.target.value)}
                    placeholder="iad1"
                    className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 font-mono text-xs focus:border-zinc-900 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label
                    htmlFor="ports"
                    className="block text-xs font-medium text-zinc-700"
                  >
                    Ports (comma-sep)
                  </label>
                  <input
                    id="ports"
                    type="text"
                    value={portsText}
                    onChange={e => setPortsText(e.target.value)}
                    placeholder="3000, 4319"
                    className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 font-mono text-xs focus:border-zinc-900 focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="vcpus"
                    className="block text-xs font-medium text-zinc-700"
                  >
                    vCPUs (optional)
                  </label>
                  <input
                    id="vcpus"
                    type="number"
                    min={1}
                    max={8}
                    value={vercelVcpus}
                    onChange={e => setVercelVcpus(e.target.value)}
                    placeholder="default"
                    className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 font-mono text-xs focus:border-zinc-900 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="network-policy"
                  className="block text-xs font-medium text-zinc-700"
                >
                  Network policy
                </label>
                <select
                  id="network-policy"
                  value={networkMode}
                  onChange={e =>
                    setNetworkMode(
                      e.target.value as
                        | 'default'
                        | 'allow-all'
                        | 'deny-all'
                        | 'custom',
                    )
                  }
                  className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-2 py-1.5 font-mono text-xs focus:border-zinc-900 focus:outline-none"
                >
                  <option value="default">provider default</option>
                  <option value="allow-all">allow-all</option>
                  <option value="deny-all">deny-all</option>
                  <option value="custom">custom (allowedHosts)</option>
                </select>
              </div>

              {networkMode === 'custom' && (
                <div>
                  <label
                    htmlFor="allowed-hosts"
                    className="block text-xs font-medium text-zinc-700"
                  >
                    Allowed hosts (comma-sep)
                  </label>
                  <input
                    id="allowed-hosts"
                    type="text"
                    value={allowedHostsText}
                    onChange={e => setAllowedHostsText(e.target.value)}
                    placeholder="example.com, registry.npmjs.org"
                    className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 font-mono text-xs focus:border-zinc-900 focus:outline-none"
                  />
                </div>
              )}

              <label className="flex items-center gap-2 text-xs text-zinc-700">
                <input
                  type="checkbox"
                  checked={vercelPersistent}
                  onChange={e => setVercelPersistent(e.target.checked)}
                  className="rounded border-zinc-300"
                />
                <span>Persistent filesystem across stop/resume</span>
              </label>
            </div>
          )}

          <button
            type="submit"
            disabled={creating}
            className="w-full rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-zinc-800 disabled:opacity-50"
          >
            {creating ? 'Creating sandbox...' : 'Create Sandbox'}
          </button>
        </form>
      </section>

      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-zinc-900">Sandboxes</h2>
            <p className="text-xs text-zinc-500">
              Click any sandbox to run commands, inspect files, or manage
              lifecycle.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={syncing}
              onClick={() => void handleSync('all')}
              className="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-50"
            >
              {syncing ? 'Syncing...' : 'Sync from Providers'}
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() => {
                setLoading(true);
                void fetchSandboxes().finally(() => setLoading(false));
              }}
              className="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-50"
            >
              Refresh
            </button>
          </div>
        </div>

        {error != null && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 font-mono text-xs text-red-700">
            {error}
          </div>
        )}

        {warnings.length > 0 && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-800">
            {warnings.map(warning => (
              <div key={warning}>{warning}</div>
            ))}
          </div>
        )}

        {loading ? (
          <div className="rounded-xl border border-zinc-200 bg-white p-8 text-center text-sm text-zinc-500">
            Loading sandboxes...
          </div>
        ) : sandboxes.length === 0 ? (
          <div className="rounded-xl border border-dashed border-zinc-300 bg-white p-10 text-center">
            <p className="text-sm font-medium text-zinc-700">
              No sandboxes tracked yet
            </p>
            <p className="mt-1 text-xs text-zinc-500">
              Create one on the left, or click Sync from Providers to pull
              existing sandboxes.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {sandboxes.map(sandbox => {
              const detailHref = `/sandboxes/${sandbox.provider}/${encodeURIComponent(sandbox.id)}`;
              return (
                <div
                  key={`${sandbox.provider}:${sandbox.id}`}
                  className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-zinc-200 bg-white p-4 shadow-sm"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href={detailHref}
                        className="truncate font-mono text-sm font-semibold text-zinc-900 hover:underline"
                      >
                        {sandbox.label ?? sandbox.id}
                      </Link>
                      <span className="rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-[11px] text-zinc-600">
                        {sandbox.provider}
                      </span>
                      <StatusBadge status={sandbox.lastStatus} />
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-500">
                      <span className="font-mono">{sandbox.id}</span>
                      <span>·</span>
                      <span>
                        {sandbox.commands.length} command
                        {sandbox.commands.length === 1 ? '' : 's'}
                      </span>
                      {sandbox.ports && sandbox.ports.length > 0 && (
                        <>
                          <span>·</span>
                          <span>ports: {sandbox.ports.join(', ')}</span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <Link
                      href={detailHref}
                      className="rounded-lg bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-800"
                    >
                      Open
                    </Link>
                    {sandbox.provider === 'vercel' && (
                      <>
                        <button
                          type="button"
                          disabled={busyKey != null}
                          onClick={() =>
                            void handleQuickAction(sandbox, 'stop')
                          }
                          className="rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-50"
                        >
                          Stop
                        </button>
                        <button
                          type="button"
                          disabled={busyKey != null}
                          onClick={() =>
                            void handleQuickAction(sandbox, 'resume')
                          }
                          className="rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-50"
                        >
                          Resume
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      disabled={busyKey != null}
                      onClick={() => void handleQuickAction(sandbox, 'delete')}
                      className="rounded-lg border border-red-200 bg-white px-2.5 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 disabled:opacity-50"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
