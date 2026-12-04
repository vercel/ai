import { agent } from '@/agent/claude-code/stock-price-skill';
import { createPromptRequestHandler } from '@/lib/create-prompt-request-handler';

export const POST = createPromptRequestHandler({ agent });
