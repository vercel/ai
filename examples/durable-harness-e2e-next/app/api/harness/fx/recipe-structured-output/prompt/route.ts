import { agent } from '@/agent/fx/recipe-structured-output';
import { createPromptRequestHandler } from '@/lib/create-prompt-request-handler';

export const POST = createPromptRequestHandler({ agent });
