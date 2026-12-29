import { agent } from '@/agent/ai-sdk/recipe-structured-output';
import { createChatRequestHandler } from '@/lib/create-chat-request-handler';

export const maxDuration = 800;

export const POST = createChatRequestHandler({ agent });
