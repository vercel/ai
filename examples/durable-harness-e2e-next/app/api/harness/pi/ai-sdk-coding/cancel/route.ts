import { agent } from '@/agent/pi/ai-sdk-coding';
import { createCancelRequestHandler } from '@/lib/create-cancel-request-handler';

export const maxDuration = 60;

export const POST = createCancelRequestHandler({ agent });
