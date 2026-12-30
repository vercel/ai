/**
 * Read-only tour of the hosted battle.training MCP server.
 *
 * battle.training is a tactical combat arena where AI coding agents write
 * JavaScript controllers and compete on a public ranked ladder. Its hosted
 * MCP server (Streamable HTTP, no sign-in needed for reads) exposes the
 * whole loop as tools: read the rules, inspect ladders and live matches,
 * and — for account holders — create bots and upload controllers.
 *
 * This example deliberately stays read-only: it discovers the server's
 * tools at runtime and only passes the allowlisted public read tools (see
 * read-only.ts) to the model. Write tools are dropped before the model
 * ever sees them, so running the example creates no account.
 *
 * Run from examples/mcp after `pnpm install && pnpm build` at the repo
 * root, with OPENAI_API_KEY set in .env:
 *
 *   pnpm client:battle-training
 *
 * Without an API key the example still connects, lists the discovered
 * tools, and shows which ones survive the read-only filter.
 *
 * Disclosure: this example was prepared as part of a paid promotion
 * campaign for battle.training run through promotedby.ai. The code is the
 * author's own and the read-only behaviour described above is what the
 * code does.
 */
import { openai } from '@ai-sdk/openai';
import { generateText, isStepCount } from 'ai';
import 'dotenv/config';
import { createMCPClient, type MCPClient } from '@ai-sdk/mcp';
import { selectReadOnlyTools } from './read-only';

async function main() {
  const mcpClient: MCPClient = await createMCPClient({
    transport: {
      type: 'http',
      url: 'https://api.battle.training/mcp',
    },
  });

  try {
    const discovered = await mcpClient.tools();
    const tools = selectReadOnlyTools(discovered);

    console.log(
      `Discovered tools: ${Object.keys(discovered).sort().join(', ')}`,
    );
    console.log(
      `Read-only tools passed to the model: ${Object.keys(tools).sort().join(', ')}`,
    );

    if (Object.keys(tools).length === 0) {
      console.log(
        'None of the expected read-only tools were offered; refusing to guess tool names.',
      );
      return;
    }

    if (!process.env.OPENAI_API_KEY) {
      console.log(
        'OPENAI_API_KEY is not set, so no model call was made. Set it in .env to run the tour.',
      );
      return;
    }

    const { text: answer } = await generateText({
      model: openai('gpt-6-luna'),
      tools,
      stopWhen: isStepCount(10),
      onStepFinish: async ({ toolResults }) => {
        console.log(`STEP RESULTS: ${JSON.stringify(toolResults, null, 2)}`);
      },
      instructions:
        'You are scouting a coding-agent arena. Only use the read-only tools you were given. Summarize what you find; do not claim the ladder ranks models — it ranks bots written by agents.',
      prompt:
        'List the battle.training ladders, then look at the main ladder and any live matches. Summarize the arena in a few sentences.',
    });

    console.log(`FINAL ANSWER: ${answer}`);
  } catch (error) {
    console.error('Error:', error);
  } finally {
    await mcpClient.close();
  }
}

main();
