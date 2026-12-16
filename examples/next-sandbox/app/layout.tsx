import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import './globals.css';

export const metadata: Metadata = {
  title: 'AI SDK Sandbox Preview',
  description:
    'Local Next.js preview app for testing AI SDK Sandbox V4 providers and APIs.',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-zinc-50 text-zinc-900 antialiased">
        <header className="border-b border-zinc-200 bg-white">
          <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
            <Link
              href="/"
              className="flex items-center gap-2.5 text-sm font-semibold tracking-tight text-zinc-900"
            >
              <span className="inline-flex h-6 w-6 items-center justify-center rounded bg-zinc-900 font-mono text-xs text-white">
                &gt;_
              </span>
              <span>AI SDK Sandbox Preview</span>
            </Link>
            <span className="text-xs text-zinc-500">
              Local JSON store · <code>.sandboxes/store.json</code>
            </span>
          </div>
        </header>
        <main className="mx-auto max-w-6xl px-6 py-8">{children}</main>
      </body>
    </html>
  );
}
