import { agent } from '@/agent/opencode/ai-sdk-coding';
import { createCrashRequestHandler } from '@/lib/create-crash-request-handler';

export const POST = createCrashRequestHandler({ agent });
