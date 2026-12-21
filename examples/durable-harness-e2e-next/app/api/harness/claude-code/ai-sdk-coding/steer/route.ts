import { agent } from '@/agent/claude-code/ai-sdk-coding';
import { createSteerRequestHandler } from '@/lib/create-steer-request-handler';

export const maxDuration = 60;

export const POST = createSteerRequestHandler({ agent });
