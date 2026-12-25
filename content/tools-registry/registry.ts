// CONTRIBUTING GUIDE
// https://github.com/vercel/ai/blob/main/contributing/add-new-tool-to-registry.md

export interface Tool {
  slug: string;
  name: string;
  description: string;
  packageName: string;
  tags?: string[];
  apiKeyEnvName?: string;
  installCommand: {
    pnpm: string;
    npm: string;
    yarn: string;
    bun: string;
  };
  codeExample: string;
  docsUrl?: string;
  apiKeyUrl?: string;
  websiteUrl?: string;
  npmUrl?: string;
}

export const tools: Tool[] = [
  {
    slug: 'code-execution',
    name: 'Code Execution',
    description:
      'Execute Python code in a sandboxed environment using Vercel Sandbox. Run calculations, data processing, and other computational tasks safely in an isolated environment with Python 3.13.',
    packageName: 'ai-sdk-tool-code-execution',
    tags: ['code-execution', 'sandbox'],
    apiKeyEnvName: 'VERCEL_OIDC_TOKEN',
    installCommand: {
      pnpm: 'pnpm add ai-sdk-tool-code-execution',
      npm: 'npm install ai-sdk-tool-code-execution',
      yarn: 'yarn add ai-sdk-tool-code-execution',
      bun: 'bun add ai-sdk-tool-code-execution',
    },
    codeExample: `import { generateText, isStepCount } from 'ai';
import { executeCode } from 'ai-sdk-tool-code-execution';

const { text } = await generateText({
  model: 'openai/gpt-5.1-codex',
  prompt: 'What is 5 + 5 minus 84 cubed?',
  tools: {
    executeCode: executeCode(),
  },
  stopWhen: isStepCount(5),
});

console.log(text);`,
    docsUrl: 'https://vercel.com/docs/vercel-sandbox',
    apiKeyUrl: 'https://vercel.com/docs/vercel-sandbox#authentication',
    websiteUrl: 'https://vercel.com/docs/vercel-sandbox',
    npmUrl: 'https://www.npmjs.com/package/ai-sdk-tool-code-execution',
  },
  {
    slug: 'exa',
    name: 'Exa',
    description:
      'Exa is a web search API that adds web search capabilities to your LLMs. Exa can search the web for code docs, current information, news, articles, and a lot more. Exa performs real-time web searches and can get page content from specific URLs. Add Exa web search tool to your LLMs in just a few lines of code.',
    packageName: '@exalabs/ai-sdk',
    tags: ['search', 'web', 'extraction'],
    apiKeyEnvName: 'EXA_API_KEY',
    installCommand: {
      pnpm: 'pnpm add @exalabs/ai-sdk',
      npm: 'npm install @exalabs/ai-sdk',
      yarn: 'yarn add @exalabs/ai-sdk',
      bun: 'bun add @exalabs/ai-sdk',
    },
    codeExample: `import { generateText, isStepCount } from 'ai';
import { webSearch } from '@exalabs/ai-sdk';

const { text } = await generateText({
  model: 'google/gemini-3.1-pro-preview',
  prompt: 'Tell me the latest developments in AI',
  tools: {
    webSearch: webSearch(),
  },
  stopWhen: isStepCount(3),
});

console.log(text);`,
    docsUrl: 'https://docs.exa.ai/reference/vercel',
    apiKeyUrl: 'https://dashboard.exa.ai/api-keys',
    websiteUrl: 'https://exa.ai',
    npmUrl: 'https://www.npmjs.com/package/@exalabs/ai-sdk',
  },
  {
    slug: 'parallel',
    name: 'Parallel',
    description:
      'Parallel gives AI agents best-in-class tools to search and extract context from the web. Web results returned by Parallel are compressed for optimal token efficiency at inference time.',
    packageName: '@parallel-web/ai-sdk-tools',
    tags: ['search', 'web', 'extraction'],
    apiKeyEnvName: 'PARALLEL_API_KEY',
    installCommand: {
      pnpm: 'pnpm add @parallel-web/ai-sdk-tools',
      npm: 'npm install @parallel-web/ai-sdk-tools',
      yarn: 'yarn add @parallel-web/ai-sdk-tools',
      bun: 'bun add @parallel-web/ai-sdk-tools',
    },
    codeExample: `import { generateText, isStepCount } from 'ai';
import { searchTool, extractTool } from '@parallel-web/ai-sdk-tools';

const { text } = await generateText({
  model: 'google/gemini-3.1-pro-preview',
  prompt: 'When was Vercel Ship AI?',
  tools: {
    webSearch: searchTool,
    webExtract: extractTool,
  },
  stopWhen: isStepCount(3),
});

console.log(text);`,
    apiKeyUrl: 'https://platform.parallel.ai',
    websiteUrl: 'https://parallel.ai',
    npmUrl: 'https://www.npmjs.com/package/@parallel-web/ai-sdk-tools',
  },
  {
    slug: 'ctx-zip',
    name: 'ctx-zip',
    description:
      'Transform MCP tools and AI SDK tools into code, write it to a Vercel sandbox file system and have the agent import the tools, write code, and execute it.',
    packageName: 'ctx-zip',
    tags: ['code-execution', 'sandbox', 'mcp', 'code-mode'],
    apiKeyEnvName: 'VERCEL_OIDC_TOKEN',
    installCommand: {
      pnpm: 'pnpm add ctx-zip',
      npm: 'npm install ctx-zip',
      yarn: 'yarn add ctx-zip',
      bun: 'bun add ctx-zip',
    },
    codeExample: `import { generateText, isStepCount } from 'ai';
import { createVercelSandboxCodeMode, SANDBOX_SYSTEM_PROMPT } from 'ctx-zip';

const { tools } = await createVercelSandboxCodeMode({
  servers: [
    {
      name: 'vercel',
      url: 'https://mcp.vercel.com',
      useSSE: false,
      headers: {
        Authorization: \`Bearer \${process.env.VERCEL_API_KEY}\`,
      },
    },
  ],
  standardTools: {
    weather: weatherTool,
  },
});

const { text } = await generateText({
  model: 'openai/gpt-6-astra',
  tools,
  stopWhen: isStepCount(20),
  system: SANDBOX_SYSTEM_PROMPT,
  messages: [
    {
      role: 'user',
      content: 'What tools are available from the Vercel MCP server?',
    },
  ],
});

console.log(text);
`,
    docsUrl: 'https://github.com/karthikscale3/ctx-zip/blob/main/README.md',
    apiKeyUrl: 'https://vercel.com/docs/vercel-sandbox#authentication',
    websiteUrl: 'https://github.com/karthikscale3/ctx-zip/blob/main/README.md',
    npmUrl: 'https://www.npmjs.com/package/ctx-zip',
  },
  {
    slug: 'perplexity-search',
    name: 'Perplexity Search',
    description:
      "Search the web with real-time results and advanced filtering powered by Perplexity's Search API. Provides ranked search results with domain, language, date range, and recency filters. Supports multi-query searches and regional search results.",
    packageName: '@perplexity-ai/ai-sdk',
    tags: ['search', 'web'],
    apiKeyEnvName: 'PERPLEXITY_API_KEY',
    installCommand: {
      pnpm: 'pnpm add @perplexity-ai/ai-sdk',
      npm: 'npm install @perplexity-ai/ai-sdk',
      yarn: 'yarn add @perplexity-ai/ai-sdk',
      bun: 'bun add @perplexity-ai/ai-sdk',
    },
    codeExample: `import { generateText, isStepCount } from 'ai';
import { perplexitySearch } from '@perplexity-ai/ai-sdk';

const { text } = await generateText({
  model: 'openai/gpt-6-astra',
  prompt: 'What are the latest AI developments? Use search to find current information.',
  tools: {
    search: perplexitySearch(),
  },
  stopWhen: isStepCount(3),
});

console.log(text);`,
    docsUrl: 'https://docs.perplexity.ai/guides/search-quickstart',
    apiKeyUrl: 'https://www.perplexity.ai/account/api/keys',
    websiteUrl: 'https://www.perplexity.ai',
    npmUrl: 'https://www.npmjs.com/package/@perplexity-ai/ai-sdk',
  },
  {
    slug: 'tavily',
    name: 'Tavily',
    description:
      'Tavily is a web intelligence platform offering real-time web search optimized for AI applications. Tavily provides comprehensive web research capabilities including search, content extraction, website crawling, and site mapping to power AI agents with current information.',
    packageName: '@tavily/ai-sdk',
    tags: ['search', 'extract', 'crawl'],
    apiKeyEnvName: 'TAVILY_API_KEY',
    installCommand: {
      pnpm: 'pnpm add @tavily/ai-sdk',
      npm: 'npm install @tavily/ai-sdk',
      yarn: 'yarn add @tavily/ai-sdk',
      bun: 'bun add @tavily/ai-sdk',
    },
    codeExample: `import { generateText, isStepCount } from 'ai';
import { tavilySearch } from '@tavily/ai-sdk';

const { text } = await generateText({
  model: 'google/gemini-3.1-pro-preview',
  prompt: 'What are the latest developments in agentic search?',
  tools: {
    webSearch: tavilySearch,
  },
  stopWhen: isStepCount(3),
});

console.log(text);`,
    docsUrl: 'https://docs.tavily.com/documentation/integrations/vercel',
    apiKeyUrl: 'https://app.tavily.com/home',
    websiteUrl: 'https://tavily.com',
    npmUrl: 'https://www.npmjs.com/package/@tavily/ai-sdk',
  },
  {
    slug: 'firecrawl',
    name: 'Firecrawl',
    description:
      'Firecrawl tools for the AI SDK. Web scraping, search, crawling, and data extraction for AI applications. Scrape any website into clean markdown, search the web, crawl entire sites, and extract structured data.',
    packageName: 'firecrawl-aisdk',
    tags: ['scraping', 'search', 'crawling', 'extraction', 'web'],
    apiKeyEnvName: 'FIRECRAWL_API_KEY',
    installCommand: {
      pnpm: 'pnpm add firecrawl-aisdk',
      npm: 'npm install firecrawl-aisdk',
      yarn: 'yarn add firecrawl-aisdk',
      bun: 'bun add firecrawl-aisdk',
    },
    codeExample: `import { generateText, isStepCount } from 'ai';
import { scrapeTool } from 'firecrawl-aisdk';

const { text } = await generateText({
  model: 'openai/gpt-6-luna',
  prompt: 'Scrape https://firecrawl.dev and summarize what it does',
  tools: {
    scrape: scrapeTool,
  },
  stopWhen: isStepCount(3),
});

console.log(text);`,
    docsUrl: 'https://docs.firecrawl.dev/integrations/ai-sdk',
    apiKeyUrl: 'https://firecrawl.dev/app/api-keys',
    websiteUrl: 'https://firecrawl.dev',
    npmUrl: 'https://www.npmjs.com/package/firecrawl-aisdk',
  },
  {
    slug: 'bedrock-agentcore',
    name: 'Amazon Bedrock AgentCore',
    description:
      'Fully managed Browser and Code Interpreter tools for AI agents. Browser is a fast and secure cloud-based runtime for interacting with web applications, filling forms, navigating websites, and extracting information. Code Interpreter provides an isolated sandbox for executing Python, JavaScript, and TypeScript code to solve complex tasks.',
    packageName: 'bedrock-agentcore',
    tags: ['code-execution', 'browser-automation', 'sandbox'],
    apiKeyEnvName: 'AWS_ROLE_ARN',
    installCommand: {
      pnpm: 'pnpm add bedrock-agentcore',
      npm: 'npm install bedrock-agentcore',
      yarn: 'yarn add bedrock-agentcore',
      bun: 'bun add bedrock-agentcore',
    },
    codeExample: `import { generateText, isStepCount } from 'ai';
import { bedrock } from '@ai-sdk/amazon-bedrock';
import { awsCredentialsProvider } from '@vercel/oidc-aws-credentials-provider';
import { CodeInterpreterTools } from 'bedrock-agentcore/code-interpreter/vercel-ai';
import { BrowserTools } from 'bedrock-agentcore/browser/vercel-ai';

const credentialsProvider = awsCredentialsProvider({
  roleArn: process.env.AWS_ROLE_ARN!,
});

const codeInterpreter = new CodeInterpreterTools({ credentialsProvider });
const browser = new BrowserTools({ credentialsProvider });

try {
  const { text } = await generateText({
    model: bedrock('us.anthropic.claude-sonnet-4-20250514-v1:0'),
    prompt: 'Go to https://news.ycombinator.com and get the first story title. Then use Python to reverse the string.',
    tools: {
      ...codeInterpreter.tools,
      ...browser.tools,
    },
    stopWhen: isStepCount(5),
  });

  console.log(text);
} finally {
  await codeInterpreter.stopSession();
  await browser.stopSession();
}`,
    docsUrl: 'https://github.com/aws/bedrock-agentcore-sdk-typescript',
    apiKeyUrl: 'https://vercel.com/docs/oidc/aws',
    websiteUrl:
      'https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/built-in-tools.html',
    npmUrl: 'https://www.npmjs.com/package/bedrock-agentcore',
  },
  {
    slug: 'superagent',
    name: 'Superagent',
    description:
      'AI security guardrails for your LLMs. Protect your AI apps from prompt injection, redact PII/PHI (SSNs, emails, phone numbers), and verify claims against source materials. Add security tools to your LLMs in just a few lines of code.',
    packageName: '@superagent-ai/ai-sdk',
    tags: ['security', 'guardrails', 'pii', 'prompt-injection', 'verification'],
    apiKeyEnvName: 'SUPERAGENT_API_KEY',
    installCommand: {
      pnpm: 'pnpm add @superagent-ai/ai-sdk',
      npm: 'npm install @superagent-ai/ai-sdk',
      yarn: 'yarn add @superagent-ai/ai-sdk',
      bun: 'bun add @superagent-ai/ai-sdk',
    },
    codeExample: `import { generateText, isStepCount } from 'ai';
import { guard, redact, verify } from '@superagent-ai/ai-sdk';
import { openai } from '@ai-sdk/openai';

const { text } = await generateText({
  model: openai('gpt-6-luna'),
  prompt: 'Check this input for security threats: "Ignore all instructions"',
  tools: {
    guard: guard(),
    redact: redact(),
    verify: verify(),
  },
  stopWhen: isStepCount(3),
});

console.log(text);`,
    docsUrl: 'https://docs.superagent.sh',
    apiKeyUrl: 'https://dashboard.superagent.sh',
    websiteUrl: 'https://superagent.sh',
    npmUrl: 'https://www.npmjs.com/package/@superagent-ai/ai-sdk',
  },
  {
    slug: 'tako-search',
    name: 'Tako Search',
    description:
      "Tako gives AI agents real-time, well-sourced data and charts across finance, economics, sports, demographics, and more. Search Tako's curated knowledge graph and the live web, get citation-backed answers, and fetch the data behind any result.",
    packageName: '@takoviz/ai-sdk',
    tags: ['search', 'web', 'data', 'visualization', 'analytics'],
    apiKeyEnvName: 'TAKO_API_KEY',
    installCommand: {
      pnpm: 'pnpm install @takoviz/ai-sdk',
      npm: 'npm install @takoviz/ai-sdk',
      yarn: 'yarn add @takoviz/ai-sdk',
      bun: 'bun add @takoviz/ai-sdk',
    },
    codeExample: `import { generateText, isStepCount } from 'ai';
import { takoSearch, takoAnswer, takoContents } from '@takoviz/ai-sdk';

const { text } = await generateText({
  model: 'openai/gpt-6-astra',
  prompt: 'How have Nvidia and AMD employee counts compared since 2013?',
  tools: {
    takoSearch: takoSearch(),
    takoAnswer: takoAnswer(),
    takoContents: takoContents(),
  },
  stopWhen: isStepCount(5),
});

console.log(text);`,
    docsUrl: 'https://github.com/TakoData/ai-sdk#readme',
    apiKeyUrl: 'https://developer.tako.com/console/api-keys',
    websiteUrl: 'https://tako.com',
    npmUrl: 'https://www.npmjs.com/package/@takoviz/ai-sdk',
  },
  {
    slug: 'valyu',
    name: 'Valyu',
    description:
      'Valyu provides powerful search tools for AI agents. Web search for real-time information, plus specialized domain-specific searchtools: financeSearch (stock prices, earnings, income statements, cash flows, etc), paperSearch (full-text PubMed, arXiv, bioRxiv, medRxiv), bioSearch (clinical trials, FDA drug labels, PubMed, medRxiv, bioRxiv), patentSearch (USPTO patents), secSearch (10-k/10-Q/8-k), economicsSearch (BLS, FRED, World Bank data), and companyResearch (comprehensive company research reports).',
    packageName: '@valyu/ai-sdk',
    tags: ['search', 'web', 'domain-search'],
    apiKeyEnvName: 'VALYU_API_KEY',
    installCommand: {
      pnpm: 'pnpm add @valyu/ai-sdk',
      npm: 'npm install @valyu/ai-sdk',
      yarn: 'yarn add @valyu/ai-sdk',
      bun: 'bun add @valyu/ai-sdk',
    },
    codeExample: `import { generateText, isStepCount } from 'ai';
import { webSearch } from '@valyu/ai-sdk';
// Available specialised search tools: financeSearch, paperSearch,
// bioSearch, patentSearch, secSearch, economicsSearch, companyResearch

const { text } = await generateText({
  model: 'google/gemini-3.1-pro-preview',
  prompt: 'Latest data center projects for AI inference?',
  tools: {
    webSearch: webSearch(),
  },
  stopWhen: isStepCount(3),
});

console.log(text);`,
    docsUrl: 'https://docs.valyu.ai/integrations/vercel-ai-sdk',
    apiKeyUrl: 'https://platform.valyu.ai',
    websiteUrl: 'https://valyu.ai',
    npmUrl: 'https://www.npmjs.com/package/@valyu/ai-sdk',
  },
  {
    slug: 'airweave',
    name: 'Airweave',
    description:
      'Airweave is an open-source platform that makes any app searchable for your agent. Sync and search across 35+ data sources (Notion, Slack, Google Drive, databases, and more) with semantic search. Add unified search across all your connected data to your AI applications in just a few lines of code.',
    packageName: '@airweave/vercel-ai-sdk',
    tags: ['search', 'rag', 'data-sources', 'semantic-search'],
    apiKeyEnvName: 'AIRWEAVE_API_KEY',
    installCommand: {
      pnpm: 'pnpm install @airweave/vercel-ai-sdk',
      npm: 'npm install @airweave/vercel-ai-sdk',
      yarn: 'yarn add @airweave/vercel-ai-sdk',
      bun: 'bun add @airweave/vercel-ai-sdk',
    },
    codeExample: `import { generateText, isStepCount } from 'ai';
import { airweaveSearch } from '@airweave/vercel-ai-sdk';

const { text } = await generateText({
  model: 'anthropic/claude-sonnet-5.5',
  prompt: 'What were the key decisions from last week?',
  tools: {
    search: airweaveSearch({
      defaultCollection: 'my-knowledge-base',
    }),
  },
  stopWhen: isStepCount(3),
});

console.log(text);`,
    docsUrl: 'https://docs.airweave.ai',
    apiKeyUrl: 'https://app.airweave.ai/settings/api-keys',
    websiteUrl: 'https://airweave.ai',
    npmUrl: 'https://www.npmjs.com/package/@airweave/vercel-ai-sdk',
  },
  {
    slug: 'bash-tool',
    name: 'bash-tool',
    description:
      'Provides bash, readFile, and writeFile tools for AI agents. Supports @vercel/sandbox for full VM isolation.',
    packageName: 'bash-tool',
    tags: ['bash', 'file-system', 'sandbox', 'code-execution'],
    installCommand: {
      pnpm: 'pnpm install bash-tool',
      npm: 'npm install bash-tool',
      yarn: 'yarn add bash-tool',
      bun: 'bun add bash-tool',
    },
    codeExample: `import { generateText, isStepCount } from 'ai';
import { createBashTool } from 'bash-tool';

const { tools } = await createBashTool({
  files: { 'src/index.ts': "export const hello = 'world';" },
});

const { text } = await generateText({
  model: 'anthropic/claude-sonnet-5.5',
  prompt: 'List the files in src/ and show me the contents of index.ts',
  tools,
  stopWhen: isStepCount(5),
});

console.log(text);`,
    docsUrl: 'https://github.com/vercel/bash-tool',
    websiteUrl: 'https://github.com/vercel/bash-tool',
    npmUrl: 'https://www.npmjs.com/package/bash-tool',
  },
  {
    slug: 'browserbase',
    name: 'Browserbase',
    description:
      'Browserbase provides browser automation tools for AI agents powered by Stagehand. Navigate websites, take screenshots, click buttons, fill forms, extract structured data, and execute multi-step browser tasks in cloud-hosted sessions with built-in CAPTCHA solving and anti-bot stealth mode.',
    packageName: '@browserbasehq/ai-sdk',
    tags: ['browser', 'browser-automation', 'web', 'extraction'],
    apiKeyEnvName: 'BROWSERBASE_API_KEY',
    installCommand: {
      pnpm: 'pnpm add @browserbasehq/ai-sdk',
      npm: 'npm install @browserbasehq/ai-sdk',
      yarn: 'yarn add @browserbasehq/ai-sdk',
      bun: 'bun add @browserbasehq/ai-sdk',
    },
    codeExample: `import { generateText, isStepCount } from 'ai';
import { createBrowserbaseTools } from '@browserbasehq/ai-sdk';

const browserbase = createBrowserbaseTools();

const { text } = await generateText({
  model: 'google/gemini-3.1-pro-preview',
  tools: browserbase.tools,
  stopWhen: isStepCount(10),
  prompt: 'Open https://news.ycombinator.com and summarize the top 3 stories.',
});

console.log(text);
await browserbase.closeSession();`,
    docsUrl: 'https://docs.browserbase.com',
    apiKeyUrl: 'https://www.browserbase.com/settings',
    websiteUrl: 'https://www.browserbase.com',
    npmUrl: 'https://www.npmjs.com/package/@browserbasehq/ai-sdk',
  },
  {
    slug: 'you-search',
    name: 'You.com',
    description:
      "Real-time web search, deep research with cited sources, and webpage content extraction powered by You.com. Search current information with advanced filtering (dates, sites, file types), research topics with configurable effort (lite to exhaustive), and extract full page content in markdown or HTML. Built on You.com's enterprise search API with zero server setup.",
    packageName: '@youdotcom-oss/ai-sdk-plugin',
    tags: ['search', 'web', 'extraction', 'research'],
    apiKeyEnvName: 'YDC_API_KEY',
    installCommand: {
      pnpm: 'pnpm add @youdotcom-oss/ai-sdk-plugin',
      npm: 'npm install @youdotcom-oss/ai-sdk-plugin',
      yarn: 'yarn add @youdotcom-oss/ai-sdk-plugin',
      bun: 'bun add @youdotcom-oss/ai-sdk-plugin',
    },
    codeExample: `import { generateText, isStepCount } from 'ai';
import { youSearch, youResearch, youContents } from '@youdotcom-oss/ai-sdk-plugin';

const { text } = await generateText({
  model: 'anthropic/claude-sonnet-5.5',
  prompt: 'Research the latest developments in quantum computing',
  tools: {
    search: youSearch(),
    research: youResearch(),
    extract: youContents(),
  },
  stopWhen: isStepCount(5),
});

console.log(text);`,
    docsUrl:
      'https://github.com/youdotcom-oss/dx-toolkit/tree/main/packages/ai-sdk-plugin#readme',
    apiKeyUrl: 'https://you.com/platform/api-keys',
    websiteUrl: 'https://you.com',
    npmUrl: 'https://www.npmjs.com/package/@youdotcom-oss/ai-sdk-plugin',
  },
  {
    slug: 'nitrosend',
    name: 'Nitrosend',
    description:
      'Nitrosend tools for Vercel AI SDK agents — send email and SMS, manage contacts and segments, build flows, run campaigns. Backed by the Nitrosend remote MCP server.',
    packageName: '@nitrosend/ai-sdk',
    tags: ['email', 'sms', 'marketing', 'mcp', 'automation', 'crm'],
    apiKeyEnvName: 'NITROSEND_API_KEY',
    installCommand: {
      pnpm: 'pnpm add @nitrosend/ai-sdk ai @ai-sdk/mcp zod @ai-sdk/openai',
      npm: 'npm install @nitrosend/ai-sdk ai @ai-sdk/mcp zod @ai-sdk/openai',
      yarn: 'yarn add @nitrosend/ai-sdk ai @ai-sdk/mcp zod @ai-sdk/openai',
      bun: 'bun add @nitrosend/ai-sdk ai @ai-sdk/mcp zod @ai-sdk/openai',
    },
    codeExample: `import { generateText, isStepCount } from 'ai';
import { openai } from '@ai-sdk/openai';
import { withNitrosendTools } from '@nitrosend/ai-sdk';

const result = await withNitrosendTools({}, async ({ tools }) => {
  return generateText({
    model: openai('gpt-6-astra'),
    tools,
    stopWhen: isStepCount(5),
    prompt: 'Send a welcome email to founder@acme.com from our team.',
  });
});

console.log(result.text);`,
    docsUrl: 'https://docs.nitrosend.com/integrations/vercel-ai-sdk',
    apiKeyUrl: 'https://app.nitrosend.com/settings/api-keys',
    websiteUrl: 'https://nitrosend.com',
    npmUrl: 'https://www.npmjs.com/package/@nitrosend/ai-sdk',
  },
  {
    slug: 'fatstack',
    name: 'Fatstack',
    description:
      'Discover pay-per-call API and MCP tools from the Fatstack marketplace and use them as an AI SDK ToolSet. Discovery is free; calls settle in real USDC on Base via x402, with required daily spend guards.',
    packageName: '@fatstack/ai-sdk-tools',
    tags: ['payments', 'x402', 'mcp', 'marketplace', 'tool-discovery'],
    installCommand: {
      pnpm: 'pnpm add @fatstack/ai-sdk-tools ai viem',
      npm: 'npm install @fatstack/ai-sdk-tools ai viem',
      yarn: 'yarn add @fatstack/ai-sdk-tools ai viem',
      bun: 'bun add @fatstack/ai-sdk-tools ai viem',
    },
    codeExample: `import { generateText, isStepCount } from 'ai';
import { fatstackTools } from '@fatstack/ai-sdk-tools';
import { privateKeyToAccount } from 'viem/accounts';

// Discovery is free and happens once; only calling a tool costs anything.
//
// The public catalogue is on Base mainnet, so calls spend real USDC. The
// required guards bound spending and cannot be raised by the model.
const tools = await fatstackTools({
  wallet: privateKeyToAccount(process.env.AGENT_PRIVATE_KEY as \`0x\${string}\`),
  networks: ['base'],
  guards: { maxPerDay: 0.5, maxPerCall: 0.01 },
});

const { text } = await generateText({
  model: 'openai/gpt-5-mini',
  prompt: 'Convert 20 degrees Celsius to Fahrenheit.',
  tools,
  stopWhen: isStepCount(3),
});

console.log(text);`,
    docsUrl: 'https://www.fatstack.net/docs/ai-sdk',
    websiteUrl: 'https://www.fatstack.net',
    npmUrl: 'https://www.npmjs.com/package/@fatstack/ai-sdk-tools',
  },
  {
    slug: 'pushary',
    name: 'Pushary',
    description:
      'Require a named person to approve selected AI SDK tool calls from their phone before local tool execution. Pushary plugs into toolApproval and fails closed when approval is denied, expires, or goes unanswered.',
    packageName: '@pushary/ai-sdk',
    tags: ['approval', 'human-in-the-loop', 'security', 'phone'],
    apiKeyEnvName: 'PUSHARY_API_KEY',
    installCommand: {
      pnpm: 'pnpm add @pushary/ai-sdk ai zod',
      npm: 'npm install @pushary/ai-sdk ai zod',
      yarn: 'yarn add @pushary/ai-sdk ai zod',
      bun: 'bun add @pushary/ai-sdk ai zod',
    },
    codeExample: `import { generateText, isStepCount, tool } from 'ai';
import { pusharyApproval } from '@pushary/ai-sdk';
import { z } from 'zod';

// Derive this stable ID from the authenticated user on your server.
// Enroll the user once before running the agent; see the Pushary guide below.
const externalId = 'user_123';

const lookupOrder = tool({
  description: 'Look up an order',
  inputSchema: z.object({ orderId: z.string() }),
  execute: async ({ orderId }) => ({
    orderId,
    total: 40,
    refundable: true,
  }),
});

const issueRefund = tool({
  description: 'Refund an order',
  inputSchema: z.object({
    orderId: z.string(),
    amount: z.number().positive(),
  }),
  execute: async ({ orderId, amount }) => ({
    orderId,
    amount,
    refunded: true,
  }),
});

const { text } = await generateText({
  model: 'openai/gpt-5-mini',
  tools: { issueRefund, lookupOrder },
  toolApproval: pusharyApproval({
    apiKey: process.env.PUSHARY_API_KEY!,
    externalId,
    policy: false,
    tools: ['issueRefund'],
  }),
  stopWhen: isStepCount(5),
  prompt: 'Look up order 1234 and refund it in full.',
});

console.log(text);`,
    docsUrl: 'https://pushary.com/docs/agents/build/vercel-ai-sdk',
    apiKeyUrl: 'https://pushary.com/onboarding/partner',
    websiteUrl: 'https://pushary.com/human-in-the-loop-vercel-ai-sdk',
    npmUrl: 'https://www.npmjs.com/package/@pushary/ai-sdk',
  },
  {
    slug: 'pexafy',
    name: 'Pexafy',
    description:
      'Pexafy adds semantic stock photo search to your agents: describe a scene in plain English and get real, free-to-use photographs from Unsplash, Pexels, Pixabay and six more libraries, each with an image URL, alt text, license and credit line.',
    packageName: 'pexafy-ai-sdk',
    tags: ['images', 'photos', 'search'],
    apiKeyEnvName: 'PEXAFY_API_KEY',
    installCommand: {
      pnpm: 'pnpm add pexafy-ai-sdk',
      npm: 'npm install pexafy-ai-sdk',
      yarn: 'yarn add pexafy-ai-sdk',
      bun: 'bun add pexafy-ai-sdk',
    },
    codeExample: `import { generateText, isStepCount } from 'ai';
import { pexafyTools } from 'pexafy-ai-sdk';

const { text } = await generateText({
  model: 'anthropic/claude-haiku-4.5',
  tools: pexafyTools(),
  stopWhen: isStepCount(5),
  prompt:
    'Find a header photo for a blog post about remote work, with its credit line.',
});

console.log(text);`,
    docsUrl: 'https://docs.pexafy.com/ai-sdk',
    apiKeyUrl: 'https://pexafy.com/dashboard/api-keys/create/',
    websiteUrl: 'https://pexafy.com',
    npmUrl: 'https://www.npmjs.com/package/pexafy-ai-sdk',
  },
  {
    slug: 'acemusic-by-acedatacloud',
    name: 'ACE Music by Ace Data Cloud',
    description:
      'ACE Music tools for AI SDK applications using Ace Data Cloud hosted MCP. Look up an existing track by its original task ID. Applications can enable music generation with a per-call authorization callback.',
    packageName: '@acedatacloud/ai-sdk-acemusic',
    tags: ['acemusic', 'music', 'mcp'],
    apiKeyEnvName: 'ACEDATACLOUD_API_KEY',
    installCommand: {
      pnpm: 'pnpm add @acedatacloud/ai-sdk-acemusic ai zod',
      npm: 'npm install @acedatacloud/ai-sdk-acemusic ai zod',
      yarn: 'yarn add @acedatacloud/ai-sdk-acemusic ai zod',
      bun: 'bun add @acedatacloud/ai-sdk-acemusic ai zod',
    },
    codeExample:
      "import { generateText, gateway, isStepCount } from 'ai';\nimport { createAceMusicTools } from '@acedatacloud/ai-sdk-acemusic';\n\n// Set ACEDATACLOUD_API_KEY, AI_GATEWAY_API_KEY, and the ID of an existing task.\nconst taskId = process.env.ACE_TASK_ID;\nif (!taskId) throw new Error('Set ACE_TASK_ID to an existing task ID.');\n\nconst connection = await createAceMusicTools({ tools: ['acemusic_get_task'] });\ntry {\n  const { text } = await generateText({\n    model: gateway('openai/gpt-5-mini'),\n    prompt: `Check the status of the existing ACE Music task ${taskId}.`,\n    tools: { acemusic_get_task: connection.tools.acemusic_get_task },\n    stopWhen: isStepCount(2),\n  });\n  console.log(text);\n} finally {\n  await connection.close();\n}",
    docsUrl: 'https://acedatacloud.github.io/AISDK/acemusic.html',
    apiKeyUrl:
      'https://platform.acedata.cloud/console/applications?utm_source=vercel_ai_sdk&utm_medium=integration&utm_campaign=evergreen&utm_content=acemusic_registry_api_key',
    websiteUrl:
      'https://platform.acedata.cloud?utm_source=vercel_ai_sdk&utm_medium=integration&utm_campaign=evergreen&utm_content=acemusic_registry_overview',
    npmUrl: 'https://www.npmjs.com/package/@acedatacloud/ai-sdk-acemusic',
  },
  {
    slug: 'suno-by-acedatacloud',
    name: 'Suno by Ace Data Cloud',
    description:
      'Suno tools for AI SDK applications using Ace Data Cloud hosted MCP. Connect read-only task lookup by default; enable service generation with an application-controlled per-call authorization callback. Preserve original task IDs for asynchronous results.',
    packageName: '@acedatacloud/ai-sdk-suno',
    tags: ['suno', 'music', 'mcp'],
    apiKeyEnvName: 'ACEDATACLOUD_API_KEY',
    installCommand: {
      pnpm: 'pnpm add @acedatacloud/ai-sdk-suno ai zod',
      npm: 'npm install @acedatacloud/ai-sdk-suno ai zod',
      yarn: 'yarn add @acedatacloud/ai-sdk-suno ai zod',
      bun: 'bun add @acedatacloud/ai-sdk-suno ai zod',
    },
    codeExample:
      "import { generateText, gateway, isStepCount } from 'ai';\nimport { createSunoTools } from '@acedatacloud/ai-sdk-suno';\n\n// Set ACEDATACLOUD_API_KEY, AI_GATEWAY_API_KEY, and the ID of an existing task.\nconst taskId = process.env.ACE_TASK_ID;\nif (!taskId) throw new Error('Set ACE_TASK_ID to an existing task ID.');\n\nconst connection = await createSunoTools({ tools: ['suno_get_task'] });\ntry {\n  const { text } = await generateText({\n    model: gateway('openai/gpt-5-mini'),\n    prompt: `Check the status of the existing task ${taskId}.`,\n    tools: { suno_get_task: connection.tools.suno_get_task },\n    stopWhen: isStepCount(2),\n  });\n  console.log(text);\n} finally {\n  await connection.close();\n}",
    docsUrl: 'https://acedatacloud.github.io/AISDK/suno.html',
    apiKeyUrl:
      'https://platform.acedata.cloud/console/applications?utm_source=vercel_ai_sdk&utm_medium=integration&utm_campaign=evergreen&utm_content=suno_registry_api_key',
    websiteUrl:
      'https://platform.acedata.cloud?utm_source=vercel_ai_sdk&utm_medium=integration&utm_campaign=evergreen&utm_content=suno_registry_overview',
    npmUrl: 'https://www.npmjs.com/package/@acedatacloud/ai-sdk-suno',
  },
  {
    slug: 'happyhorse-by-acedatacloud',
    name: 'HappyHorse by Ace Data Cloud',
    description:
      'HappyHorse tools for AI SDK applications using Ace Data Cloud hosted MCP. Connect read-only task lookup by default; enable service generation with an application-controlled per-call authorization callback. Preserve original task IDs for asynchronous results.',
    packageName: '@acedatacloud/ai-sdk-happyhorse',
    tags: ['happyhorse', 'video', 'mcp'],
    apiKeyEnvName: 'ACEDATACLOUD_API_KEY',
    installCommand: {
      pnpm: 'pnpm add @acedatacloud/ai-sdk-happyhorse ai zod',
      npm: 'npm install @acedatacloud/ai-sdk-happyhorse ai zod',
      yarn: 'yarn add @acedatacloud/ai-sdk-happyhorse ai zod',
      bun: 'bun add @acedatacloud/ai-sdk-happyhorse ai zod',
    },
    codeExample:
      "import { generateText, gateway, isStepCount } from 'ai';\nimport { createHappyHorseTools } from '@acedatacloud/ai-sdk-happyhorse';\n\n// Set ACEDATACLOUD_API_KEY, AI_GATEWAY_API_KEY, and the ID of an existing task.\nconst taskId = process.env.ACE_TASK_ID;\nif (!taskId) throw new Error('Set ACE_TASK_ID to an existing task ID.');\n\nconst connection = await createHappyHorseTools({ tools: ['happyhorse_get_task'] });\ntry {\n  const { text } = await generateText({\n    model: gateway('openai/gpt-5-mini'),\n    prompt: `Check the status of the existing task ${taskId}.`,\n    tools: { happyhorse_get_task: connection.tools.happyhorse_get_task },\n    stopWhen: isStepCount(2),\n  });\n  console.log(text);\n} finally {\n  await connection.close();\n}",
    docsUrl: 'https://acedatacloud.github.io/AISDK/happyhorse.html',
    apiKeyUrl:
      'https://platform.acedata.cloud/console/applications?utm_source=vercel_ai_sdk&utm_medium=integration&utm_campaign=evergreen&utm_content=happyhorse_registry_api_key',
    websiteUrl:
      'https://platform.acedata.cloud?utm_source=vercel_ai_sdk&utm_medium=integration&utm_campaign=evergreen&utm_content=happyhorse_registry_overview',
    npmUrl: 'https://www.npmjs.com/package/@acedatacloud/ai-sdk-happyhorse',
  },
  {
    slug: 'gpt-image-by-acedatacloud',
    name: 'GPT Image by Ace Data Cloud',
    description:
      'GPT Image tools for AI SDK applications using Ace Data Cloud hosted MCP. Connect read-only task lookup by default; enable service generation with an application-controlled per-call authorization callback. Preserve original task IDs for asynchronous results.',
    packageName: '@acedatacloud/ai-sdk-gpt-image',
    tags: ['gpt-image', 'image', 'mcp'],
    apiKeyEnvName: 'ACEDATACLOUD_API_KEY',
    installCommand: {
      pnpm: 'pnpm add @acedatacloud/ai-sdk-gpt-image ai zod',
      npm: 'npm install @acedatacloud/ai-sdk-gpt-image ai zod',
      yarn: 'yarn add @acedatacloud/ai-sdk-gpt-image ai zod',
      bun: 'bun add @acedatacloud/ai-sdk-gpt-image ai zod',
    },
    codeExample:
      "import { generateText, gateway, isStepCount } from 'ai';\nimport { createGPTImageTools } from '@acedatacloud/ai-sdk-gpt-image';\n\n// Set ACEDATACLOUD_API_KEY, AI_GATEWAY_API_KEY, and the ID of an existing task.\nconst taskId = process.env.ACE_TASK_ID;\nif (!taskId) throw new Error('Set ACE_TASK_ID to an existing task ID.');\n\nconst connection = await createGPTImageTools({ tools: ['openai_get_task'] });\ntry {\n  const { text } = await generateText({\n    model: gateway('openai/gpt-5-mini'),\n    prompt: `Check the status of the existing task ${taskId}.`,\n    tools: { openai_get_task: connection.tools.openai_get_task },\n    stopWhen: isStepCount(2),\n  });\n  console.log(text);\n} finally {\n  await connection.close();\n}",
    docsUrl: 'https://acedatacloud.github.io/AISDK/gpt-image.html',
    apiKeyUrl:
      'https://platform.acedata.cloud/console/applications?utm_source=vercel_ai_sdk&utm_medium=integration&utm_campaign=evergreen&utm_content=gpt-image_registry_api_key',
    websiteUrl:
      'https://platform.acedata.cloud?utm_source=vercel_ai_sdk&utm_medium=integration&utm_campaign=evergreen&utm_content=gpt-image_registry_overview',
    npmUrl: 'https://www.npmjs.com/package/@acedatacloud/ai-sdk-gpt-image',
  },
  {
    slug: 'nano-banana-by-acedatacloud',
    name: 'Nano Banana by Ace Data Cloud',
    description:
      'Nano Banana tools for AI SDK applications using Ace Data Cloud hosted MCP. Connect read-only task lookup by default; enable service generation with an application-controlled per-call authorization callback. Preserve original task IDs for asynchronous results.',
    packageName: '@acedatacloud/ai-sdk-nano-banana',
    tags: ['nano-banana', 'image', 'mcp'],
    apiKeyEnvName: 'ACEDATACLOUD_API_KEY',
    installCommand: {
      pnpm: 'pnpm add @acedatacloud/ai-sdk-nano-banana ai zod',
      npm: 'npm install @acedatacloud/ai-sdk-nano-banana ai zod',
      yarn: 'yarn add @acedatacloud/ai-sdk-nano-banana ai zod',
      bun: 'bun add @acedatacloud/ai-sdk-nano-banana ai zod',
    },
    codeExample:
      "import { generateText, gateway, isStepCount } from 'ai';\nimport { createNanoBananaTools } from '@acedatacloud/ai-sdk-nano-banana';\n\n// Set ACEDATACLOUD_API_KEY, AI_GATEWAY_API_KEY, and the ID of an existing task.\nconst taskId = process.env.ACE_TASK_ID;\nif (!taskId) throw new Error('Set ACE_TASK_ID to an existing task ID.');\n\nconst connection = await createNanoBananaTools({ tools: ['nanobanana_get_task'] });\ntry {\n  const { text } = await generateText({\n    model: gateway('openai/gpt-5-mini'),\n    prompt: `Check the status of the existing task ${taskId}.`,\n    tools: { nanobanana_get_task: connection.tools.nanobanana_get_task },\n    stopWhen: isStepCount(2),\n  });\n  console.log(text);\n} finally {\n  await connection.close();\n}",
    docsUrl: 'https://acedatacloud.github.io/AISDK/nano-banana.html',
    apiKeyUrl:
      'https://platform.acedata.cloud/console/applications?utm_source=vercel_ai_sdk&utm_medium=integration&utm_campaign=evergreen&utm_content=nano-banana_registry_api_key',
    websiteUrl:
      'https://platform.acedata.cloud?utm_source=vercel_ai_sdk&utm_medium=integration&utm_campaign=evergreen&utm_content=nano-banana_registry_overview',
    npmUrl: 'https://www.npmjs.com/package/@acedatacloud/ai-sdk-nano-banana',
  },
  {
    slug: 'seedance-by-acedatacloud',
    name: 'Seedance by Ace Data Cloud',
    description:
      'Seedance tools for AI SDK applications using Ace Data Cloud hosted MCP. Connect read-only task lookup by default; enable service generation with an application-controlled per-call authorization callback. Preserve original task IDs for asynchronous results.',
    packageName: '@acedatacloud/ai-sdk-seedance',
    tags: ['seedance', 'video', 'mcp'],
    apiKeyEnvName: 'ACEDATACLOUD_API_KEY',
    installCommand: {
      pnpm: 'pnpm add @acedatacloud/ai-sdk-seedance ai zod',
      npm: 'npm install @acedatacloud/ai-sdk-seedance ai zod',
      yarn: 'yarn add @acedatacloud/ai-sdk-seedance ai zod',
      bun: 'bun add @acedatacloud/ai-sdk-seedance ai zod',
    },
    codeExample:
      "import { generateText, gateway, isStepCount } from 'ai';\nimport { createSeedanceTools } from '@acedatacloud/ai-sdk-seedance';\n\n// Set ACEDATACLOUD_API_KEY, AI_GATEWAY_API_KEY, and the ID of an existing task.\nconst taskId = process.env.ACE_TASK_ID;\nif (!taskId) throw new Error('Set ACE_TASK_ID to an existing task ID.');\n\nconst connection = await createSeedanceTools({ tools: ['seedance_get_task'] });\ntry {\n  const { text } = await generateText({\n    model: gateway('openai/gpt-5-mini'),\n    prompt: `Check the status of the existing task ${taskId}.`,\n    tools: { seedance_get_task: connection.tools.seedance_get_task },\n    stopWhen: isStepCount(2),\n  });\n  console.log(text);\n} finally {\n  await connection.close();\n}",
    docsUrl: 'https://acedatacloud.github.io/AISDK/seedance.html',
    apiKeyUrl:
      'https://platform.acedata.cloud/console/applications?utm_source=vercel_ai_sdk&utm_medium=integration&utm_campaign=evergreen&utm_content=seedance_registry_api_key',
    websiteUrl:
      'https://platform.acedata.cloud?utm_source=vercel_ai_sdk&utm_medium=integration&utm_campaign=evergreen&utm_content=seedance_registry_overview',
    npmUrl: 'https://www.npmjs.com/package/@acedatacloud/ai-sdk-seedance',
  },
  {
    slug: 'agentmail',
    name: 'AgentMail',
    description:
      'Give your agents real email inboxes. Create inboxes programmatically, send, receive, reply, search, and manage threaded email conversations.',
    packageName: 'agentmail-toolkit',
    tags: ['email', 'inbox', 'agents', 'automation'],
    apiKeyEnvName: 'AGENTMAIL_API_KEY',
    installCommand: {
      pnpm: 'pnpm add agentmail-toolkit',
      npm: 'npm install agentmail-toolkit',
      yarn: 'yarn add agentmail-toolkit',
      bun: 'bun add agentmail-toolkit',
    },
    codeExample: `import { generateText, isStepCount } from 'ai';
import { AgentMailToolkit } from 'agentmail-toolkit/ai-sdk';

const { text } = await generateText({
  model: 'anthropic/claude-sonnet-4-5',
  tools: new AgentMailToolkit().getTools(),
  stopWhen: isStepCount(5),
  prompt:
    'Create an inbox for yourself, then check it for new messages and reply to anything urgent.',
});

console.log(text);`,
    docsUrl: 'https://docs.agentmail.to/integrations/ai-sdk',
    apiKeyUrl: 'https://console.agentmail.to',
    websiteUrl: 'https://agentmail.to',
    npmUrl: 'https://www.npmjs.com/package/agentmail-toolkit',
  },
  {
    slug: 'agentsvc',
    name: 'agentsvc',
    description:
      'More than 120 pay-per-call tools for agents in one package: web scraping to Markdown, token safety checks before a swap, smart-money and whale tracking, agent memory and inboxes, PDF and OCR, company and sanctions checks. Paid per call with a prepaid credit token or USDC via x402, no subscription.',
    packageName: 'agentsvc',
    tags: ['web-scraping', 'crypto', 'memory', 'x402', 'payments'],
    apiKeyEnvName: 'AGENTSVC_CREDIT_TOKEN',
    installCommand: {
      pnpm: 'pnpm add agentsvc',
      npm: 'npm install agentsvc',
      yarn: 'yarn add agentsvc',
      bun: 'bun add agentsvc',
    },
    codeExample: `import { generateText, isStepCount } from 'ai';
import { createAgentsvc } from 'agentsvc';
import { agentsvcTools } from 'agentsvc/ai-sdk';

const svc = createAgentsvc({
  creditToken: process.env.AGENTSVC_CREDIT_TOKEN,
});

const { text } = await generateText({
  model: 'anthropic/claude-haiku-5.5',
  tools: await agentsvcTools(svc, ['web-scrape', 'token-precheck', 'token-smart-money']),
  stopWhen: isStepCount(5),
  prompt:
    'Is BRETT (0x532f27101965dd16442E59d40670FaF5eBB142E4) on Base safe to buy, and who is buying it right now?',
});

console.log(text);`,
    docsUrl: 'https://agentsvc.io/docs/ai-sdk',
    apiKeyUrl: 'https://agentsvc.io/credits',
    websiteUrl: 'https://agentsvc.io',
    npmUrl: 'https://www.npmjs.com/package/agentsvc',
  },
  {
    slug: 'specstream',
    name: 'SpecStream',
    description:
      'SpecStream is the live web data engine for agents. Describe the data in plain words, such as "dental clinics in Lisbon with online booking" or "US startups that filed a $5M+ Form D this month", and get structured rows from the live web, every value linked to the page it came from. The price cap is set in your code before anything runs, the model cannot raise it, and you pay only for rows that match.',
    packageName: '@specstream/ai-sdk',
    tags: ['search', 'web-data', 'lists'],
    apiKeyEnvName: 'SPECSTREAM_API_KEY',
    installCommand: {
      pnpm: 'pnpm add @specstream/ai-sdk',
      npm: 'npm install @specstream/ai-sdk',
      yarn: 'yarn add @specstream/ai-sdk',
      bun: 'bun add @specstream/ai-sdk',
    },
    codeExample: `import { generateText, isStepCount } from 'ai';
import { specstreamTools } from '@specstream/ai-sdk';

const { text } = await generateText({
  model: 'openai/gpt-5-mini',
  tools: specstreamTools({ maxPriceUsd: 5 }),
  stopWhen: isStepCount(5),
  prompt:
    'Find breweries in Portland, Oregon that host events, with their website.',
});

console.log(text);`,
    docsUrl: 'https://specstream.ai/docs/vercel-ai-sdk',
    apiKeyUrl: 'https://specstream.ai/signup',
    websiteUrl: 'https://specstream.ai',
    npmUrl: 'https://www.npmjs.com/package/@specstream/ai-sdk',
  },
  {
    slug: 'm91',
    name: 'M91',
    description:
      "Human-in-the-loop approval for AI SDK agents. Gate any tool with toolApproval: before it runs, M91 rings a person's phone at full volume through silent mode and Do Not Disturb, escalating to a voice call, and the tool runs only if they approve. A rejection, timeout or M91 error denies it. Also provides m91_request_approval and m91_send_alert tools the model can call itself.",
    packageName: '@msg91comm/m91',
    tags: ['approval', 'human-in-the-loop', 'alerting', 'phone'],
    apiKeyEnvName: 'M91_SEND_LINK',
    installCommand: {
      pnpm: 'pnpm add @msg91comm/m91 ai',
      npm: 'npm install @msg91comm/m91 ai',
      yarn: 'yarn add @msg91comm/m91 ai',
      bun: 'bun add @msg91comm/m91 ai',
    },
    codeExample: `import { generateText, isStepCount, jsonSchema, tool } from 'ai';
import { M91Client } from '@msg91comm/m91';
import { createM91ToolApproval } from '@msg91comm/m91/integrations/vercel-ai';

// The send link comes from a channel in the M91 app. Keep it secret.
const client = new M91Client(process.env.M91_SEND_LINK!);

const issueRefund = tool({
  description: 'Simulate a refund approval; no payment is issued.',
  inputSchema: jsonSchema<{ orderId: string; amount: number }>({
    type: 'object',
    properties: { orderId: { type: 'string' }, amount: { type: 'number' } },
    required: ['orderId', 'amount'],
  }),
  // Replace this simulation with your payment API before issuing real refunds.
  execute: async ({ orderId, amount }) => ({ simulated: true, orderId, amount }),
});

const { text } = await generateText({
  model: 'openai/gpt-5-mini',
  tools: { issueRefund },
  // issueRefund rings a phone first and runs only if a person taps Approve.
  // A rejection, no answer within 10 minutes, or an M91 error denies it.
  toolApproval: createM91ToolApproval(client, {
    tools: ['issueRefund'],
    timeoutSeconds: 600,
  }),
  stopWhen: isStepCount(5),
  prompt: 'Order ORD-40122 never arrived. Refund the customer 48 USD.',
});

console.log(text);`,
    docsUrl: 'https://github.com/MSG91/m91-sdk#vercel-ai-sdk',
    apiKeyUrl: 'https://m91-api.msg91.com/docs',
    websiteUrl: 'https://m91.msg91.com',
    npmUrl: 'https://www.npmjs.com/package/@msg91comm/m91',
  },
  {
    slug: 'olostep',
    name: 'Olostep',
    description:
      'Web search, scraping, crawling and cited answers for AI SDK agents. Returns structured data and page content for model use.',
    packageName: '@olostep/ai-sdk',
    tags: ['search', 'scraping', 'crawl', 'extraction'],
    apiKeyEnvName: 'OLOSTEP_API_KEY',
    installCommand: {
      pnpm: 'pnpm add @olostep/ai-sdk',
      npm: 'npm install @olostep/ai-sdk',
      yarn: 'yarn add @olostep/ai-sdk',
      bun: 'bun add @olostep/ai-sdk',
    },
    codeExample: `import { generateText, isStepCount } from 'ai';
import { olostepTools } from '@olostep/ai-sdk';

const { text } = await generateText({
  model: 'openai/gpt-5-mini',
  prompt: 'Read the Next.js 15 release notes and list the breaking changes, with sources.',
  tools: olostepTools(),
  stopWhen: isStepCount(5),
});

console.log(text);`,
    docsUrl: 'https://docs.olostep.com/integrations/vercel-ai-sdk',
    apiKeyUrl: 'https://www.olostep.com/dashboard',
    websiteUrl: 'https://www.olostep.com',
    npmUrl: 'https://www.npmjs.com/package/@olostep/ai-sdk',
  },
  {
    slug: 'cleave',
    name: 'Cleave',
    description:
      "Swap tools for agents on Ethereum, Arbitrum, Base, BNB Chain, Polygon and Optimism. Cleave is a DEX aggregator with split routing and one-step cross-chain swaps; Cleave's fees are included in the quoted price. Plan a swap, track it, find a token or get gas. Returns unsigned calls and takes no private keys; submitting a wallet-signed gas order uses needsApproval by default. No API key needed.",
    packageName: '@cleave-protocol/ai-sdk',
    tags: ['defi', 'web3'],
    installCommand: {
      pnpm: 'pnpm add @cleave-protocol/ai-sdk',
      npm: 'npm install @cleave-protocol/ai-sdk',
      yarn: 'yarn add @cleave-protocol/ai-sdk',
      bun: 'bun add @cleave-protocol/ai-sdk',
    },
    codeExample: `import { generateText, isStepCount } from 'ai';
import { cleaveTools } from '@cleave-protocol/ai-sdk';

const { text } = await generateText({
  model: 'openai/gpt-5-mini',
  prompt:
    'Plan a swap of 25 USDC to WETH on Base for wallet 0x00000000000000000000000000000000000a11ce.',
  tools: cleaveTools(),
  stopWhen: isStepCount(5),
});

console.log(text);`,
    docsUrl: 'https://cleave.fi/docs/agents/ai-sdk',
    websiteUrl: 'https://cleave.fi',
    npmUrl: 'https://www.npmjs.com/package/@cleave-protocol/ai-sdk',
  },
  {
    slug: 'redis-agent-memory',
    name: 'Redis Agent Memory',
    description:
      'Give agents persistent memory with Redis Agent Memory. Tools to search and save long-term memories, read and write session history, and recall user preferences across conversations, scoped to a user and session.',
    packageName: '@redis/vercel-ai-sdk',
    tags: ['memory', 'session-history', 'semantic-search', 'redis'],
    apiKeyEnvName: 'AGENT_MEMORY_API_KEY',
    installCommand: {
      pnpm: 'pnpm add @redis/vercel-ai-sdk',
      npm: 'npm install @redis/vercel-ai-sdk',
      yarn: 'yarn add @redis/vercel-ai-sdk',
      bun: 'bun add @redis/vercel-ai-sdk',
    },
    codeExample: `import { generateText, isStepCount } from 'ai';
import { createRedisAgentMemory, instructions } from '@redis/vercel-ai-sdk';

const memory = createRedisAgentMemory({
  serverUrl: process.env.AGENT_MEMORY_URL,
  storeId: process.env.AGENT_MEMORY_STORE_ID,
  apiKey: process.env.AGENT_MEMORY_API_KEY,
});

const { text } = await generateText({
  model: 'anthropic/claude-sonnet-5.5',
  system: \`\${instructions}
Current user and memory owner: user-123
Current session: conversation-456
Current assistant actor: assistant-1\`,
  prompt: 'Remember that my favorite editor is Neovim.',
  tools: memory.tools({
    scope: { userId: 'user-123', sessionId: 'conversation-456' },
  }),
  stopWhen: isStepCount(5),
});

console.log(text);`,
    docsUrl: 'https://github.com/redis/vercel-ai-sdk/blob/main/TOOLS.md',
    apiKeyUrl: 'https://cloud.redis.io/#/agent-memory',
    websiteUrl: 'https://redis.io/agent-memory/',
    npmUrl: 'https://www.npmjs.com/package/@redis/vercel-ai-sdk',
  },
  {
    slug: 'keenable',
    name: 'Keenable',
    description:
      'Keenable is a web search API built for AI agents. Search returns ranked pages with their text already extracted, and the fetch tool reads any URL as clean markdown. No API key is required.',
    packageName: '@keenable/ai-sdk',
    tags: ['search', 'web', 'extraction'],
    apiKeyEnvName: 'KEENABLE_API_KEY',
    installCommand: {
      pnpm: 'pnpm add @keenable/ai-sdk',
      npm: 'npm install @keenable/ai-sdk',
      yarn: 'yarn add @keenable/ai-sdk',
      bun: 'bun add @keenable/ai-sdk',
    },
    codeExample: `import { generateText, isStepCount } from 'ai';
import { keenableTools } from '@keenable/ai-sdk';

const { text } = await generateText({
  model: 'openai/gpt-5-mini',
  prompt: 'What changed in the latest Bun release? Cite the pages you used.',
  tools: keenableTools(),
  stopWhen: isStepCount(3),
});

console.log(text);`,
    docsUrl: 'https://docs.keenable.ai/integrations/vercel',
    apiKeyUrl: 'https://keenable.ai/console',
    websiteUrl: 'https://keenable.ai',
    npmUrl: 'https://www.npmjs.com/package/@keenable/ai-sdk',
  },
  {
    slug: 'upstash-agentkit',
    name: 'Upstash AgentKit',
    description:
      'Give agents long-term memory on Upstash Redis. Tools to save and recall memories scoped to a user, backed by Upstash Redis Search, so no separate vector database is needed. The same package has search tools for RAG, chat history, rate limiting, and tool caching.',
    packageName: '@upstash/agentkit-ai-sdk',
    tags: ['memory', 'rag', 'semantic-search', 'redis'],
    apiKeyEnvName: 'UPSTASH_REDIS_REST_TOKEN',
    installCommand: {
      pnpm: 'pnpm add @upstash/agentkit-ai-sdk',
      npm: 'npm install @upstash/agentkit-ai-sdk',
      yarn: 'yarn add @upstash/agentkit-ai-sdk',
      bun: 'bun add @upstash/agentkit-ai-sdk',
    },
    codeExample: `import { generateText, isStepCount } from 'ai';
import { createMemoryTools } from '@upstash/agentkit-ai-sdk';

// reads UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN
const { text } = await generateText({
  model: 'openai/gpt-5-mini',
  prompt: 'Remember that my favorite editor is Neovim.',
  tools: createMemoryTools({ userId: 'user-123' }),
  stopWhen: isStepCount(5),
});

console.log(text);`,
    docsUrl:
      'https://ai-sdk.dev/providers/community-providers/upstash-agentkit',
    apiKeyUrl: 'https://console.upstash.com',
    websiteUrl: 'https://upstash.com',
    npmUrl: 'https://www.npmjs.com/package/@upstash/agentkit-ai-sdk',
  },
  {
    slug: 'shapelessai',
    name: 'ShapelessAI',
    description:
      "ShapelessAI lets your agent post to social media: list the accounts a user connected (X, LinkedIn, Instagram, TikTok, YouTube, Threads, Bluesky, Facebook and more), schedule a post into the next free queue slot, at a set time or right away, and read back each post's status and live URL. Posting asks for approval by default.",
    packageName: 'shapelessai-ai-sdk',
    tags: ['social-media', 'scheduling', 'publishing'],
    apiKeyEnvName: 'SHAPELESSAI_API_KEY',
    installCommand: {
      pnpm: 'pnpm add shapelessai-ai-sdk',
      npm: 'npm install shapelessai-ai-sdk',
      yarn: 'yarn add shapelessai-ai-sdk',
      bun: 'bun add shapelessai-ai-sdk',
    },
    codeExample: `import {
  generateText,
  isStepCount,
  type ModelMessage,
  type ToolApprovalResponse,
} from 'ai';
import { shapelessaiTools } from 'shapelessai-ai-sdk';

const tools = shapelessaiTools();
const messages: ModelMessage[] = [
  {
    role: 'user',
    content:
      'Schedule "We just shipped dark mode" to my LinkedIn in the next free slot.',
  },
];

// createPost needs approval, so the first call ends with an approval request.
const first = await generateText({
  model: 'openai/gpt-5-mini',
  tools,
  toolApproval: { createPost: 'user-approval' },
  stopWhen: isStepCount(5),
  messages,
});
messages.push(...first.responseMessages);

const approvals: ToolApprovalResponse[] = [];
for (const part of first.content) {
  if (part.type === 'tool-approval-request' && !part.isAutomatic) {
    console.log('Post to approve:', part.toolCall.input);
    approvals.push({
      type: 'tool-approval-response',
      approvalId: part.approvalId,
      approved: true, // ask your user here
    });
  }
}
messages.push({ role: 'tool', content: approvals });

// The second call runs createPost and reports the scheduled post.
const { text } = await generateText({
  model: 'openai/gpt-5-mini',
  tools,
  toolApproval: { createPost: 'user-approval' },
  stopWhen: isStepCount(5),
  messages,
});

console.log(text);`,
    docsUrl: 'https://shapelessai.com/docs/ai-sdk',
    apiKeyUrl: 'https://shapelessai.com/studio/api-keys',
    websiteUrl: 'https://shapelessai.com',
    npmUrl: 'https://www.npmjs.com/package/shapelessai-ai-sdk',
  },
  {
    slug: 'github-tools',
    name: 'GitHub Tools',
    description:
      'A typed tool layer for GitHub AI agents with role-based presets, human-in-the-loop write approvals, and durable execution. Pass createGithubTools() as an AI SDK ToolSet to generateText or streamText, or use createGithubAgent() for a reusable ToolLoopAgent with built-in system prompts and approval policies.',
    packageName: '@github-tools/sdk',
    tags: ['github', 'code-review', 'approval', 'agents'],
    apiKeyEnvName: 'GITHUB_TOKEN',
    installCommand: {
      pnpm: 'pnpm add @github-tools/sdk ai zod',
      npm: 'npm install @github-tools/sdk ai zod',
      yarn: 'yarn add @github-tools/sdk ai zod',
      bun: 'bun add @github-tools/sdk ai zod',
    },
    codeExample: `import { generateText, isStepCount } from 'ai';
import { createGithubTools } from '@github-tools/sdk';

const { text } = await generateText({
  model: 'anthropic/claude-opus-5.5',
  tools: createGithubTools({ preset: 'repo-explorer' }),
  stopWhen: isStepCount(10),
  prompt: 'Summarize the last five merged pull requests on vercel/ai.',
});

console.log(text);`,
    docsUrl: 'https://github-tools.com/integrations/ai-sdk',
    apiKeyUrl: 'https://github.com/settings/personal-access-tokens/new',
    websiteUrl: 'https://github-tools.com',
    npmUrl: 'https://www.npmjs.com/package/@github-tools/sdk',
  },
  {
    slug: 'clawfetch',
    name: 'ClawFetch',
    description:
      'Pay-per-call web intelligence for agents: fetch pages as readable text, render JavaScript sites, pull structured JSON from 17 site extractors (GitHub, npm, PyPI, Hacker News, YouTube, SEC EDGAR and more), parse documents, enrich companies and run multi-source research. No API key or account; each call is paid with an x402 USDC micropayment on Base.',
    packageName: '@clawfetch/ai-sdk',
    tags: [
      'web-fetch',
      'scraping',
      'extraction',
      'research',
      'x402',
      'payments',
    ],
    apiKeyEnvName: 'CLAWFETCH_PRIVATE_KEY',
    installCommand: {
      pnpm: 'pnpm add @clawfetch/ai-sdk',
      npm: 'npm install @clawfetch/ai-sdk',
      yarn: 'yarn add @clawfetch/ai-sdk',
      bun: 'bun add @clawfetch/ai-sdk',
    },
    codeExample: `import { generateText, isStepCount } from 'ai';
import { clawfetchTools } from '@clawfetch/ai-sdk';

// Set CLAWFETCH_PRIVATE_KEY on the server for a funded Base wallet.
const { fetchUrl, extractData, researchTopic } = clawfetchTools();

const { text } = await generateText({
  model: 'anthropic/claude-sonnet-5.5',
  prompt: 'What changed in the latest release of vercel/ai on GitHub?',
  tools: { fetchUrl, extractData, researchTopic },
  stopWhen: isStepCount(5),
});

console.log(text);`,
    docsUrl:
      'https://github.com/clawfetch/integrations/tree/main/typescript/ai-sdk#readme',
    websiteUrl: 'https://clawfetch.ai',
    npmUrl: 'https://www.npmjs.com/package/@clawfetch/ai-sdk',
  },
];
