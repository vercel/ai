import { HomePage } from '@/components/home-page';

/** The playground with the models in the path, such as `/a:b,c:d`. */
export default async function Page({
  params,
  searchParams,
}: PageProps<'/[models]'>) {
  const [{ models }, { error }] = await Promise.all([params, searchParams]);

  return (
    <HomePage
      modelPath={models}
      error={typeof error === 'string' ? error : undefined}
    />
  );
}
