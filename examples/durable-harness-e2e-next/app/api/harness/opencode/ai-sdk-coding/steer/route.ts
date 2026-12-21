import { agent } from '@/agent/opencode/ai-sdk-coding';
import { createSteerRequestHandler } from '@/lib/create-steer-request-handler';

export const POST = createSteerRequestHandler({ agent });
