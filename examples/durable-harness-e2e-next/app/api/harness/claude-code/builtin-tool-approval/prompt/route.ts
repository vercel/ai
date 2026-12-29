import { agent } from '@/agent/claude-code/builtin-tool-approval';
import { createPromptRequestHandler } from '@/lib/create-prompt-request-handler';

export const POST = createPromptRequestHandler({ agent });
