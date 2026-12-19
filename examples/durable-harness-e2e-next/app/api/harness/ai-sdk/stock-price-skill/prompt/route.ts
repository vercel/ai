import { agent } from '@/agent/ai-sdk/stock-price-skill';
import { createPromptRequestHandler } from '@/lib/create-prompt-request-handler';

export const POST = createPromptRequestHandler({ agent });
