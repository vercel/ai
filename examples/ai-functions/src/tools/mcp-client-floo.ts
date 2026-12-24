import { createMCPClient } from '@ai-sdk/mcp';
import { openai } from '@ai-sdk/openai';
import { generateText, isStepCount } from 'ai';
import { run } from '../lib/run';
import { print } from '../lib/print';

// Floo (https://getfloo.com/docs/guides/mcp) is a remote MCP server that
// lets an agent build and run production web apps: hosting, Postgres,
// auth, scheduled jobs and storage, managed through MCP.
// Set FLOO_KEY to your Floo API key before running this example.
// Floo also supports OAuth: replace the `headers` below with an
// `authProvider` (see the MCP tools documentation) to use that flow.
run(async () => {
  const mcpClient = await createMCPClient({
    transport: {
      type: 'http',
      url: 'https://api.getfloo.com/mcp',
      headers: {
        Authorization: `Bearer ${process.env.FLOO_KEY}`,
      },
      redirect: 'error',
    },
  });

  try {
    const tools = await mcpClient.tools();

    const result = await generateText({
      model: openai('gpt-6-astra'),
      tools,
      stopWhen: isStepCount(5),
      prompt: 'List my Floo organizations and the apps in them.',
    });

    print('Text:', result.text);
  } finally {
    await mcpClient.close();
  }
});
