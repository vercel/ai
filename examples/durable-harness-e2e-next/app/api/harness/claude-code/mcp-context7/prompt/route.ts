import { agent } from '@/agent/claude-code/mcp-context7';
import { createPromptRequestHandler } from '@/lib/create-prompt-request-handler';

export const POST = createPromptRequestHandler({ agent });
