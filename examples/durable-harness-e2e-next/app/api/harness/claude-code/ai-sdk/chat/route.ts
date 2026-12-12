import { agent } from '@/agent/claude-code/ai-sdk';
import { createChatRequestHandler } from '@/lib/create-chat-request-handler';

export const maxDuration = 300;

export const POST = createChatRequestHandler({ agent });
