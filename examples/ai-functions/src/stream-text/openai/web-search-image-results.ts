import { openai } from '@ai-sdk/openai';
import { streamText } from 'ai';
import { run } from '../../lib/run';

run(async () => {
  const result = streamText({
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

  for await (const chunk of result.stream) {
    switch (chunk.type) {
      case 'text-delta': {
        process.stdout.write(chunk.text);
        break;
      }

      case 'tool-call': {
        console.log(
          `\x1b[32m\x1b[1mTool call:\x1b[22m ${JSON.stringify(chunk, null, 2)}\x1b[0m`,
        );
        break;
      }

      case 'tool-result': {
        if (!chunk.dynamic && chunk.toolName === 'web_search') {
          const imageResults = chunk.output.results?.filter(
            item => item.type === 'imageResult',
          );
          console.log(
            `\x1b[32m\x1b[1mImage results:\x1b[22m ${JSON.stringify(imageResults, null, 2)}\x1b[0m`,
          );
        }
        break;
      }

      case 'error':
        console.error('Error:', chunk.error);
        break;
    }
  }
});
