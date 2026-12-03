import { agent } from '@/agent/ai-sdk/recipe-structured-output';
import { createSessionRequestHandler } from '@/lib/create-session-request-handler';

export const maxDuration = 300;

export const POST = createSessionRequestHandler({ agent });
