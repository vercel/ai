import { agent } from '@/agent/ai-sdk/builtin-tool-approval';
import { createChatRequestHandler } from '@/lib/create-chat-request-handler';

export const maxDuration = 800;

export const POST = createChatRequestHandler({ agent });
