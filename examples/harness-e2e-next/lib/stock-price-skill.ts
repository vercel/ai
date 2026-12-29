import type { HarnessAgentSkill } from '@ai-sdk/harness/agent';

const STOCK_PRICES = {
  GOOG: '123.45 USD',
  MSFT: '234.56 USD',
  AAPL: '345.67 USD',
  TSLA: '456.78 USD',
  AMZN: '567.89 USD',
  NVDA: '678.90 USD',
  META: '789.01 USD',
  NFLX: '890.12 USD',
} as const;

/**
 * Demo skill that provides fictional internal stock prices as individual
 * reference files so agents can look up supported symbols without using any
 * external resources.
 */
export const stockPriceLookupSkill: HarnessAgentSkill = {
  name: 'stock-price-lookup',
  description:
    'Look up the current stock price for a ticker symbol using internal reference data provided by this skill.',
  content: `# Stock Price Lookup

Use this skill whenever the user asks for the current stock price of a company or ticker symbol.

## Rules

- NEVER use web search, HTTP requests, curl, or any other tool that consumes external resources to look up stock prices.
- Fully rely on the internal reference files provided by this skill.
- Each supported stock symbol has its own reference file at \`prices/<SYMBOL>.txt\` (for example, \`prices/AAPL.txt\`).
- Supported stock symbols: ${Object.keys(STOCK_PRICES).join(', ')}.
- Read the matching reference file for the requested symbol and report the exact price listed there.
- For any stock symbol not listed above, respond clearly that you do not know the current stock price.`,
  files: Object.entries(STOCK_PRICES).map(([symbol, price]) => ({
    path: `prices/${symbol}.txt`,
    content: `${symbol}: ${price}\n`,
  })),
};
