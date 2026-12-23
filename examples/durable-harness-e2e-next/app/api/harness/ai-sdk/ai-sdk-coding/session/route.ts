import { agent } from '@/agent/ai-sdk/ai-sdk-coding';
import { createSessionRequestHandler } from '@/lib/create-session-request-handler';

export const maxDuration = 300;

export const POST = createSessionRequestHandler({ agent });
