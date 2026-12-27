import {
  anthropic,
  type AnthropicLanguageModelOptions,
} from '@ai-sdk/anthropic';
import { generateText, streamText } from 'ai';
import { run } from '../../lib/run';

run(async () => {
  const model = anthropic('claude-sonnet-5-5');
  const providerOptions = {
    anthropic: {
      anthropicBeta: ['mcp-client-2026-11-21'],
      mcpServers: [
        {
          type: 'url',
          name: 'wiki',
          url: 'https://mcp.deepwiki.com/mcp',
          toolConfiguration: { allowedTools: ['read_wiki_structure'] },
        },
      ],
    } satisfies AnthropicLanguageModelOptions,
  };

  const prompt =
    'Which tool lists the wiki pages? Give its name without calling it.';
  const first = await generateText({ model, providerOptions, prompt });
  for (const part of first.content) {
    if (part.type === 'custom' && part.kind === 'anthropic.mcp_tool_listing') {
      console.log('MCP tool listing', part.providerMetadata?.anthropic);
    }
  }

  // Keep the same beta and pass the entire assistant message back so
  // Anthropic can reuse the tool listing on the next turn.
  const followUp = streamText({
    model,
    providerOptions,
    messages: [
      { role: 'user', content: prompt },
      ...first.response.messages,
      {
        role: 'user',
        content: 'Use it on vercel/ai and give the first heading.',
      },
    ],
  });
  console.log(await followUp.text);
});
