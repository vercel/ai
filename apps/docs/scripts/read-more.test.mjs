import assert from 'node:assert/strict';
import test from 'node:test';
import { selectReadMorePages } from '../lib/geistdocs/read-more.ts';

const makePage = (url, data = {}, locale = 'en') => ({
  data: {
    description: `Description for ${url}`,
    title: data.title ?? url.split('/').at(-1),
    ...data,
  },
  locale,
  url,
});

const sampleTree = {
  children: [
    { name: 'Intro', type: 'page', url: '/docs/intro' },
    { name: 'Cards', type: 'page', url: '/docs/cards' },
    { name: 'Actions', type: 'page', url: '/docs/actions' },
    { name: 'Modals', type: 'page', url: '/docs/modals' },
    { name: 'Reference', type: 'separator' },
    { name: 'API', type: 'page', url: '/docs/api' },
    { name: 'Testing', type: 'page', url: '/docs/testing' },
  ],
  name: 'Docs',
};

test('selectReadMorePages prioritizes related, prerequisites, siblings, then page tree (capped at 4)', () => {
  const pages = [
    makePage('/docs/intro', { title: 'Intro' }),
    makePage('/docs/cards', { title: 'Cards' }),
    makePage('/docs/actions', {
      prerequisites: ['/docs/cards'],
      related: ['/docs/modals'],
      title: 'Actions',
    }),
    makePage('/docs/modals', { title: 'Modals' }),
    makePage('/docs/api', { title: 'API' }),
    makePage('/docs/testing', { title: 'Testing' }),
  ];

  assert.deepEqual(
    selectReadMorePages({ page: pages[2], pages, tree: sampleTree }).map(
      item => item.url,
    ),
    ['/docs/modals', '/docs/cards', '/docs/intro', '/docs/api'],
  );

  const manyCurated = makePage('/docs/actions', {
    related: [
      '/docs/intro',
      '/docs/cards',
      '/docs/modals',
      '/docs/api',
      '/docs/testing',
    ],
  });
  assert.deepEqual(
    selectReadMorePages({ page: manyCurated, pages, tree: sampleTree }).map(
      item => item.url,
    ),
    ['/docs/intro', '/docs/cards', '/docs/modals', '/docs/api'],
  );
});

test('selectReadMorePages skips previous/next footer pages in fallback only', () => {
  const pages = [
    makePage('/docs/intro', { title: 'Intro' }),
    makePage('/docs/cards', { title: 'Cards' }),
    makePage('/docs/actions', {
      related: ['/docs/modals'],
      title: 'Actions',
    }),
    makePage('/docs/modals', { title: 'Modals' }),
    makePage('/docs/api', { title: 'API' }),
    makePage('/docs/testing', { title: 'Testing' }),
  ];

  assert.deepEqual(
    selectReadMorePages({ page: pages[2], pages, tree: sampleTree }).map(
      item => item.url,
    ),
    ['/docs/modals', '/docs/intro', '/docs/api', '/docs/testing'],
  );
});

test('selectReadMorePages splits sibling runs on folders and supports folder index pages', () => {
  const treeWithMidFolder = {
    children: [
      { name: 'Before', type: 'page', url: '/docs/before' },
      {
        children: [
          { name: 'Child A', type: 'page', url: '/docs/folder/a' },
          { name: 'Child B', type: 'page', url: '/docs/folder/b' },
          { name: 'Child C', type: 'page', url: '/docs/folder/c' },
        ],
        index: { name: 'Folder', type: 'page', url: '/docs/folder' },
        name: 'Folder',
        type: 'folder',
      },
      { name: 'After', type: 'page', url: '/docs/after' },
    ],
    name: 'Docs',
  };
  const pages = [
    makePage('/docs/before'),
    makePage('/docs/folder'),
    makePage('/docs/folder/a'),
    makePage('/docs/folder/b'),
    makePage('/docs/folder/c'),
    makePage('/docs/after'),
  ];

  assert.deepEqual(
    selectReadMorePages({
      page: pages[1],
      pages,
      tree: treeWithMidFolder,
    }).map(item => item.url),
    ['/docs/folder/b', '/docs/folder/c', '/docs/after'],
  );

  assert.deepEqual(
    selectReadMorePages({
      page: pages[3],
      pages,
      tree: treeWithMidFolder,
    }).map(item => item.url),
    ['/docs/folder', '/docs/after', '/docs/before'],
  );
});

test('selectReadMorePages excludes hidden, external, and current pages', () => {
  const treeWithExternal = {
    children: [
      { name: 'Actions', type: 'page', url: '/docs/actions' },
      {
        external: true,
        name: 'External Match',
        type: 'page',
        url: '/docs/external-match',
      },
      { name: 'Next Page', type: 'page', url: '/docs/next-page' },
      { name: 'Internal', type: 'page', url: '/docs/internal' },
      { name: 'Noindex', type: 'page', url: '/docs/noindex' },
      { name: 'No Sitemap', type: 'page', url: '/docs/no-sitemap' },
      { name: 'Visible A', type: 'page', url: '/docs/visible-a' },
      { name: 'Visible B', type: 'page', url: '/docs/visible-b' },
    ],
    name: 'Docs',
  };
  const pages = [
    makePage('/docs/actions', {
      related: [
        '/docs/actions',
        '/docs/internal',
        '/docs/noindex',
        '/docs/no-sitemap',
      ],
    }),
    makePage('/docs/external-match'),
    makePage('/docs/next-page'),
    makePage('/docs/internal', { internal: true }),
    makePage('/docs/noindex', { noindex: true }),
    makePage('/docs/no-sitemap', { excludeFrom: ['sitemap'] }),
    makePage('/docs/visible-a'),
    makePage('/docs/visible-b'),
  ];

  assert.deepEqual(
    selectReadMorePages({
      page: pages[0],
      pages,
      tree: treeWithExternal,
    }).map(item => item.url),
    ['/docs/visible-a', '/docs/visible-b'],
  );
});

test('selectReadMorePages stays within the owning root for outer, nested, and fallback root:true tabs', () => {
  const tabbedTree = {
    children: [
      { name: 'Outer A', type: 'page', url: '/docs/outer-a' },
      { name: 'Outer B', type: 'page', url: '/docs/outer-b' },
      { name: 'Outer C', type: 'page', url: '/docs/outer-c' },
      {
        children: [
          { name: 'Guide A', type: 'page', url: '/docs/guides/a' },
          { name: 'Guide B', type: 'page', url: '/docs/guides/b' },
          { name: 'Ref', type: 'separator' },
          { name: 'Guide C', type: 'page', url: '/docs/guides/c' },
        ],
        name: 'Guides',
        root: true,
        type: 'folder',
      },
      {
        children: [
          { name: 'API A', type: 'page', url: '/docs/api/a' },
          { name: 'API B', type: 'page', url: '/docs/api/b' },
        ],
        name: 'API',
        root: true,
        type: 'folder',
      },
    ],
    fallback: {
      children: [
        {
          children: [
            { name: 'Extra A', type: 'page', url: '/docs/extra/a' },
            { name: 'Extra B', type: 'page', url: '/docs/extra/b' },
            { name: 'Extra C', type: 'page', url: '/docs/extra/c' },
          ],
          name: 'Extra',
          root: true,
          type: 'folder',
        },
      ],
      name: 'Fallback',
    },
    name: 'Docs',
  };
  const pages = [
    makePage('/docs/outer-a'),
    makePage('/docs/outer-b'),
    makePage('/docs/outer-c'),
    makePage('/docs/guides/a'),
    makePage('/docs/guides/b'),
    makePage('/docs/guides/c'),
    makePage('/docs/api/a'),
    makePage('/docs/api/b'),
    makePage('/docs/extra/a'),
    makePage('/docs/extra/b'),
    makePage('/docs/extra/c'),
  ];

  assert.deepEqual(
    selectReadMorePages({ page: pages[0], pages, tree: tabbedTree }).map(
      item => item.url,
    ),
    ['/docs/outer-c'],
  );

  assert.deepEqual(
    selectReadMorePages({ page: pages[3], pages, tree: tabbedTree }).map(
      item => item.url,
    ),
    ['/docs/guides/c'],
  );

  assert.deepEqual(
    selectReadMorePages({ page: pages[8], pages, tree: tabbedTree }).map(
      item => item.url,
    ),
    ['/docs/extra/c'],
  );
});

test('selectReadMorePages resolves unprefixed, versioned, recipe-alias, and localized curated URLs', () => {
  const v6Tree = {
    children: [
      { name: 'Actions', type: 'page', url: '/v6/docs/actions' },
      { name: 'Modals', type: 'page', url: '/v6/docs/modals' },
    ],
    name: 'Docs',
  };
  const v6Pages = [
    makePage('/v6/docs/actions', { related: ['/docs/modals/'] }),
    makePage('/v6/docs/modals', { title: 'Modals v6' }),
  ];

  assert.deepEqual(
    selectReadMorePages({
      page: v6Pages[0],
      pages: v6Pages,
      tree: v6Tree,
      versionPrefix: '/v6',
    }),
    [
      {
        description: 'Description for /v6/docs/modals',
        title: 'Modals v6',
        url: '/v6/docs/modals',
      },
    ],
  );

  const v6RecipesTree = {
    children: [
      {
        name: 'Stream Text',
        type: 'page',
        url: '/v6/resources/recipes/node/stream-text',
      },
      {
        name: 'Generate Text',
        type: 'page',
        url: '/v6/resources/recipes/node/generate-text',
      },
    ],
    name: 'Recipes',
  };
  const v6RecipesPages = [
    makePage('/v6/resources/recipes/node/stream-text', {
      related: [
        '/cookbook/node/stream-text',
        '/cookbook/node/generate-text',
        '/docs/actions',
        '/providers/openai',
      ],
    }),
    makePage('/v6/resources/recipes/node/generate-text', {
      title: 'Generate Text',
    }),
    makePage('/v6/docs/actions', { title: 'Actions v6' }),
    makePage('/v6/providers/openai', { title: 'OpenAI v6' }),
  ];

  assert.deepEqual(
    selectReadMorePages({
      page: v6RecipesPages[0],
      pages: v6RecipesPages,
      tree: v6RecipesTree,
      versionPrefix: '/v6',
    }).map(item => item.url),
    [
      '/v6/resources/recipes/node/generate-text',
      '/v6/docs/actions',
      '/v6/providers/openai',
    ],
  );

  const cnTree = {
    children: [
      { name: 'Actions', type: 'page', url: '/cn/docs/actions' },
      { name: 'Modals', type: 'page', url: '/cn/docs/modals' },
    ],
    name: 'Docs',
  };
  const cnPages = [
    makePage('/cn/docs/actions', { related: ['/docs/modals'] }, 'cn'),
    makePage('/cn/docs/modals', { title: 'Modals CN' }, 'cn'),
  ];

  assert.deepEqual(
    selectReadMorePages({ page: cnPages[0], pages: cnPages, tree: cnTree }),
    [
      {
        description: 'Description for /cn/docs/modals',
        title: 'Modals CN',
        url: '/cn/docs/modals',
      },
    ],
  );
});

test('selectReadMorePages handles authored closing headings (including JSX toc titles) and invalid curated overrides', () => {
  const pages = [
    makePage('/docs/intro', { title: 'Intro' }),
    makePage('/docs/cards', { title: 'Cards' }),
    makePage('/docs/actions', { title: 'Actions' }),
    makePage('/docs/modals', { title: 'Modals' }),
    makePage('/docs/api', { title: 'API' }),
  ];

  // Authored closing headings (including JSX-shaped toc titles) suppress automatic fallback.
  for (const closingTitle of [
    'See also',
    'Additional Resources',
    'Resources',
    'Where to Next?',
    "What's Next?",
    'References',
    'More Information',
    { props: { children: ['Where to ', { props: { children: 'Go Next' } }] } },
  ]) {
    const page = makePage('/docs/actions', {
      toc: [
        { depth: 2, title: 'Overview' },
        { depth: 2, title: closingTitle },
      ],
    });
    assert.deepEqual(
      selectReadMorePages({ page, pages, tree: sampleTree }),
      [],
    );
  }

  // Ordinary technical final headings do not suppress automatic fallback.
  for (const technicalTitle of [
    'API Reference',
    'Continue a Suspended Turn',
    'More Examples',
  ]) {
    const page = makePage('/docs/actions', {
      toc: [{ depth: 2, title: technicalTitle }],
    });
    assert.deepEqual(
      selectReadMorePages({ page, pages, tree: sampleTree }).map(
        item => item.url,
      ),
      ['/docs/intro', '/docs/api'],
    );
  }

  // Invalid or hidden curated entries do not defeat the authored-closing guard.
  const brokenCurated = makePage('/docs/actions', {
    related: ['/docs/missing', '/docs/actions'],
    toc: [{ depth: 2, title: 'See also' }],
  });
  assert.deepEqual(
    selectReadMorePages({ page: brokenCurated, pages, tree: sampleTree }),
    [],
  );

  // Valid curated entries still render on a page with an authored closing heading.
  const validCurated = makePage('/docs/actions', {
    related: ['/docs/modals'],
    toc: [{ depth: 2, title: 'Next Steps' }],
  });
  assert.deepEqual(
    selectReadMorePages({ page: validCurated, pages, tree: sampleTree }).map(
      item => item.url,
    ),
    ['/docs/modals', '/docs/intro', '/docs/api'],
  );
});

test('selectReadMorePages returns empty when a page is absent from the tree and has no curated links', () => {
  const pages = [
    makePage('/docs/unlisted'),
    makePage('/docs/intro'),
  ];

  assert.deepEqual(
    selectReadMorePages({ page: pages[0], pages, tree: sampleTree }),
    [],
  );
});
