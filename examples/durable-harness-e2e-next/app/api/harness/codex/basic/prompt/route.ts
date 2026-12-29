import { agent } from '@/agent/codex/basic';
import { createPromptRequestHandler } from '@/lib/create-prompt-request-handler';

export const POST = createPromptRequestHandler({ agent });
