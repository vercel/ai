import { agent } from '@/agent/opencode/recipe-structured-output';
import { createPromptRequestHandler } from '@/lib/create-prompt-request-handler';

export const POST = createPromptRequestHandler({ agent });
