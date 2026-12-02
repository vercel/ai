import { agent } from '@/agent/ai-sdk/ai-sdk';
import { createCrashRequestHandler } from '@/lib/create-crash-request-handler';

export const maxDuration = 60;

export const POST = createCrashRequestHandler({ agent });
