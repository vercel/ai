'use client';

import dynamic from 'next/dynamic';

const HarnessArena = dynamic(
  () =>
    import('@/components/arena/harness-arena').then(
      module => module.HarnessArena,
    ),
  {
    ssr: false,
    loading: () => <div className="min-h-dvh bg-background" />,
  },
);

export function ArenaClientShell() {
  return <HarnessArena />;
}
