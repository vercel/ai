import { agent } from '@/agent/pi/ai-sdk-coding';
import { createPromptRequestHandler } from '@/lib/create-prompt-request-handler';

export const maxDuration = 60;

export const POST = createPromptRequestHandler({ agent });
