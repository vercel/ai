import { Templates } from '@/components/docs/templates';
import { getRecipes } from '@/lib/recipes';
import { Guides } from './guides';
import { RecipeList } from './recipe-list';

const templateSections = [
  { title: 'Starter Kits', type: 'starter-kits' },
  { title: 'Feature Exploration', type: 'feature-exploration' },
  { title: 'Frameworks', type: 'frameworks' },
  { title: 'Generative UI', type: 'generative-ui' },
  { title: 'Security', type: 'security' },
] as const;

/**
 * The /cookbook landing page, with the sections of the previous v4 site:
 * featured guides, a filterable recipe list, and templates.
 */
export const CookbookLanding = () => (
  <main className="mx-auto flex w-full flex-col gap-10 p-4 pb-16 md:px-6 lg:w-[800px]">
    <div className="flex flex-col gap-2 pt-12">
      <h1 className="font-semibold text-4xl text-gray-1000">Cookbook</h1>
      <p className="text-gray-900 text-xl">
        An open-source collection of recipes, guides, and templates for
        building with the AI SDK.
      </p>
    </div>

    <div className="flex flex-col gap-2">
      <h2 className="font-semibold text-2xl text-gray-1000">Guides</h2>
      <Guides />
    </div>

    <RecipeList items={getRecipes()} />

    <div className="flex flex-col gap-2">
      <h2 className="font-semibold text-2xl text-gray-1000">Templates</h2>
      <p className="text-gray-900 leading-7">
        We&apos;ve built some{' '}
        <a
          className="underline"
          href="https://vercel.com/templates?type=ai"
          rel="noopener noreferrer"
          target="_blank"
        >
          templates
        </a>{' '}
        that include AI SDK integrations for different use cases, providers,
        and frameworks. You can use these templates to get started with your
        AI-powered application.
      </p>

      {templateSections.map(section => (
        <div className="mt-4 flex flex-col gap-2" key={section.type}>
          <h3 className="font-medium text-gray-1000 text-xl">
            {section.title}
          </h3>
          <Templates type={section.type} />
        </div>
      ))}
    </div>
  </main>
);
