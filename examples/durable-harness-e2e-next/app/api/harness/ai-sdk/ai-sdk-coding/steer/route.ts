import { agent } from '@/agent/ai-sdk/ai-sdk-coding';
import { createSteerRequestHandler } from '@/lib/create-steer-request-handler';

export const maxDuration = 60;

export const POST = createSteerRequestHandler({ agent });
