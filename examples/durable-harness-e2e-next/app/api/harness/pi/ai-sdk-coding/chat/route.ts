import { agent } from '@/agent/pi/ai-sdk-coding';
import { createChatRequestHandler } from '@/lib/create-chat-request-handler';

export const maxDuration = 300;

export const POST = createChatRequestHandler({ agent });
