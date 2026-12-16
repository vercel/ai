import { notFound } from 'next/navigation';
import { SandboxDetail } from '@/components/sandbox-detail';
import { isSandboxProviderKey } from '@/lib/providers';

export default async function SandboxPage({
  params,
}: {
  params: Promise<{ provider: string; id: string }>;
}) {
  const { provider, id } = await params;
  if (!isSandboxProviderKey(provider)) {
    notFound();
  }

  return <SandboxDetail provider={provider} sandboxId={id} />;
}
