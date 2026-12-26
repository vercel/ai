import { agent } from '@/agent/opencode/ai-sdk-coding';
import { createCancelRequestHandler } from '@/lib/create-cancel-request-handler';

export const POST = createCancelRequestHandler({ agent });
