import { openai } from '@ai-sdk/openai';
import { generateText } from 'ai';
import { run } from '../../lib/run';

run(async () => {
  const result = await generateText({
    model: openai.responses('gpt-6-luna'),
    prompt:
      'Search for recent photos and supporting text sources about the Golden Gate Bridge at sunset.',
    tools: {
      web_search: openai.tools.webSearch({
        searchContentTypes: ['image', 'text'],
        imageSettings: {
          maxResults: 3,
          caption: true,
        },
      }),
    },
    toolChoice: { type: 'tool', toolName: 'web_search' },
  });

  console.log('Text:\n', result.text);

  for (const toolResult of result.toolResults) {
    if (!toolResult.dynamic && toolResult.toolName === 'web_search') {
      const imageResults = toolResult.output.results?.filter(
        item => item.type === 'imageResult',
      );
      console.log('Action:', toolResult.output.action);
      console.log('Image results:', JSON.stringify(imageResults, null, 2));
    }
  }
});
