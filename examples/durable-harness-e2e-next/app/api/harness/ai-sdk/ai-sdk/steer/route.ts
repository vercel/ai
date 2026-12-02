import { agent } from '@/agent/ai-sdk/ai-sdk';
import { createSteerRequestHandler } from '@/lib/create-steer-request-handler';

export const maxDuration = 60;

export const POST = createSteerRequestHandler({ agent });
