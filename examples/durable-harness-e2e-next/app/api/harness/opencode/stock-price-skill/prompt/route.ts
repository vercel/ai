import { agent } from '@/agent/opencode/stock-price-skill';
import { createPromptRequestHandler } from '@/lib/create-prompt-request-handler';

export const POST = createPromptRequestHandler({ agent });
