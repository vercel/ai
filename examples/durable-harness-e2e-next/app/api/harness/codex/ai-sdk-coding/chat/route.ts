import { agent } from '@/agent/codex/ai-sdk-coding';
import { createChatRequestHandler } from '@/lib/create-chat-request-handler';

export const maxDuration = 300;

export const POST = createChatRequestHandler({ agent });
