import { agent } from '@/agent/claude-code/ai-sdk';
import { createCrashRequestHandler } from '@/lib/create-crash-request-handler';

export const maxDuration = 60;

export const POST = createCrashRequestHandler({ agent });
