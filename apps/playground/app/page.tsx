import { HomePage } from '@/components/home-page';

export default async function Page({ searchParams }: PageProps<'/'>) {
  const { error } = await searchParams;

  return <HomePage error={typeof error === 'string' ? error : undefined} />;
}
