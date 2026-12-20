import { agent } from '@/agent/opencode/ai-sdk-coding';
import { createPromptRequestHandler } from '@/lib/create-prompt-request-handler';

export const POST = createPromptRequestHandler({ agent });
