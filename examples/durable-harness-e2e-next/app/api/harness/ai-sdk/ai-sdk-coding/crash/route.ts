import { agent } from '@/agent/ai-sdk/ai-sdk-coding';
import { createCrashRequestHandler } from '@/lib/create-crash-request-handler';

export const maxDuration = 60;

export const POST = createCrashRequestHandler({ agent });
