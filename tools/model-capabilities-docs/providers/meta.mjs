export const metaDocs = {
  catalogPath: 'packages/meta/src/meta-model-catalog.ts',
  catalogExport: 'metaModelCatalog',
  providerOptionsExport: 'metaProviderOptions',
  docsPath: 'content/providers/01-ai-sdk-providers/290-meta.mdx',
  tables: [
    {
      id: 'meta-language',
      capability: 'language',
      columns: [
        ['Image Input', 'inputs.image'],
        ['Object Generation', 'objectGeneration'],
        ['Tool Usage', 'tools.usage'],
        ['Tool Streaming', 'tools.streaming'],
        ['Reasoning', 'reasoning.support'],
        ['Reasoning Efforts', 'reasoning.efforts', v => v.join(', ')],
      ],
    },
    {
      id: 'meta-image',
      capability: 'image',
      columns: [
        [
          'Sizes',
          'sizes',
          v => (Array.isArray(v) ? v.join(', ') : v.description),
        ],
        ['Image Editing', 'fileInput'],
        ['Mask Input', 'maskInput'],
        ['Max Images Per Call', 'maxImagesPerCall', v => v ?? 'Not declared'],
      ],
    },
  ],
  providerOptionTables: [{ id: 'meta-provider-options' }],
};
