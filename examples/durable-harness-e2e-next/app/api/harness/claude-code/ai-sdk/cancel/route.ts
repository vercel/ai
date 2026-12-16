import { agent } from '@/agent/claude-code/ai-sdk';
import { createCancelRequestHandler } from '@/lib/create-cancel-request-handler';

export const maxDuration = 60;

export const POST = createCancelRequestHandler({ agent });
