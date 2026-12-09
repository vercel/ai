export const inworldDocs = {
  catalogPath: 'packages/inworld/src/inworld-model-catalog.ts',
  catalogExport: 'inworldModelCatalog',
  providerOptionsExport: 'inworldProviderOptions',
  docsPath: 'content/providers/01-ai-sdk-providers/290-inworld.mdx',
  tables: [
    {
      id: 'inworld-speech',
      capability: 'speech',
      columns: [
        ['Delivery Mode', 'deliveryMode'],
        ['Temperature', 'temperature'],
        ['Steering', 'steering'],
        ['Reasoning', 'reasoning'],
        ['Custom Pronunciation', 'customPronunciation'],
        ['Instructions', 'instructions'],
      ],
    },
    {
      id: 'inworld-transcription',
      capability: 'transcription',
      columns: [
        ['Transcription', 'transcription'],
        ['Streaming', 'streaming'],
        ['Duration', 'duration'],
        ['Segments', 'segments'],
        ['Language', 'language'],
      ],
    },
  ],
  providerOptionTables: [{ id: 'inworld-provider-options' }],
};
